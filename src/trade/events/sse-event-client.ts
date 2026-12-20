/**
 * Copyright 2024 Webull
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 *
 * Modified in this fork: native HTTP/2 transport (injectable) replacing Axios;
 * cancel() and the request signal abort the connect phase too; the
 * subscription slot is released on every termination, including cancel; gap
 * notifications; retry budget restarts after each established stream; the
 * reader removes only its own stream listeners and always destroys the stream.
 */

/**
 * SSE (Server-Sent Events) streaming client for real-time trade event
 * subscriptions.
 *
 * This client is a drop-in alternative to the gRPC {@link GrpcEventClient}.
 * It delivers the same trade events (order status changes, position updates,
 * option updates) over an HTTP `text/event-stream` transport instead of gRPC
 * server streaming. It provides:
 *
 * - **HMAC-signed subscribe request** over the raw JSON request body, using
 *   the same signing algorithm as the gRPC channel (no URI in the sign
 *   string, lowercase SHA-256 body hash, params joined with "=").
 * - **Streaming HTTP/2** via native `node:http2` (injectable through
 *   {@link SseEventConfig.transport}), with incremental SSE frame parsing.
 * - **Automatic reconnection** via the configured retry policy. Since the SSE
 *   channel has no resume support, a reconnect opens a brand new subscription.
 * - **Typed event handling** that mirrors the gRPC client, including the same
 *   {@link TradeEventSubscription} EventEmitter contract (`data`/`error`/`end`
 *   plus `cancel`).
 *
 * ## Mutual exclusion
 *
 * A single app key can hold only one active subscription across the gRPC and
 * SSE channels. While another subscription of the same app key is active, the
 * SSE subscribe request is rejected either with HTTP 429 before the stream is
 * established, or with a `numOfConnExceed` frame right after it. Both cases
 * are retried with jittered backoff.
 *
 * @module trade/events/sse-event-client
 */

import { EventEmitter } from 'node:events';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';

import type { SdkConfig, IEndpointResolver } from '../../types/common';
import { DefaultEndpointResolver } from '../../core/endpoint-resolver';
import { ApiError, AuthenticationError, NetworkError, ValidationError } from '../../core/errors';

import type {
  ITradeEventClient,
  SseEventConfig,
  SseTradeEventSubscription,
  TradeEvent,
  TradeEventGap,
  TradeEventSubscribeRequest,
} from './types';
import { EventType } from './types';
import { SseParser } from './sse-parser';
import { decodeSseFrame } from './sse-subscribe-response';
import { http2SseTransport } from './sse-transport';
import type { SseTransport } from './sse-transport';

// ─── Constants ───────────────────────────────────────────────────────────────

/** Default HTTPS port for the SSE endpoint. */
const DEFAULT_PORT = 443;

/** Default subscribe request path on the push gateway. */
const DEFAULT_SUBSCRIBE_PATH = '/subscribe/sse';

/**
 * Default subscribe type bitmask: 7 subscribes order (1) + position (2) +
 * option (4) at once.
 */
const DEFAULT_SUBSCRIBE_TYPE = 7;

/** Default connect timeout in milliseconds. */
const DEFAULT_CONNECT_TIMEOUT = 10_000;

/**
 * Default read timeout in milliseconds. The server writes a heartbeat comment
 * every 20s; giving up after 45s tolerates two missed heartbeats before the
 * retry policy rebuilds the subscription.
 */
const DEFAULT_READ_TIMEOUT = 45_000;

/** Max length of an error body echoed into an exception message. */
const MAX_ERROR_BODY_LENGTH = 512;

/** Default max retries: negative means retry indefinitely. */
const DEFAULT_MAX_RETRIES = -1;

/** Default fixed delay (ms) between normal reconnects. */
const DEFAULT_FIXED_DELAY = 5000;

/** Default base delay (ms) for throttled (429 / numOfConnExceed) backoff. */
const DEFAULT_THROTTLED_BASE_DELAY = 5000;

/** Default max delay (ms) for throttled backoff. */
const DEFAULT_THROTTLED_MAX_DELAY = 60_000;

/** Cap on the exponent used in throttled backoff, to avoid overflow. */
const MAX_BACKOFF_SHIFT = 30;

/** Separator between key=value pairs when building the sign string (no URI). */
const PARAM_KV_JOIN = '=';

/** Separator between parameters and for appending the body hash. */
const PARAMS_JOIN = '&';

/** Suffix appended to the app secret to form the HMAC signing key. */
const SECRET_TAILER = '&';

/** Fixed signature version. */
const SIGNATURE_VERSION = '1.0';

/** Signing algorithm (v3 always uses HMAC-SHA256). */
const SIGN_ALGORITHM = 'HMAC-SHA256';

// ─── TradeEventSseSubscriptionImpl ───────────────────────────────────────────

/**
 * Implementation of the {@link SseTradeEventSubscription} interface.
 *
 * Holds the per-subscription resources (active stream, connect abort,
 * reconnect timer) so cancel() can release them synchronously. The
 * connect/reconnect loop is driven by {@link SseEventClient}. Emits
 * `data`/`error`/`end` like the gRPC subscription, plus `gap`.
 */
class TradeEventSseSubscriptionImpl extends EventEmitter implements SseTradeEventSubscription {
  /** Whether the subscription has terminated (cancelled or loop stopped). */
  private cancelled = false;

  /** The stream of the currently active connection, for cancellation. */
  private activeStream: Readable | null = null;

  /** Aborts the current subscribe attempt, including its connect phase. */
  private activeAbort: AbortController | null = null;

  /** Timer handle of a pending reconnect, for cancellation. */
  private reconnectTimer: NodeJS.Timeout | null = null;

  /**
   * @param onTerminated - Runs once, before `end`, when the subscription
   *   terminates for any reason. Releases the client's subscription slot.
   */
  constructor(private readonly onTerminated: () => void) {
    super();
  }

  on(event: 'data', listener: (event: TradeEvent) => void): this;
  on(event: 'error', listener: (error: Error) => void): this;
  on(event: 'end', listener: () => void): this;
  on(event: 'gap', listener: (gap: TradeEventGap) => void): this;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  on(event: string, listener: (...args: any[]) => void): this {
    return super.on(event, listener);
  }

  /**
   * Cancels the subscription: aborts the connect phase, destroys the active
   * stream, clears any pending reconnect, releases the client and emits
   * `end`. Idempotent.
   */
  cancel(): void {
    this.terminate();
  }

  /** @internal Whether the subscription has terminated. */
  isCancelled(): boolean {
    return this.cancelled;
  }

  /** @internal Records the current attempt's controller so cancel() can abort it. */
  setActiveAbort(controller: AbortController | null): void {
    this.activeAbort = controller;
  }

  /** @internal Records the active stream so cancel() can tear it down. */
  setActiveStream(stream: Readable | null): void {
    this.activeStream = stream;
  }

  /** @internal Schedules the next reconnect attempt. */
  scheduleReconnect(delayMs: number, run: () => void): void {
    if (this.cancelled) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.cancelled) run();
    }, delayMs);
  }

  /** @internal Emits a decoded trade event. */
  emitData(event: TradeEvent): void {
    if (!this.cancelled) this.emit('data', event);
  }

  /** @internal Emits a gap notification. */
  emitGap(gap: TradeEventGap): void {
    if (!this.cancelled) this.emit('gap', gap);
  }

  /** @internal Emits an error on the subscription. */
  emitError(error: Error): void {
    if (!this.cancelled) this.emit('error', error);
  }

  /** @internal Terminates once the loop stops. */
  emitEnd(): void {
    this.terminate();
  }

  private terminate(): void {
    if (this.cancelled) return;
    this.cancelled = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.activeAbort?.abort();
    this.activeAbort = null;
    this.activeStream?.destroy();
    this.activeStream = null;
    this.onTerminated();
    this.emit('end');
  }
}

// ─── SseEventClient ──────────────────────────────────────────────────────────

/**
 * SSE client for subscribing to real-time trade events.
 *
 * @example
 * ```typescript
 * const client = new SseEventClient(sdkConfig, { retry: { maxAttempts: 5 } });
 * const sub = await client.subscribe({ accounts: ['12345'] });
 *
 * sub.on('data', (event) => {
 *   if (event.eventType > EventType.SubscribeExpired) {
 *     const data = JSON.parse(event.payload);
 *     console.log('Trade update:', data);
 *   }
 * });
 * sub.on('error', (err) => console.error(err));
 * // Later:
 * sub.cancel();
 * ```
 */
export class SseEventClient implements ITradeEventClient {
  private readonly sdkConfig: SdkConfig;
  private readonly config: SseEventConfig;
  private readonly endpointResolver: IEndpointResolver;
  private readonly transport: SseTransport;

  /** Resolved reconnection parameters. */
  private readonly maxRetries: number;
  private readonly fixedDelay: number;
  private readonly throttledBaseDelay: number;
  private readonly throttledMaxDelay: number;

  /** The live subscription; one at a time, released when it terminates. */
  private active: TradeEventSseSubscriptionImpl | null = null;

  /**
   * Creates a new SseEventClient.
   *
   * @param sdkConfig - The SDK configuration containing appKey, appSecret, and region.
   * @param config - Optional SSE-specific configuration (host, port, timeouts, retry).
   * @param endpointResolver - Optional custom endpoint resolver. Defaults to the
   *   standard resolver using the SDK's endpoint overrides.
   */
  constructor(
    sdkConfig: SdkConfig,
    config: SseEventConfig = {},
    endpointResolver?: IEndpointResolver,
  ) {
    this.sdkConfig = sdkConfig;
    this.config = config;
    this.endpointResolver = endpointResolver ?? new DefaultEndpointResolver(sdkConfig.endpoints);
    this.transport = config.transport ?? http2SseTransport;

    const retry = config.retry ?? {};
    // Default to unlimited retries: the server treats a mutual-exclusion
    // rejection as "try later", not a permanent failure, so the client must
    // keep retrying through rolling restarts and hard disconnects.
    this.maxRetries = retry.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.fixedDelay = retry.fixedDelay ?? DEFAULT_FIXED_DELAY;
    this.throttledBaseDelay = retry.throttledBaseDelay ?? DEFAULT_THROTTLED_BASE_DELAY;
    this.throttledMaxDelay = retry.throttledMaxDelay ?? DEFAULT_THROTTLED_MAX_DELAY;
  }

  /**
   * Opens an SSE subscription for trade events.
   *
   * The returned subscription begins connecting immediately and keeps
   * reconnecting (per the retry policy) until cancelled. Attach listeners
   * before or right after this call resolves. Once the subscription ends
   * (cancel, abort, fatal error or retries exhausted) the client accepts a
   * new subscription immediately, including from an `end` listener.
   *
   * @param request - The subscription parameters including account IDs.
   * @returns A promise resolving to the active subscription stream.
   * @throws {ValidationError} If no accounts are provided.
   * @throws {Error} If a subscription is already active.
   */
  async subscribe(request: TradeEventSubscribeRequest): Promise<SseTradeEventSubscription> {
    if (!request.accounts || request.accounts.length === 0) {
      throw new ValidationError('At least one account ID is required for trade event subscription');
    }
    if (this.active) {
      throw new Error(
        'Client is already subscribed. Cancel the existing subscription before creating a new one.',
      );
    }

    const { signal } = request;
    const onAbort = (): void => subscription.cancel();
    const subscription = new TradeEventSseSubscriptionImpl(() => {
      signal?.removeEventListener('abort', onAbort);
      if (this.active === subscription) this.active = null;
    });
    this.active = subscription;
    if (signal?.aborted) {
      subscription.cancel();
      return subscription;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    // Kick off the connect/reconnect loop without blocking the caller.
    void this.runSubscriptionLoop(subscription, request);
    return subscription;
  }

  /**
   * Drives the connect/reconnect loop for a subscription.
   *
   * The retry budget and throttled backoff restart once a stream is
   * established, so they bound each outage rather than the subscription's
   * lifetime. A replacement stream after an earlier one ended emits `gap`.
   *
   * @param subscription - The subscription wrapper to forward events to.
   * @param request - The original subscribe request.
   */
  private async runSubscriptionLoop(
    subscription: TradeEventSseSubscriptionImpl,
    request: TradeEventSubscribeRequest,
  ): Promise<void> {
    let attempt = 0;
    /** When an established stream of this subscription last ended. */
    let lostAt: number | null = null;
    /** Subscribe attempts since that stream ended. */
    let attemptsSinceLoss = 0;

    const onEstablished = (): void => {
      if (lostAt !== null) {
        subscription.emitGap({ disconnectedAt: lostAt, reconnectedAt: Date.now(), attempts: attemptsSinceLoss });
      }
      lostAt = null;
      attempt = 0;
    };

    // The loop body opens one stream; on completion it decides whether and
    // how long to wait before reconnecting. Reconnects are scheduled through
    // the subscription so cancellation can interrupt them.
    const runOnce = async (): Promise<void> => {
      if (subscription.isCancelled()) return;

      // true when the next retry should use throttled (jittered exponential)
      // backoff rather than the fixed delay.
      let throttled = false;
      let shouldRetry = false;
      let established = false;
      attemptsSinceLoss += 1;

      try {
        await this.openStream(subscription, request, () => {
          established = true;
          onEstablished();
        });
        // Stream closed by the server: no resume support, so reconnect with
        // the fixed delay.
        shouldRetry = true;
      } catch (error) {
        if (error instanceof FatalSubscriptionError) {
          // authError / subscribeExpired: reconnecting with the same
          // credentials fails again, so stop and surface the error. The
          // caller should refresh credentials and subscribe again.
          subscription.emitError(error);
          this.stop(subscription);
          return;
        }
        if (error instanceof ThrottledSubscriptionError) {
          // 429 or numOfConnExceed: the app key still has an active session.
          // Always retry, with jittered exponential backoff.
          subscription.emitError(error);
          shouldRetry = true;
          throttled = true;
        } else if (error instanceof NonRetryableError) {
          // 4xx other than 429: the request itself is wrong, retrying with
          // the same parameters would fail again.
          subscription.emitError(error.apiError);
          this.stop(subscription);
          return;
        } else {
          // Transport error or transient 5xx: retry with the fixed delay.
          subscription.emitError(error instanceof Error ? error : new Error(String(error)));
          shouldRetry = true;
        }
      }

      if (established) {
        lostAt = Date.now();
        attemptsSinceLoss = 0;
      }
      if (subscription.isCancelled()) return;

      if (!shouldRetry || (this.maxRetries >= 0 && attempt >= this.maxRetries)) {
        this.stop(subscription);
        return;
      }

      const delay = throttled
        ? this.computeThrottledDelay(attempt)
        : this.fixedDelay;
      attempt += 1;
      subscription.scheduleReconnect(delay, () => {
        void runOnce();
      });
    };

    await runOnce();
  }

  /**
   * Computes the jittered exponential backoff delay for throttled reconnects.
   *
   * Mirrors the Python SDK: `delay = min(max, base << retries)`, then the
   * actual wait is `delay/2 + random(0, delay/2)` to spread out retries.
   *
   * @param attempt - Zero-based retry attempt count.
   * @returns The delay in milliseconds before the next throttled retry.
   */
  private computeThrottledDelay(attempt: number): number {
    const shift = Math.min(attempt, MAX_BACKOFF_SHIFT);
    const delay = Math.min(this.throttledMaxDelay, this.throttledBaseDelay * 2 ** shift);
    return delay / 2 + Math.floor(Math.random() * (delay / 2 + 1));
  }

  /**
   * Terminates the subscription, which releases the client and emits `end`.
   *
   * @param subscription - The subscription that has stopped.
   */
  private stop(subscription: TradeEventSseSubscriptionImpl): void {
    subscription.emitEnd();
  }

  /**
   * Opens one SSE stream and processes frames until it ends or a fatal frame
   * is seen.
   *
   * @param subscription - The subscription wrapper to forward events to.
   * @param request - The subscribe request.
   * @param onEstablished - Called when the server accepts the stream (HTTP 200).
   * @returns A promise that resolves when the server closes the stream, or
   *   rejects with a transport error / {@link FatalSubscriptionError} /
   *   {@link ThrottledSubscriptionError}.
   */
  private async openStream(
    subscription: TradeEventSseSubscriptionImpl,
    request: TradeEventSubscribeRequest,
    onEstablished: () => void,
  ): Promise<void> {
    const url = this.resolveTarget();
    const subscribeType = this.config.subscribeType ?? request.subscribeType ?? DEFAULT_SUBSCRIBE_TYPE;
    const body = {
      subscribeType,
      timestamp: Date.now(),
      accounts: request.accounts ?? [],
    };
    const bodyString = JSON.stringify(body);
    const headers = this.buildHeaders(bodyString);

    const connectTimeout = this.config.connectTimeout ?? DEFAULT_CONNECT_TIMEOUT;
    const readTimeout = this.config.readTimeout ?? DEFAULT_READ_TIMEOUT;

    // The connect timer bounds only the connection phase; once headers arrive
    // it is cleared and inactivity is handled by the stream idle timer. The
    // same controller lets cancel() abort the attempt at any point.
    const abortController = new AbortController();
    subscription.setActiveAbort(abortController);
    const connectTimer = setTimeout(
      () => abortController.abort(new NetworkError(`SSE connect timeout after ${connectTimeout}ms`)),
      connectTimeout,
    );

    let response;
    try {
      response = await this.transport({
        url,
        headers,
        body: bodyString,
        signal: abortController.signal,
      });
    } catch (error) {
      subscription.setActiveAbort(null);
      throw new NetworkError(
        `SSE subscribe request failed: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error : undefined,
      );
    } finally {
      // Connection settled: stop the connect-phase timeout so it cannot
      // abort the live stream.
      clearTimeout(connectTimer);
    }

    const status = response.status;
    const stream = response.body;
    // A transport that resolves after abort must not leave a second live stream.
    if (abortController.signal.aborted || subscription.isCancelled()) {
      stream.destroy();
      subscription.setActiveAbort(null);
      if (subscription.isCancelled()) return;
      const reason: unknown = abortController.signal.reason;
      throw reason instanceof Error ? reason : new NetworkError('SSE subscribe aborted');
    }
    subscription.setActiveStream(stream);
    try {
      const requestId = response.headers['x-request-id'] ?? response.headers['X-Request-Id'];

      if (status !== 200) {
        const errorBody = await this.readErrorBody(stream);
        if (status === 429) {
          // Mutual-exclusion rejection: the app key already has an active
          // subscription. Retry with throttled backoff.
          throw new ThrottledSubscriptionError(
            `SSE subscribe throttled (HTTP 429): ${errorBody}`,
            status,
            requestId,
          );
        }
        const apiError = this.toApiError(status, errorBody, requestId);
        if (status >= 500) {
          // Transient server error: retry with the fixed delay.
          throw apiError;
        }
        // 400/401/403/404/405: the request itself is wrong, do not retry.
        throw new NonRetryableError(apiError);
      }

      onEstablished();
      await this.processStream(subscription, stream, readTimeout);
    } finally {
      subscription.setActiveStream(null);
      subscription.setActiveAbort(null);
    }
  }

  /**
   * Reads SSE frames off the stream and dispatches them, resolving when the
   * stream ends. Any chunk, including heartbeat comments, resets the idle
   * timer.
   *
   * @param subscription - The subscription wrapper.
   * @param stream - The readable HTTP response stream.
   * @param readTimeout - Inactivity timeout in milliseconds.
   */
  private processStream(
    subscription: TradeEventSseSubscriptionImpl,
    stream: Readable,
    readTimeout: number,
  ): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const parser = new SseParser();
      let settled = false;
      let idleTimer: NodeJS.Timeout | null = null;

      // Only this reader's listeners are removed: the transport's own (for
      // example, closing its HTTP/2 session on 'close') must keep running.
      const cleanup = (): void => {
        if (idleTimer) clearTimeout(idleTimer);
        stream.off('data', onData);
        stream.off('end', onEnd);
        stream.off('close', onEnd);
        stream.off('error', onError);
        // A late error on a released stream must not become an uncaught exception.
        if (!stream.listeners('error').includes(ignoreError)) stream.on('error', ignoreError);
        // Idempotent; guarantees 'close', which releases transport resources.
        stream.destroy();
      };

      const finish = (err?: Error): void => {
        if (settled) return;
        settled = true;
        cleanup();
        if (err) reject(err);
        else resolve();
      };

      const resetIdleTimer = (): void => {
        if (idleTimer) clearTimeout(idleTimer);
        idleTimer = setTimeout(
          () => finish(new NetworkError(`SSE read timeout after ${readTimeout}ms`)),
          readTimeout,
        );
      };

      const onData = (chunk: Buffer): void => {
        if (settled) return;
        resetIdleTimer();
        let frames;
        try {
          frames = parser.push(chunk);
        } catch (err) {
          finish(err instanceof Error ? err : new Error(String(err)));
          return;
        }
        for (const frame of frames) {
          const fatal = this.dispatchFrame(subscription, frame);
          if (fatal) {
            // Server closes the stream right after a fatal frame; stop reading.
            finish(fatal);
            return;
          }
          if (settled) return;
        }
      };
      const onEnd = (): void => finish();
      const onError = (err: Error): void => {
        finish(new NetworkError(`SSE stream error: ${err.message}`, err));
      };

      // Cancelled between the response and here: nothing to read.
      if (subscription.isCancelled() || stream.destroyed) {
        finish();
        return;
      }
      resetIdleTimer();
      stream.on('data', onData);
      stream.on('end', onEnd);
      // HTTP/2 streams may close without 'end' (reset, session loss, abort).
      stream.on('close', onEnd);
      stream.on('error', onError);
    });
  }

  /**
   * Decodes one frame and emits it, or returns a fatal/throttled error when
   * the frame ends the subscription.
   *
   * @param subscription - The subscription wrapper.
   * @param frame - The raw SSE frame.
   * @returns An error to terminate the stream, or null to keep reading.
   */
  private dispatchFrame(
    subscription: TradeEventSseSubscriptionImpl,
    frame: { event: string; data: string },
  ): Error | null {
    let decoded;
    try {
      decoded = decodeSseFrame(frame);
    } catch {
      // Ignore undecodable frames, matching the Python channel's behavior.
      return null;
    }
    const event = decoded.tradeEvent;
    switch (event.eventType) {
      case EventType.AuthError:
        return new FatalSubscriptionError(
          `Trade event subscription authentication failed: ${event.payload || 'invalid credentials'}`,
          'authError',
          event.requestId,
        );
      case EventType.SubscribeExpired:
        return new FatalSubscriptionError(
          `Trade event subscription expired: ${event.payload || 'renew required'}`,
          'subscribeExpired',
          event.requestId,
        );
      case EventType.NumOfConnExceed:
        return new ThrottledSubscriptionError(
          `Maximum number of concurrent connections exceeded: ${event.payload || 'limit reached'}`,
          undefined,
          event.requestId,
        );
      default:
        // SubscribeSuccess, Ping, and business events are all forwarded as data.
        subscription.emitData(event);
        return null;
    }
  }

  /**
   * Resolves the full SSE subscribe URL for the configured region/overrides.
   *
   * @returns The full subscribe URL.
   */
  private resolveTarget(): string {
    const host = this.config.host ?? this.endpointResolver.resolve(this.sdkConfig.region, 'events-api');
    const port = this.config.port ?? DEFAULT_PORT;
    const tlsEnable = this.config.tlsEnable ?? true;
    const scheme = tlsEnable ? 'https' : 'http';
    const subscribePath = this.config.subscribePath ?? DEFAULT_SUBSCRIBE_PATH;
    return `${scheme}://${host}:${port}${subscribePath}`;
  }

  /**
   * Builds the signed request headers for one subscribe attempt.
   *
   * @param bodyString - The exact JSON body being sent.
   * @returns The headers to attach to the request.
   */
  private buildHeaders(bodyString: string): Record<string, string> {
    const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    const nonce = randomUUID();
    const signature = signSseSubscribe(this.sdkConfig.appKey, this.sdkConfig.appSecret, bodyString, {
      nonce,
      timestamp,
    });

    return {
      'x-app-key': this.sdkConfig.appKey,
      'x-signature-algorithm': SIGN_ALGORITHM,
      'x-signature-version': SIGNATURE_VERSION,
      'x-signature-nonce': nonce,
      'x-timestamp': timestamp,
      'x-signature': signature,
      'x-request-id': randomUUID(),
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    };
  }

  /**
   * Reads a non-2xx error body from the stream, truncating overly long bodies.
   *
   * @param stream - The HTTP response stream.
   * @returns The error body text (possibly truncated).
   */
  private async readErrorBody(stream: Readable): Promise<string> {
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        if (Buffer.concat(chunks).length > MAX_ERROR_BODY_LENGTH) break;
      }
      const content = Buffer.concat(chunks).toString('utf8');
      return content.length > MAX_ERROR_BODY_LENGTH ? content.slice(0, MAX_ERROR_BODY_LENGTH) : content;
    } catch (err) {
      return `failed to read error body: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  /**
   * Converts a non-2xx response into an {@link ApiError}, extracting a nested
   * `error` message when the body is JSON.
   *
   * @param status - HTTP status code.
   * @param errorBody - The error body text.
   * @param requestId - The response request id, if any.
   * @returns A structured ApiError.
   */
  private toApiError(status: number, errorBody: string, requestId?: string): ApiError {
    let message = errorBody;
    if (errorBody) {
      try {
        const decoded: unknown = JSON.parse(errorBody);
        if (decoded && typeof decoded === 'object' && 'error' in decoded) {
          message = String((decoded as { error: unknown }).error);
        }
      } catch {
        // Not JSON, keep the raw body.
      }
    }
    return new ApiError(`SSE subscribe failed (HTTP ${status}): ${message}`, status, requestId, message);
  }
}

/** Swallows errors from a detached stream. */
function ignoreError(): void {}

// ─── Signing ─────────────────────────────────────────────────────────────────

/**
 * Computes the HMAC signature for an SSE subscribe request.
 *
 * The algorithm matches the gRPC channel exactly, differing only in the bytes
 * being signed (raw JSON body vs protobuf): no URI in the sign string, the
 * five x-* sign params sorted by key and joined with "=", a lowercase
 * SHA-256 body hash appended with "&", URL-encoded, then HMAC-SHA256 with the
 * key `appSecret + "&"`, Base64 encoded.
 *
 * @param appKey - The application key.
 * @param appSecret - The application secret.
 * @param bodyString - The exact JSON body bytes being sent.
 * @param overrides - Fixed nonce/timestamp for deterministic signing (testing).
 * @returns The Base64-encoded signature.
 * @throws {AuthenticationError} If the HMAC computation fails.
 */
export function signSseSubscribe(
  appKey: string,
  appSecret: string,
  bodyString: string,
  overrides: { nonce: string; timestamp: string },
): string {
  const signParams: Record<string, string> = {
    'x-app-key': appKey,
    'x-signature-algorithm': SIGN_ALGORITHM,
    'x-signature-version': SIGNATURE_VERSION,
    'x-signature-nonce': overrides.nonce,
    'x-timestamp': overrides.timestamp,
  };

  const bodyHash = createHash('sha256').update(bodyString, 'utf8').digest('hex');

  const sortedPairs = Object.entries(signParams)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}${PARAM_KV_JOIN}${v}`);

  let signString = sortedPairs.join(PARAM_KV_JOIN);
  signString = signString + PARAMS_JOIN + bodyHash;

  const encodedSignString = encodeURIComponent(signString).replace(/\+/g, '%20');

  try {
    const signingKey = appSecret + SECRET_TAILER;
    return createHmac('sha256', signingKey).update(encodedSignString, 'utf8').digest('base64');
  } catch (error) {
    throw new AuthenticationError(
      `Failed to compute SSE subscribe signature: ${error instanceof Error ? error.message : String(error)}`,
      error instanceof Error ? error : undefined,
    );
  }
}

// ─── Internal Error Types ────────────────────────────────────────────────────

/**
 * Error representing a fatal control frame (`authError`, `subscribeExpired`).
 * Reconnecting with the same credentials would fail again, so the loop stops.
 */
class FatalSubscriptionError extends Error {
  constructor(
    message: string,
    public readonly frame: string,
    public readonly requestId?: string,
  ) {
    super(message);
    this.name = 'FatalSubscriptionError';
  }
}

/**
 * Error representing a throttling rejection (HTTP 429 or a `numOfConnExceed`
 * frame). The loop retries with backoff.
 */
class ThrottledSubscriptionError extends Error {
  constructor(
    message: string,
    public readonly statusCode?: number,
    public readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ThrottledSubscriptionError';
  }
}

/**
 * Error representing a non-retryable client error (4xx other than 429). The
 * request itself is wrong; retrying with the same parameters would fail
 * again, so the loop stops. The wrapped {@link ApiError} is surfaced to the
 * caller.
 */
class NonRetryableError extends Error {
  constructor(public readonly apiError: ApiError) {
    super(apiError.message);
    this.name = 'NonRetryableError';
  }
}
