/**
 * Copyright 2024 Webull
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * ...
 * Modified in this fork: desired-subscription recovery (partial replay,
 * unsubscribe intent, no duplicates), serialized subscription calls,
 * cancellable connect/backoff and stale MQTT client isolation.
 *
 * MQTT streaming client for real-time market data.
 *
 * Architecture (from official docs https://developer.webull.com/apis/docs/market-data-api/data-streaming-api):
 *
 * 1. MQTT connect to data endpoint (port 1883 TCP or 8883 WebSocket)
 *    - ClientId = session_id (unique per connection)
 *    - Username = App Key
 *    - Password = any value
 *
 * 2. Subscribe/Unsubscribe via HTTP API (signed REST calls to the api endpoint)
 *
 * 3. Receive protobuf-encoded messages on MQTT topics (quote, snapshot, tick, notice, echo)
 */

import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import mqtt from 'mqtt';
import type { MqttClient, IClientOptions } from 'mqtt';
import type { SdkConfig, IHttpClient, IEndpointResolver, IRetryPolicy } from '../types/common';
import type {
  StreamingConfig,
  SubscriptionParams,
  MarketData,
  NoticeData,
  IDataStreamingClient,
} from '../types/streaming';
import { DefaultEndpointResolver } from '../core/endpoint-resolver';
import { DefaultRetryPolicy } from '../core/retry';
import { NetworkError } from '../core/errors';
import { QuoteMessageDecoder, dataTypeFromTopic } from './quote-message-decoder';
import { SubscriptionState } from './subscription-state';

// ─── Constants ───────────────────────────────────────────────────────────────

/** Default MQTT port — Python SDK uses 1883 with TLS enabled. */
const DEFAULT_PORT = 1883;

/** Default connection timeout in milliseconds. */
const DEFAULT_CONNECT_TIMEOUT = 10_000;

/** Default keepalive in milliseconds (60 seconds). */
const DEFAULT_READ_TIMEOUT = 60_000;

/** MQTT protocol version 3.1.1 (as per official docs). */
const MQTT_PROTOCOL_VERSION = 4;

/** HTTP API path for subscribing (v3, called on the api endpoint). */
const SUBSCRIBE_PATH = '/market-data/streaming/subscribe';

/** HTTP API path for unsubscribing (v3). */
const UNSUBSCRIBE_PATH = '/market-data/streaming/unsubscribe';

/** Service type for the MQTT data endpoint. */
const QUOTES_SERVICE = 'quotes-api' as const;

/** Service type for the HTTP subscribe/unsubscribe API calls (shared with the trading API). */
const SUBSCRIBE_SERVICE = 'api' as const;

/** Swallows errors from a detached client or a settled queue entry. */
const IGNORE_ERROR = (): void => {};

/** Resolves after `ms`, or immediately when `signal` aborts. Leaves no timer behind. */
function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}

// ─── DataStreamingClient ─────────────────────────────────────────────────────

/**
 * MQTT market data client.
 *
 * Subscriptions are tracked as desired state. After a connection loss the
 * client reconnects per the retry policy and replays what the new connection
 * lacks: pending unsubscribes first, then desired entries not yet confirmed.
 * Subscribe/unsubscribe calls (caller and replay) run one at a time.
 */
export class DataStreamingClient extends EventEmitter implements IDataStreamingClient {
  private mqttClient: MqttClient | null = null;
  private readonly sdkConfig: SdkConfig;
  private readonly httpClient: IHttpClient;
  private readonly endpointResolver: IEndpointResolver;
  private readonly retryPolicy: IRetryPolicy;
  private readonly decoder: QuoteMessageDecoder;
  private readonly streamingConfig: StreamingConfig;

  /** session_id used as MQTT ClientId and in subscribe/unsubscribe calls. */
  private readonly sessionId: string;

  private readonly subscriptions = new SubscriptionState();
  private intentionalDisconnect = false;
  private connected = false;
  /** Bumped on every established or lost connection; scopes "confirmed". */
  private connectionEpoch = 0;
  /** In-flight connection attempt, shared by concurrent callers. */
  private connecting: Promise<void> | null = null;
  /** Rejects the in-flight connection attempt. */
  private cancelConnect: (() => void) | null = null;
  /** Running recovery loop; aborted by disconnect(). */
  private recovery: AbortController | null = null;
  /** Tail of the serialized subscription-call queue. */
  private subscriptionQueue: Promise<unknown> = Promise.resolve();

  constructor(
    sdkConfig: SdkConfig,
    httpClient: IHttpClient,
    streamingConfig?: StreamingConfig,
    endpointResolver?: IEndpointResolver,
    retryPolicy?: IRetryPolicy,
  ) {
    super();
    this.sdkConfig = sdkConfig;
    this.httpClient = httpClient;
    this.endpointResolver = endpointResolver ?? new DefaultEndpointResolver(sdkConfig.endpoints);
    this.retryPolicy = retryPolicy ?? new DefaultRetryPolicy(streamingConfig?.retry ?? sdkConfig.retry);
    this.decoder = new QuoteMessageDecoder();
    this.streamingConfig = streamingConfig ?? {};
    this.sessionId = randomUUID().replace(/-/g, '');
  }

  // ─── Public API ────────────────────────────────────────────────────────

  /**
   * Connects to the broker. Concurrent calls share one attempt. Subscription
   * changes recorded while disconnected are replayed in the background.
   */
  async connect(): Promise<void> {
    if (this.mqttClient && this.connected) return;
    this.intentionalDisconnect = false;
    await this.openConnection();
    if (this.hasPendingSync()) this.startRecovery(true);
  }

  async addSubscription(params: SubscriptionParams): Promise<void> {
    await this.serialized(async () => {
      const epoch = this.liveEpoch();
      await this.postSubscribe(params);
      this.subscriptions.subscribed(params, epoch !== null && epoch === this.liveEpoch());
    });
  }

  /**
   * Unsubscribes. The entry is never replayed again, even if the request
   * fails; a failed request is retried on the next recovery.
   */
  async removeSubscription(params: SubscriptionParams): Promise<void> {
    await this.serialized(async () => {
      this.subscriptions.removeRequested(params);
      await this.postUnsubscribe(params);
      this.subscriptions.removed(params);
    });
  }

  /** Unsubscribes everything. A failed request is retried on the next recovery. */
  async removeAllSubscriptions(): Promise<void> {
    await this.serialized(async () => {
      this.subscriptions.removeAllRequested();
      await this.postUnsubscribeAll();
      this.subscriptions.removedAll();
    });
  }

  /** Stops recovery, cancels a pending connect, unsubscribes (best effort) and closes. */
  async disconnect(): Promise<void> {
    this.intentionalDisconnect = true;
    this.connected = false;
    this.connectionEpoch++;
    this.recovery?.abort();
    this.recovery = null;
    this.cancelConnect?.();

    try {
      if (this.subscriptions.hasServerState()) await this.removeAllSubscriptions();
    } catch { /* best effort; the intent is retried on the next connect */ }

    const client = this.mqttClient;
    if (client) {
      this.mqttClient = null;
      this.detach(client);
      await new Promise<void>((resolve) => client.end(false, {}, () => resolve()));
    }
    this.emit('disconnected', 'Client disconnected intentionally');
  }

  isConnected(): boolean { return this.connected; }
  getSessionId(): string { return this.sessionId; }

  /** Desired subscriptions, including ones awaiting replay. */
  getSubscriptions(): SubscriptionParams[] { return this.subscriptions.list(); }

  // ─── Connection ────────────────────────────────────────────────────────

  private openConnection(): Promise<void> {
    if (!this.connecting) {
      this.connecting = this.establish().finally(() => { this.connecting = null; });
    }
    return this.connecting;
  }

  private async establish(): Promise<void> {
    await this.decoder.load();
    if (this.intentionalDisconnect) throw new NetworkError('MQTT connect cancelled');
    if (this.mqttClient) this.drop(this.mqttClient);

    const host = this.streamingConfig.host
      ?? this.endpointResolver.resolve(this.sdkConfig.region, QUOTES_SERVICE);
    const port = this.streamingConfig.port ?? DEFAULT_PORT;
    const tls = this.streamingConfig.tls ?? true; // Python SDK uses TLS by default (port 8883)
    const protocol = tls ? 'mqtts' : 'mqtt';
    const brokerUrl = `${protocol}://${host}:${port}`;
    const connectTimeout = this.streamingConfig.connectTimeout ?? DEFAULT_CONNECT_TIMEOUT;
    const readTimeout = this.streamingConfig.readTimeout ?? DEFAULT_READ_TIMEOUT;

    const options: IClientOptions = {
      clientId: this.sessionId,
      username: this.sdkConfig.appKey,
      password: 'token', // Official docs: "Any value"
      connectTimeout,
      keepalive: Math.floor(readTimeout / 1000),
      protocolVersion: MQTT_PROTOCOL_VERSION,
      reconnectPeriod: 0,
      clean: true,
    };

    return new Promise<void>((resolve, reject) => {
      const client = mqtt.connect(brokerUrl, options);
      this.mqttClient = client;
      let settled = false;

      const settle = (error?: Error): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        this.cancelConnect = null;
        if (!error) return resolve();
        this.drop(client);
        reject(error);
      };
      const timeoutId = setTimeout(
        () => settle(new NetworkError(`MQTT connection timed out after ${connectTimeout}ms`)),
        connectTimeout,
      );
      this.cancelConnect = () => settle(new NetworkError('MQTT connect cancelled'));
      // Events from a replaced client are ignored.
      const current = (): boolean => client === this.mqttClient;

      client.on('connect', () => {
        if (!current() || settled) return;
        this.connected = true;
        this.connectionEpoch++;
        this.emit('connected');
        settle();
      });
      client.on('error', (err: Error) => {
        if (!current()) return;
        if (!settled) settle(new NetworkError(`MQTT connection failed: ${err.message}`, err));
        else this.emit('error', err);
      });
      client.on('message', (topic: string, payload: Buffer) => {
        if (current()) this.handleMessage(topic, payload);
      });
      client.on('close', () => {
        if (!current()) return;
        if (!settled) settle(new NetworkError('MQTT connection closed before CONNACK'));
        else this.handleConnectionLost('Connection lost unexpectedly', true);
      });
      // 'close' follows 'offline' and starts recovery.
      client.on('offline', () => {
        if (current() && settled) this.handleConnectionLost('Connection went offline', false);
      });
    });
  }

  private handleConnectionLost(reason: string, recover: boolean): void {
    if (this.intentionalDisconnect) return;
    if (this.connected) {
      this.connected = false;
      this.connectionEpoch++;
      this.subscriptions.connectionLost();
      this.emit('disconnected', reason);
    }
    if (recover) this.startRecovery(false);
  }

  /** Detaches and force-closes a client that is no longer wanted. */
  private drop(client: MqttClient): void {
    if (this.mqttClient === client) this.mqttClient = null;
    this.detach(client);
    client.end(true);
  }

  private detach(client: MqttClient): void {
    client.removeAllListeners();
    client.on('error', IGNORE_ERROR);
  }

  // ─── Recovery ──────────────────────────────────────────────────────────

  /** Starts the single recovery loop; `immediate` skips the first backoff. */
  private startRecovery(immediate: boolean): void {
    if (this.intentionalDisconnect || this.recovery) return;
    const controller = new AbortController();
    this.recovery = controller;
    void this.recover(controller.signal, immediate).finally(() => {
      if (this.recovery === controller) this.recovery = null;
    });
  }

  private async recover(signal: AbortSignal, immediate: boolean): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      if (!(immediate && attempt === 1)) {
        if (!this.retryPolicy.shouldRetry(attempt, new NetworkError('Connection lost'))) {
          this.emit('error', new NetworkError(`Reconnection failed after ${attempt - 1} attempts.`));
          return;
        }
        await abortableDelay(this.retryPolicy.getDelay(attempt - 1), signal);
      }
      if (signal.aborted) return;

      try {
        if (!this.connected) await this.openConnection();
        await this.syncSubscriptions(signal);
        if (signal.aborted || (this.connected && !this.hasPendingSync())) return;
        throw new NetworkError('Connection lost while restoring subscriptions');
      } catch (err) {
        if (signal.aborted) return;
        const error = err instanceof Error ? err : new Error(String(err));
        this.emit('error', new NetworkError(`Reconnection attempt ${attempt} failed: ${error.message}`, error));
      }
    }
  }

  /**
   * Applies pending unsubscribes, then replays unconfirmed desired entries.
   * Every step runs even if an earlier one fails; failures throw together.
   */
  private syncSubscriptions(signal: AbortSignal): Promise<void> {
    return this.serialized(async () => {
      const epoch = this.liveEpoch();
      if (epoch === null) throw new NetworkError('Not connected');
      const failures: Error[] = [];
      const step = async (run: () => Promise<void>): Promise<void> => {
        if (signal.aborted || epoch !== this.liveEpoch()) return;
        try { await run(); } catch (err) { failures.push(err instanceof Error ? err : new Error(String(err))); }
      };

      const plan = this.subscriptions.plan();
      if (plan.removeAll) {
        await step(async () => {
          await this.postUnsubscribeAll();
          this.subscriptions.removedAll();
        });
      }
      for (const params of plan.removals) {
        await step(async () => {
          await this.postUnsubscribe(params);
          this.subscriptions.removed(params);
        });
      }
      // Re-plan: a successful unsubscribe-all unconfirms every entry.
      for (const params of this.subscriptions.plan().additions) {
        await step(async () => {
          await this.postSubscribe(params);
          this.subscriptions.subscribed(params, epoch === this.liveEpoch());
        });
      }

      if (failures.length > 0) {
        throw new NetworkError(
          `${failures.length} subscription change(s) not restored: ${failures[0]!.message}`,
          failures[0],
        );
      }
    });
  }

  private hasPendingSync(): boolean {
    const plan = this.subscriptions.plan();
    return plan.removeAll || plan.removals.length > 0 || plan.additions.length > 0;
  }

  /** Current connection epoch, or null when not connected. */
  private liveEpoch(): number | null {
    return this.connected ? this.connectionEpoch : null;
  }

  // ─── HTTP ──────────────────────────────────────────────────────────────

  /** Runs `task` after every previously queued subscription call settles. */
  private serialized<T>(task: () => Promise<T>): Promise<T> {
    const run = this.subscriptionQueue.then(task, task);
    this.subscriptionQueue = run.catch(IGNORE_ERROR);
    return run;
  }

  private postSubscribe(params: SubscriptionParams): Promise<void> {
    const body: Record<string, unknown> = {
      session_id: this.sessionId,
      symbols: params.symbols,
      category: params.category,
      sub_types: params.subTypes,
    };
    if (params.depth !== undefined) body.depth = params.depth;
    if (params.overnightRequired !== undefined) body.overnight_required = params.overnightRequired;
    return this.post(SUBSCRIBE_PATH, body);
  }

  private postUnsubscribe(params: SubscriptionParams): Promise<void> {
    return this.post(UNSUBSCRIBE_PATH, {
      session_id: this.sessionId,
      symbols: params.symbols,
      category: params.category,
      sub_types: params.subTypes,
      unsubscribe_all: false,
    });
  }

  private postUnsubscribeAll(): Promise<void> {
    return this.post(UNSUBSCRIBE_PATH, { session_id: this.sessionId, unsubscribe_all: true });
  }

  private async post(path: string, body: Record<string, unknown>): Promise<void> {
    await this.httpClient.request({ method: 'POST', path, serviceType: SUBSCRIBE_SERVICE, body });
  }

  // ─── Messages ──────────────────────────────────────────────────────────

  private handleMessage(topic: string, payload: Buffer): void {
    // The 'echo' topic is a heartbeat; nothing to decode or emit.
    if (topic === 'echo') return;

    // The 'notice' topic carries a JSON status / permission-grabbed message.
    if (topic === 'notice') {
      this.handleNotice(payload);
      return;
    }

    // Resolve the numeric data type from the topic. Known topics map directly;
    // otherwise fall back to the `instrumentId-dataType-interval` topic format.
    let dataType = dataTypeFromTopic(topic);
    let instrumentId: string | undefined;
    if (dataType === undefined) {
      const parsed = this.decoder.parseTopic(topic);
      if (parsed) {
        dataType = parsed.dataType;
        instrumentId = parsed.instrumentId;
      }
    }

    let decoded: unknown;
    if (dataType !== undefined) {
      try {
        decoded = this.decoder.decode(dataType, payload);
      } catch (err) {
        // A corrupt payload must not throw into the MQTT client's read loop.
        const reason = err instanceof Error ? err.message : String(err);
        this.emit('error', new Error(`Failed to decode ${topic} payload: ${reason}`));
        return;
      }
    } else {
      try { decoded = JSON.parse(payload.toString('utf8')); } catch { decoded = payload.toString('utf8'); }
    }

    // Prefer the instrument id from the decoded payload's basic header when present.
    if (!instrumentId && decoded && typeof decoded === 'object') {
      const basic = (decoded as { basic?: { instrumentId?: string } }).basic;
      if (basic && typeof basic.instrumentId === 'string') {
        instrumentId = basic.instrumentId;
      }
    }

    const marketData: MarketData = {
      topic,
      instrumentId,
      dataType,
      payload: decoded,
      raw: payload,
      receivedAt: Date.now(),
    };

    this.emit('message', marketData);
  }

  /**
   * Parses a `notice` topic payload into a structured {@link NoticeData} and
   * emits a `notice` event. Falls back silently if the payload is not JSON.
   */
  private handleNotice(payload: Buffer): void {
    let notice: NoticeData;
    try {
      notice = JSON.parse(payload.toString('utf8')) as NoticeData;
    } catch {
      // Malformed notice payloads are ignored rather than surfaced as errors.
      return;
    }
    this.emit('notice', notice);
  }
}
