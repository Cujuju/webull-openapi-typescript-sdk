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
 * Modified in this fork: gRPC packages are optional peers, loaded lazily on
 * first subscribe.
 */

/**
 * gRPC streaming client for real-time trade event subscriptions.
 *
 * This module implements the {@link ITradeEventClient} interface using
 * `@grpc/grpc-js` with dynamic proto loading via `@grpc/proto-loader`.
 * It provides:
 *
 * - **TLS channel credentials** for secure communication with the events API.
 * - **HMAC-signed call credentials** using the SDK's Signer to authenticate
 *   each subscription request via gRPC metadata headers.
 * - **Server-streaming RPC** that delivers trade events (order status changes,
 *   fills, position updates) in real-time.
 * - **Automatic reconnection** via the configured RetryPolicy on transient failures.
 * - **Typed error handling** for AuthError and NumOfConnExceed events.
 *
 * `@grpc/grpc-js` and `@grpc/proto-loader` are optional peer dependencies,
 * loaded on the first `subscribe()`. Install them to use this client; the SSE
 * client needs neither.
 *
 * ## Architecture
 *
 * The client loads the protobuf definition dynamically at runtime using
 * `@grpc/proto-loader`, avoiding the need for pre-compiled protobuf stubs.
 * Authentication is performed by computing an HMAC signature over the
 * serialized protobuf request bytes and attaching it as gRPC metadata.
 *
 * ## Usage Example
 *
 * ```typescript
 * import { GrpcEventClient } from './trade/events/grpc-event-client';
 *
 * const client = new GrpcEventClient(sdkConfig, {
 *   retry: { maxAttempts: 5, backoff: 'exponential' },
 * });
 *
 * const subscription = await client.subscribe({ accounts: ['ACC123', 'ACC456'] });
 *
 * subscription.on('data', (event) => {
 *   console.log('Trade event:', event.eventType, event.payload);
 * });
 *
 * subscription.on('error', (err) => {
 *   console.error('Stream error:', err);
 * });
 *
 * // Clean shutdown
 * subscription.cancel();
 * ```
 *
 * @module trade/events/grpc-event-client
 */

import * as path from 'node:path';
import { EventEmitter } from 'node:events';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import type * as grpc from '@grpc/grpc-js';
import type * as ProtoLoader from '@grpc/proto-loader';

import type { SdkConfig } from '../../types/common';
import type { IEndpointResolver } from '../../types/common';
import { DefaultRetryPolicy } from '../../core/retry';
import { DefaultEndpointResolver } from '../../core/endpoint-resolver';
import { AuthenticationError, NetworkError, ValidationError, WebullSdkError } from '../../core/errors';

import type {
  GrpcEventConfig,
  ITradeEventClient,
  TradeEvent,
  TradeEventSubscribeRequest,
  TradeEventSubscription,
} from './types';
import { EventType } from './types';

// ─── Constants ───────────────────────────────────────────────────────────────

/**
 * Path to the protobuf definition file, resolved relative to this module.
 */
const PROTO_PATH = path.resolve(__dirname, 'events.proto');

/**
 * Default gRPC port (TLS).
 */
const DEFAULT_PORT = 443;

/**
 * Separator used between key=value pairs when building the sign string
 * without a URI (gRPC signing mode). Matches Java/Python SDK behavior.
 */
const PARAM_KV_JOIN = '=';

/**
 * Separator used between parameters and for appending body hash.
 */
const PARAMS_JOIN = '&';

/**
 * Suffix appended to the app secret to form the HMAC signing key.
 */
const SECRET_TAILER = '&';

/**
 * Fixed signature version.
 */
const SIGNATURE_VERSION = '1.0';

// ─── Lazy gRPC Loading ───────────────────────────────────────────────────────

/** Runtime gRPC module, loaded on first subscribe. */
type GrpcModule = typeof grpc;

/** Error code when the optional gRPC peer dependencies are not installed. */
export const GRPC_PEER_MISSING = 'GRPC_PEER_MISSING';

/**
 * Loads the optional gRPC peers.
 *
 * @throws {WebullSdkError} With code {@link GRPC_PEER_MISSING} when either is absent.
 */
async function loadGrpc(): Promise<{ grpc: GrpcModule; protoLoader: typeof ProtoLoader }> {
  try {
    const [grpcModule, protoLoader] = await Promise.all([
      import('@grpc/grpc-js'),
      import('@grpc/proto-loader'),
    ]);
    return { grpc: grpcModule, protoLoader };
  } catch (error) {
    throw new WebullSdkError(
      'GrpcEventClient requires the optional peer dependencies @grpc/grpc-js and @grpc/proto-loader. '
        + 'Install them, or use SseEventClient instead.',
      GRPC_PEER_MISSING,
      error instanceof Error ? error : undefined,
    );
  }
}

// ─── Proto Type Definitions ──────────────────────────────────────────────────

/**
 * Interface for the dynamically loaded EventService gRPC client.
 * Methods are accessed dynamically since the proto is loaded at runtime.
 */
interface EventServiceClientInstance {
  Subscribe(request: unknown): grpc.ClientReadableStream<unknown>;
}

// ─── TradeEventSubscriptionImpl ──────────────────────────────────────────────

/**
 * Implementation of the {@link TradeEventSubscription} interface.
 *
 * Wraps a gRPC server-streaming call and translates raw protobuf responses
 * into typed {@link TradeEvent} objects emitted via the EventEmitter pattern.
 * Handles special event types (AuthError, NumOfConnExceed) by emitting
 * typed errors on the 'error' channel.
 */
class TradeEventSubscriptionImpl extends EventEmitter implements TradeEventSubscription {
  /** Whether the subscription has been cancelled by the user. */
  private cancelled = false;

  /**
   * Creates a new TradeEventSubscriptionImpl wrapping a gRPC stream.
   *
   * @param stream - The underlying gRPC readable stream from the Subscribe RPC.
   */
  constructor(private readonly stream: grpc.ClientReadableStream<unknown>) {
    super();
    this.setupStreamHandlers();
  }

  /**
   * Registers an event listener on the subscription stream.
   *
   * @param event - Event name ('data', 'error', or 'end').
   * @param listener - Callback function.
   * @returns This instance for chaining.
   */
  on(event: 'data', listener: (event: TradeEvent) => void): this;
  on(event: 'error', listener: (error: Error) => void): this;
  on(event: 'end', listener: () => void): this;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  on(event: string, listener: (...args: any[]) => void): this {
    return super.on(event, listener);
  }

  /**
   * Cancels the subscription and cleanly terminates the gRPC stream.
   *
   * After calling cancel, no more events will be emitted.
   */
  cancel(): void {
    if (this.cancelled) return;
    this.cancelled = true;
    this.stream.cancel();
  }

  /**
   * Sets up event handlers on the underlying gRPC stream to decode
   * responses and emit typed events.
   */
  private setupStreamHandlers(): void {
    this.stream.on('data', (response: Record<string, unknown>) => {
      if (this.cancelled) return;

      const event = this.decodeResponse(response);

      // Handle special error event types
      if (event.eventType === EventType.AuthError) {
        const error = new AuthenticationError(
          `Trade event subscription authentication failed: ${event.payload || 'invalid credentials'}`,
        );
        this.emit('error', error);
        return;
      }

      if (event.eventType === EventType.NumOfConnExceed) {
        const error = new Error(
          `Maximum number of concurrent connections exceeded: ${event.payload || 'limit reached'}`,
        );
        error.name = 'NumOfConnExceedError';
        this.emit('error', error);
        return;
      }

      // Emit all events (including Ping, SubscribeSuccess, SubscribeExpired, and data events)
      this.emit('data', event);
    });

    this.stream.on('error', (error: Error) => {
      if (this.cancelled) return;
      this.emit('error', error);
    });

    this.stream.on('end', () => {
      this.emit('end');
    });
  }

  /**
   * Decodes a raw protobuf response object into a typed {@link TradeEvent}.
   *
   * @param response - The raw response from the gRPC stream.
   * @returns A typed TradeEvent object.
   */
  private decodeResponse(response: Record<string, unknown>): TradeEvent {
    return {
      eventType: (response.eventType as number) ?? EventType.SubscribeSuccess,
      subscribeType: (response.subscribeType as number) ?? 0,
      contentType: (response.contentType as string) ?? '',
      payload: (response.payload as string) ?? '',
      requestId: (response.requestId as string) ?? '',
      timestamp: Number(response.timestamp ?? 0),
    };
  }
}

// ─── GrpcEventClient ─────────────────────────────────────────────────────────

/**
 * gRPC client for subscribing to real-time trade events.
 *
 * This client manages the full lifecycle of a gRPC trade event subscription:
 * 1. Loads the protobuf definition dynamically
 * 2. Establishes a TLS-secured gRPC channel
 * 3. Authenticates via HMAC-signed metadata (call credentials)
 * 4. Opens a server-streaming RPC for event delivery
 * 5. Handles reconnection on transient failures via RetryPolicy
 *
 * Only one active subscription is allowed at a time to prevent resource
 * leaks and duplicate event delivery.
 *
 * @example
 * ```typescript
 * const eventClient = new GrpcEventClient(sdkConfig);
 * const sub = await eventClient.subscribe({ accounts: ['12345'] });
 *
 * sub.on('data', (event) => {
 *   if (event.eventType > EventType.SubscribeExpired) {
 *     // This is an actual trade event (order change, fill, etc.)
 *     const data = JSON.parse(event.payload);
 *     console.log('Trade update:', data);
 *   }
 * });
 * ```
 */
export class GrpcEventClient implements ITradeEventClient {
  /** SDK configuration containing credentials and region. */
  private readonly sdkConfig: SdkConfig;

  /** gRPC event client configuration. */
  private readonly config: GrpcEventConfig;

  /** Endpoint resolver for determining the events API hostname. */
  private readonly endpointResolver: IEndpointResolver;

  /** Retry policy for reconnection on transient failures. */
  private readonly retryPolicy: DefaultRetryPolicy;

  /** Whether a subscription is currently active (prevents concurrent subscriptions). */
  private subscribing = false;

  /**
   * Creates a new GrpcEventClient.
   *
   * @param sdkConfig - The SDK configuration containing appKey, appSecret, and region.
   * @param config - Optional gRPC-specific configuration (host, port, retry settings).
   * @param endpointResolver - Optional custom endpoint resolver. Defaults to the
   *   standard resolver using the SDK's endpoint overrides.
   */
  constructor(
    sdkConfig: SdkConfig,
    config: GrpcEventConfig = {},
    endpointResolver?: IEndpointResolver,
  ) {
    this.sdkConfig = sdkConfig;
    this.config = config;
    this.endpointResolver = endpointResolver ?? new DefaultEndpointResolver(sdkConfig.endpoints);
    this.retryPolicy = new DefaultRetryPolicy(config.retry ?? sdkConfig.retry);
  }

  /**
   * Opens a server-streaming subscription for trade events.
   *
   * Establishes a gRPC connection, authenticates using HMAC-signed metadata,
   * and returns a subscription that emits trade events as they arrive from
   * the server.
   *
   * @param request - The subscription parameters including account IDs.
   * @returns A promise resolving to the active subscription stream.
   * @throws {ValidationError} If no accounts are provided.
   * @throws {AuthenticationError} If signature computation fails.
   * @throws {Error} If a subscription is already active.
   */
  async subscribe(request: TradeEventSubscribeRequest): Promise<TradeEventSubscription> {
    // Validate request
    if (!request.accounts || request.accounts.length === 0) {
      throw new ValidationError('At least one account ID is required for trade event subscription');
    }

    // Prevent concurrent subscriptions
    if (this.subscribing) {
      throw new Error('Client is already subscribed. Cancel the existing subscription before creating a new one.');
    }
    this.subscribing = true;

    try {
      return await this.createSubscription(request);
    } catch (error) {
      this.subscribing = false;
      throw error;
    }
  }

  /**
   * Creates the gRPC subscription with proto loading, channel setup, and stream opening.
   *
   * @param request - The subscription parameters.
   * @returns The active subscription stream.
   */
  private async createSubscription(request: TradeEventSubscribeRequest): Promise<TradeEventSubscription> {
    // Resolve host and port
    const host = this.config.host
      ?? this.endpointResolver.resolve(this.sdkConfig.region, 'events-api');
    const port = this.config.port ?? DEFAULT_PORT;
    const target = `${host}:${port}`;

    // Load the optional gRPC peers, then the proto definition.
    const { grpc, protoLoader } = await loadGrpc();
    const packageDef = await protoLoader.load(PROTO_PATH, {
      keepCase: true,
      longs: Number,
      enums: Number,
      defaults: true,
      oneofs: true,
    });
    const proto = grpc.loadPackageDefinition(packageDef);

    // Navigate to the EventService in the loaded package
    // The proto structure mirrors the package path: grpc.trade.event.EventService
    const grpcPkg = proto['grpc'] as Record<string, unknown> | undefined;
    const tradePkg = grpcPkg?.['trade'] as Record<string, unknown> | undefined;
    const eventPkg = tradePkg?.['event'] as Record<string, grpc.ServiceClientConstructor> | undefined;
    const EventServiceClient = eventPkg?.['EventService'];

    if (!EventServiceClient) {
      throw new ValidationError('Failed to load EventService from proto definition');
    }

    // Determine subscribe type based on region
    const subscribeType = request.subscribeType
      ?? (this.sdkConfig.region === 'us' ? 3 : 1);

    // Build the gRPC request object
    const grpcRequest = {
      subscribeType,
      timestamp: Date.now(),
      contentType: '',
      payload: '',
      accounts: request.accounts,
    };

    // Create TLS channel credentials
    const channelCredentials = grpc.credentials.createSsl();

    // Serialize the request to get bytes for signing
    const requestBytes = this.serializeRequest(grpcRequest);

    // Create signed call credentials
    const callCredentials = this.createCallCredentials(grpc, requestBytes);

    // Combine channel credentials with call credentials
    const combinedCredentials = grpc.credentials.combineChannelCredentials(
      channelCredentials,
      callCredentials,
    );

    // Create the authenticated gRPC client with combined credentials
    const authenticatedClient = new EventServiceClient(
      target, combinedCredentials,
    ) as unknown as EventServiceClientInstance;

    // Open the server-streaming call
    const stream = authenticatedClient.Subscribe(grpcRequest);

    // Wrap in subscription implementation
    const subscription = new TradeEventSubscriptionImpl(stream);

    // Handle subscription end to release the lock
    subscription.on('end', () => {
      this.subscribing = false;
    });

    subscription.on('error', () => {
      // On error, attempt reconnection via retry policy if applicable
      // The subscription remains active until explicitly cancelled
    });

    // Set up reconnection logic
    this.setupReconnection(grpc, subscription, request, host, port, EventServiceClient);

    return subscription;
  }

  /**
   * Serializes a gRPC request object to bytes for signature computation.
   *
   * Since we use dynamic proto loading, we manually construct the protobuf
   * wire format. For the signing algorithm, we need the SHA-256 hash of the
   * serialized bytes, so we use a simplified serialization that matches
   * the protobuf encoding.
   *
   * @param request - The gRPC request object to serialize.
   * @returns Buffer containing the serialized request bytes.
   */
  private serializeRequest(request: {
    subscribeType: number;
    timestamp: number;
    contentType: string;
    payload: string;
    accounts: string[];
  }): Buffer {
    // Manual protobuf serialization matching the proto field numbers:
    // field 1: uint32 subscribeType (varint)
    // field 2: int64 timestamp (varint)
    // field 3: string contentType (length-delimited)
    // field 4: string payload (length-delimited)
    // field 5: repeated string accounts (length-delimited)
    const parts: Buffer[] = [];

    // Field 1: subscribeType (field number 1, wire type 0 = varint)
    if (request.subscribeType !== 0) {
      parts.push(this.encodeVarintField(1, request.subscribeType));
    }

    // Field 2: timestamp (field number 2, wire type 0 = varint)
    if (request.timestamp !== 0) {
      parts.push(this.encodeVarintField(2, request.timestamp));
    }

    // Field 3: contentType (field number 3, wire type 2 = length-delimited)
    if (request.contentType.length > 0) {
      parts.push(this.encodeStringField(3, request.contentType));
    }

    // Field 4: payload (field number 4, wire type 2 = length-delimited)
    if (request.payload.length > 0) {
      parts.push(this.encodeStringField(4, request.payload));
    }

    // Field 5: accounts (field number 5, wire type 2 = length-delimited, repeated)
    for (const account of request.accounts) {
      parts.push(this.encodeStringField(5, account));
    }

    return Buffer.concat(parts);
  }

  /**
   * Encodes a varint field (tag + value) into a buffer.
   *
   * @param fieldNumber - The protobuf field number.
   * @param value - The integer value to encode.
   * @returns Buffer with the encoded field.
   */
  private encodeVarintField(fieldNumber: number, value: number): Buffer {
    const tag = (fieldNumber << 3) | 0; // wire type 0 = varint
    const tagBytes = this.encodeVarint(tag);
    const valueBytes = this.encodeVarint(value);
    return Buffer.concat([tagBytes, valueBytes]);
  }

  /**
   * Encodes a string field (tag + length + data) into a buffer.
   *
   * @param fieldNumber - The protobuf field number.
   * @param value - The string value to encode.
   * @returns Buffer with the encoded field.
   */
  private encodeStringField(fieldNumber: number, value: string): Buffer {
    const tag = (fieldNumber << 3) | 2; // wire type 2 = length-delimited
    const tagBytes = this.encodeVarint(tag);
    const strBytes = Buffer.from(value, 'utf8');
    const lenBytes = this.encodeVarint(strBytes.length);
    return Buffer.concat([tagBytes, lenBytes, strBytes]);
  }

  /**
   * Encodes an integer as a protobuf varint.
   *
   * @param value - The integer to encode (supports up to 64-bit via BigInt internally).
   * @returns Buffer containing the varint bytes.
   */
  private encodeVarint(value: number): Buffer {
    const bytes: number[] = [];
    // Handle large numbers (timestamps) that exceed 32 bits
    let remaining = BigInt(value);
    do {
      let byte = Number(remaining & 0x7Fn);
      remaining >>= 7n;
      if (remaining > 0n) {
        byte |= 0x80;
      }
      bytes.push(byte);
    } while (remaining > 0n);
    return Buffer.from(bytes);
  }

  /**
   * Creates gRPC call credentials with HMAC signature metadata.
   *
   * The signature is computed over the serialized protobuf request bytes
   * using the same algorithm as the HTTP signer, but adapted for gRPC:
   * - No URI in the sign string (gRPC has no HTTP path)
   * - Body hash is SHA-256 of the raw protobuf bytes (lowercase hex)
   * - Sign params are joined with "=" separator (matching Java/Python SDKs)
   * - Always signs with HMAC-SHA256, regardless of host.
   *
   * @param grpc - The loaded gRPC module.
   * @param requestBytes - The serialized protobuf request bytes.
   * @returns gRPC CallCredentials that attach the signature as metadata.
   */
  private createCallCredentials(grpc: GrpcModule, requestBytes: Buffer): grpc.CallCredentials {
    return grpc.credentials.createFromMetadataGenerator((_params, callback) => {
      try {
        const metadata = new grpc.Metadata();

        // Generate signing parameters — timestamp must be ISO 8601
        const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
        const nonce = randomUUID();

        // v3 always signs with HMAC-SHA256, regardless of host.
        const algorithm = 'HMAC-SHA256';

        // Build sign params map (only these 5 params, NO host — matching Java/Python SDKs)
        const signParams: Record<string, string> = {
          'x-app-key': this.sdkConfig.appKey,
          'x-signature-algorithm': algorithm,
          'x-signature-version': SIGNATURE_VERSION,
          'x-signature-nonce': nonce,
          'x-timestamp': timestamp,
        };

        // Compute the SHA-256 body hash of the serialized protobuf bytes.
        // NOTE: hash is lowercase hex (matching the Java/Python SDKs' sha256_hex).
        const bodyHash = createHash('sha256')
          .update(requestBytes)
          .digest('hex');  // lowercase, NOT toUpperCase()

        // Build sign string (no URI for gRPC)
        // Sort params alphabetically, join each as "key=value", then join pairs with "="
        // This matches the Java/Python SDK behavior for the no-URI case
        const sortedPairs = Object.entries(signParams)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => `${k}${PARAM_KV_JOIN}${v}`);

        let signString = sortedPairs.join(PARAM_KV_JOIN);

        // Append body hash
        signString = signString + PARAMS_JOIN + bodyHash;

        // URL-encode the sign string
        const encodedSignString = encodeURIComponent(signString).replace(/\+/g, '%20');

        // Compute HMAC-SHA256 signature.
        const signingKey = this.sdkConfig.appSecret + SECRET_TAILER;
        const signature = createHmac('sha256', signingKey)
          .update(encodedSignString, 'utf8')
          .digest('base64');

        // Set metadata headers
        metadata.set('x-app-key', this.sdkConfig.appKey);
        metadata.set('x-signature-algorithm', algorithm);
        metadata.set('x-signature-version', SIGNATURE_VERSION);
        metadata.set('x-signature-nonce', nonce);
        metadata.set('x-timestamp', timestamp);
        metadata.set('x-signature', signature);

        callback(null, metadata);
      } catch (error) {
        const authError = new AuthenticationError(
          `Failed to compute gRPC call credentials: ${error instanceof Error ? error.message : String(error)}`,
          error instanceof Error ? error : undefined,
        );
        callback(authError);
      }
    });
  }

  /**
   * Sets up automatic reconnection logic for the subscription stream.
   *
   * When the stream ends unexpectedly (not cancelled by user), the retry
   * policy determines whether and when to reconnect. On reconnection,
   * a new stream is opened and events are forwarded to the original
   * subscription's event emitter.
   *
   * @param grpc - The loaded gRPC module.
   * @param subscription - The subscription wrapper to forward events to.
   * @param request - The original subscribe request for reconnection.
   * @param host - The resolved events API hostname.
   * @param port - The gRPC port.
   * @param ServiceClient - The gRPC service client constructor.
   */
  private setupReconnection(
    grpc: GrpcModule,
    subscription: TradeEventSubscriptionImpl,
    request: TradeEventSubscribeRequest,
    host: string,
    port: number,
    ServiceClient: grpc.ServiceClientConstructor,
  ): void {
    let attempt = 0;

    const handleStreamEnd = (): void => {
      // Don't reconnect if cancelled by user
      if ((subscription as unknown as { cancelled: boolean }).cancelled) {
        this.subscribing = false;
        return;
      }

      // Check retry policy
      // NetworkError, not a plain Error: DefaultRetryPolicy only retries
      // ApiError and NetworkError, so a plain Error never reconnected.
      const error = new NetworkError('Stream ended unexpectedly');
      if (!this.retryPolicy.shouldRetry(attempt, error)) {
        this.subscribing = false;
        // Remove this listener before emitting 'end' to prevent infinite recursion
        subscription.removeListener('end', handleStreamEnd);
        subscription.emit('end');
        return;
      }

      // Wait and reconnect
      const delay = this.retryPolicy.getDelay(attempt);
      attempt++;

      setTimeout(() => {
        if ((subscription as unknown as { cancelled: boolean }).cancelled) {
          this.subscribing = false;
          return;
        }

        try {
          this.reconnect(grpc, subscription, request, host, port, ServiceClient);
        } catch (reconnectError) {
          subscription.emit('error', reconnectError);
          this.subscribing = false;
        }
      }, delay);
    };

    // A delivered event proves the (re)connected stream works, so the next
    // disconnect gets the full retry budget again. Auth and connection-limit
    // errors are emitted as 'error', not 'data', so they do not reset it.
    subscription.on('data', () => {
      attempt = 0;
    });

    // Listen for stream end to trigger reconnection
    subscription.on('end', handleStreamEnd);
  }

  /**
   * Reconnects the subscription by opening a new gRPC stream.
   *
   * @param grpc - The loaded gRPC module.
   * @param subscription - The existing subscription to forward events to.
   * @param request - The original subscribe request.
   * @param host - The events API hostname.
   * @param port - The gRPC port.
   * @param ServiceClient - The gRPC service client constructor.
   */
  private reconnect(
    grpc: GrpcModule,
    subscription: TradeEventSubscriptionImpl,
    request: TradeEventSubscribeRequest,
    host: string,
    port: number,
    ServiceClient: grpc.ServiceClientConstructor,
  ): void {
    const target = `${host}:${port}`;
    const subscribeType = request.subscribeType
      ?? (this.sdkConfig.region === 'us' ? 3 : 1);

    const grpcRequest = {
      subscribeType,
      timestamp: Date.now(),
      contentType: '',
      payload: '',
      accounts: request.accounts,
    };

    const requestBytes = this.serializeRequest(grpcRequest);
    const callCredentials = this.createCallCredentials(grpc, requestBytes);
    const channelCredentials = grpc.credentials.createSsl();
    const combinedCredentials = grpc.credentials.combineChannelCredentials(
      channelCredentials,
      callCredentials,
    );

    const client = new ServiceClient(
      target, combinedCredentials,
    ) as unknown as EventServiceClientInstance;
    const stream = client.Subscribe(grpcRequest);

    // Forward events from the new stream to the existing subscription
    stream.on('data', (response: Record<string, unknown>) => {
      if ((subscription as unknown as { cancelled: boolean }).cancelled) return;

      const event: TradeEvent = {
        eventType: (response.eventType as number) ?? EventType.SubscribeSuccess,
        subscribeType: (response.subscribeType as number) ?? 0,
        contentType: (response.contentType as string) ?? '',
        payload: (response.payload as string) ?? '',
        requestId: (response.requestId as string) ?? '',
        timestamp: Number(response.timestamp ?? 0),
      };

      if (event.eventType === EventType.AuthError) {
        const error = new AuthenticationError(
          `Trade event subscription authentication failed: ${event.payload || 'invalid credentials'}`,
        );
        subscription.emit('error', error);
        return;
      }

      if (event.eventType === EventType.NumOfConnExceed) {
        const error = new Error(
          `Maximum number of concurrent connections exceeded: ${event.payload || 'limit reached'}`,
        );
        error.name = 'NumOfConnExceedError';
        subscription.emit('error', error);
        return;
      }

      subscription.emit('data', event);
    });

    stream.on('error', (error: Error) => {
      if ((subscription as unknown as { cancelled: boolean }).cancelled) return;
      subscription.emit('error', error);
    });

    stream.on('end', () => {
      subscription.emit('end');
    });

    // Update the cancel method to cancel the new stream
    const originalCancel = subscription.cancel.bind(subscription);
    subscription.cancel = (): void => {
      stream.cancel();
      originalCancel();
    };
  }

}
