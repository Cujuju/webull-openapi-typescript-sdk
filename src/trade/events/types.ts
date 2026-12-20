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
 * Modified in this fork: injectable SSE transport, subscribe AbortSignal and
 * SSE gap notifications (TradeEventGap, SseTradeEventSubscription).
 */

/**
 * Type definitions for the gRPC-based trade event streaming system.
 *
 * This module defines all TypeScript interfaces and enums used by the
 * {@link GrpcEventClient} for subscribing to real-time trade events
 * (order status changes, position updates, fills, etc.) via gRPC
 * server-streaming.
 *
 * @module trade/events/types
 */

import type { RetryConfig } from '../../types/common';
import type { SseTransport } from './sse-transport';

// ─── Event Type Enum ─────────────────────────────────────────────────────────

/**
 * Enumeration of event types received in the gRPC subscription stream.
 *
 * These values correspond to the `EventType` enum in the protobuf definition
 * and indicate the nature of each streamed response message.
 */
export enum EventType {
  /** Subscription was successfully established. */
  SubscribeSuccess = 0,
  /** Keep-alive ping from the server. */
  Ping = 1,
  /** Authentication failed (invalid credentials or expired signature). */
  AuthError = 2,
  /** Maximum number of concurrent connections exceeded. */
  NumOfConnExceed = 3,
  /** Subscription has expired and needs to be renewed. */
  SubscribeExpired = 4,
}

// ─── Business Event Type Constants ───────────────────────────────────────────

/**
 * Business event type identifiers carried in a trade event.
 *
 * Unlike {@link EventType}, which describes connection/control frames, these
 * constants identify the business domain of an actual trade event. They are
 * matched against {@link TradeEvent.eventType} for events whose value is
 * greater than {@link EventType.SubscribeExpired}.
 */
export const BusinessEventType = {
  /** Order related event. */
  Order: 1024,
  /** Position related event. */
  Position: 1028,
  /** Option related event. */
  Option: 1032,
} as const;

/**
 * Subscription status change identifiers carried in a trade event.
 *
 * These are matched against {@link TradeEvent.subscribeType} to tell which
 * kind of status change the event describes.
 */
export const SubscribeStatus = {
  /** Order status changed. */
  OrderStatusChanged: 1,
  /** Position status changed. */
  PositionStatusChanged: 2,
  /** Option status changed. */
  OptionStatusChanged: 4,
} as const;

// ─── Configuration ───────────────────────────────────────────────────────────

/**
 * Configuration options for the gRPC trade event client.
 *
 * All fields are optional; the client resolves defaults from the SDK
 * configuration and endpoint resolver when not explicitly provided.
 */
export interface GrpcEventConfig {
  /**
   * gRPC host override.
   * If not set, the host is resolved from the SDK region using the endpoint resolver.
   */
  host?: string;

  /**
   * gRPC port number.
   * Defaults to 443 (standard gRPC over TLS).
   */
  port?: number;

  /**
   * Retry policy configuration for automatic reconnection on stream failures.
   * Controls backoff strategy and maximum retry attempts.
   */
  retry?: RetryConfig;
}

/**
 * Configuration options for the SSE (Server-Sent Events) trade event client.
 *
 * The SSE client is a drop-in alternative to the gRPC {@link GrpcEventConfig}
 * client. It delivers the same trade events over an HTTP `text/event-stream`
 * transport instead of gRPC server streaming. All fields are optional and
 * resolve sensible defaults from the SDK configuration.
 */
export interface SseEventConfig {
  /**
   * SSE host override.
   * If not set, the host is resolved from the SDK region using the endpoint resolver.
   */
  host?: string;

  /**
   * SSE port number.
   * Defaults to 443 (HTTPS). Set it explicitly when the push gateway listens
   * on a non-standard port (e.g. UAT environments).
   */
  port?: number;

  /**
   * Whether TLS is enabled. Defaults to true (https).
   * Set to false only for non-production environments that expose plain HTTP.
   */
  tlsEnable?: boolean;

  /**
   * Subscription type bitmask.
   * Defaults to 7 (order + position + option subscribed at once).
   */
  subscribeType?: number;

  /**
   * Subscribe request path appended to the host.
   * Defaults to `/subscribe/sse`.
   */
  subscribePath?: string;

  /**
   * Connection timeout in milliseconds for establishing the stream.
   * Defaults to 10000 (10s).
   */
  connectTimeout?: number;

  /**
   * Read timeout in milliseconds between two frames before the stream is
   * considered dead and rebuilt. Defaults to 45000 (45s), which tolerates two
   * missed server heartbeats (sent every 20s).
   */
  readTimeout?: number;

  /**
   * Reconnection policy for automatic re-subscription on stream failures.
   *
   * The SSE channel has no resume support, so every reconnect opens a brand
   * new subscription. The server requires clients to keep retrying with
   * backoff (a mutual-exclusion rejection is a "try later" signal, not a
   * permanent failure), so the default policy retries indefinitely.
   */
  retry?: SseRetryConfig;
  /**
   * Streaming transport. Defaults to native HTTP/2 (`node:http2`), TLS for
   * `tlsEnable: true`, cleartext h2c otherwise.
   */
  transport?: SseTransport;
}

/**
 * Reconnection policy for the SSE trade event client.
 *
 * Two backoff modes mirror the server contract:
 * - **Normal reconnects** (stream closed, read timeout, transient 5xx) use a
 *   fixed delay.
 * - **Throttled reconnects** (HTTP 429 or a `numOfConnExceed` frame — the
 *   app key already has an active subscription) use jittered exponential
 *   backoff, giving the previous session time to be released.
 */
export interface SseRetryConfig {
  /**
   * Maximum number of retries. A negative value (the default, -1) means retry
   * indefinitely, as required by the server for rolling restarts and hard
   * disconnects.
   */
  maxRetries?: number;

  /**
   * Fixed delay in milliseconds between normal reconnects. Defaults to 5000.
   */
  fixedDelay?: number;

  /**
   * Base delay in milliseconds for throttled (429 / numOfConnExceed) backoff.
   * Defaults to 5000.
   */
  throttledBaseDelay?: number;

  /**
   * Maximum delay in milliseconds for throttled backoff. Defaults to 60000.
   */
  throttledMaxDelay?: number;
}

// ─── Subscribe Request ───────────────────────────────────────────────────────

/**
 * Parameters for initiating a trade event subscription.
 *
 * At minimum, the caller must provide a list of account IDs to subscribe to.
 * The subscribe type is automatically determined based on the SDK region
 * unless explicitly overridden.
 */
export interface TradeEventSubscribeRequest {
  /**
   * List of account IDs to subscribe to for trade events.
   * Events for all specified accounts will be delivered on the same stream.
   */
  accounts: string[];

  /**
   * Subscription type identifier.
   * - `1` for non-US regions (HK, JP, SG, TH, AU)
   * - `3` for US region
   *
   * Automatically determined from the SDK region if not provided.
   */
  subscribeType?: number;
  /** Cancels the subscription when aborted (same as `subscription.cancel()`). */
  signal?: AbortSignal;
}

// ─── Trade Event ─────────────────────────────────────────────────────────────

/**
 * A decoded trade event received from the gRPC subscription stream.
 *
 * This interface represents a single event message after decoding from
 * the protobuf `SubscribeResponse` message. Events with `eventType` values
 * greater than {@link EventType.SubscribeExpired} contain actual trade data
 * in the `payload` field.
 */
export interface TradeEvent {
  /**
   * Type of event received.
   *
   * For connection/control frames this is one of the {@link EventType} values.
   * For business events the server sends a value greater than
   * {@link EventType.SubscribeExpired} (e.g. the {@link BusinessEventType}
   * identifiers), hence the type also allows an arbitrary number.
   */
  eventType: EventType | number;

  /** Subscription type matching the original request. */
  subscribeType: number;

  /** Content type of the payload (e.g., "application/json", "text/plain"). */
  contentType: string;

  /** Event payload data (typically JSON-encoded trade event details). */
  payload: string;

  /** Unique request identifier for tracing and debugging. */
  requestId: string;

  /** Server timestamp in milliseconds since epoch. */
  timestamp: number;
}

// ─── Subscription Interface ──────────────────────────────────────────────────

/**
 * Represents an active trade event subscription stream.
 *
 * Provides an EventEmitter-style interface for receiving trade events,
 * errors, and stream lifecycle notifications. Call {@link cancel} to
 * cleanly terminate the subscription.
 *
 * @example
 * ```typescript
 * const subscription = await eventClient.subscribe({ accounts: ['ACC123'] });
 *
 * subscription.on('data', (event) => {
 *   console.log('Trade event:', event.eventType, event.payload);
 * });
 *
 * subscription.on('error', (err) => {
 *   console.error('Stream error:', err.message);
 * });
 *
 * subscription.on('end', () => {
 *   console.log('Stream ended');
 * });
 *
 * // Later: cleanly terminate
 * subscription.cancel();
 * ```
 */
export interface TradeEventSubscription {
  /**
   * Registers an event listener on the subscription stream.
   *
   * @param event - The event type to listen for:
   *   - `'data'` — Fired for each trade event received from the server.
   *   - `'error'` — Fired when a stream error occurs (auth failure, connection loss).
   *   - `'end'` — Fired when the stream is cleanly terminated.
   * @param listener - The callback function to invoke when the event fires.
   * @returns The subscription instance for method chaining.
   */
  on(event: 'data', listener: (event: TradeEvent) => void): this;
  on(event: 'error', listener: (error: Error) => void): this;
  on(event: 'end', listener: () => void): this;

  /**
   * Cancels the subscription and cleanly terminates the gRPC stream.
   *
   * After calling cancel, no more events will be emitted. The 'end' event
   * will fire after the stream is fully closed.
   */
  cancel(): void;
}

/**
 * A window in which SSE trade events may have been missed.
 *
 * The SSE channel has no resume support, so events published between losing
 * a stream and establishing its replacement are not redelivered. Reconcile
 * through the REST API (order history, positions) when this is emitted.
 */
export interface TradeEventGap {
  /** When the previous stream ended, in ms since epoch. */
  disconnectedAt: number;
  /** When the replacement stream was established (HTTP 200), in ms since epoch. */
  reconnectedAt: number;
  /** Subscribe attempts made to establish the replacement, including the successful one. */
  attempts: number;
}

/**
 * SSE trade event subscription. Adds `gap`, emitted each time a replacement
 * stream is established after an earlier stream of this subscription ended.
 * It is not emitted for the first stream.
 */
export interface SseTradeEventSubscription extends TradeEventSubscription {
  on(event: 'data', listener: (event: TradeEvent) => void): this;
  on(event: 'error', listener: (error: Error) => void): this;
  on(event: 'end', listener: () => void): this;
  on(event: 'gap', listener: (gap: TradeEventGap) => void): this;
}

// ─── Client Interface ────────────────────────────────────────────────────────

/**
 * Interface for the gRPC trade event streaming client.
 *
 * Implementations of this interface manage the gRPC connection lifecycle,
 * authentication via HMAC signatures, and event stream delivery.
 */
export interface ITradeEventClient {
  /**
   * Opens a server-streaming subscription for trade events.
   *
   * Establishes a gRPC connection to the events API, authenticates using
   * HMAC-signed metadata, and returns a subscription object that emits
   * trade events as they arrive.
   *
   * Only one active subscription is allowed at a time. Attempting to
   * subscribe while another subscription is active will throw an error.
   *
   * @param request - The subscription parameters (accounts to monitor).
   * @returns A promise resolving to the active subscription stream.
   * @throws {ValidationError} If no accounts are provided.
   * @throws {AuthenticationError} If signature computation fails.
   * @throws {Error} If a subscription is already active.
   */
  subscribe(request: TradeEventSubscribeRequest): Promise<TradeEventSubscription>;
}
