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
 * Modified in this fork: explicit authenticate() with AbortSignal.
 */

/**
 * WebullClient facade — the primary entry point for the Webull OpenAPI TypeScript SDK.
 *
 * This module provides the {@link WebullClient} class which acts as a unified facade
 * over all SDK sub-clients. It validates configuration, instantiates shared core
 * components (Signer, EndpointResolver, HttpClient, RetryPolicy), and exposes
 * sub-clients as properties for convenient access.
 *
 * ## Quick Start
 *
 * ```typescript
 * import { WebullClient } from '@webull/openapi-sdk';
 *
 * const client = new WebullClient({
 *   appKey: 'your-app-key',
 *   appSecret: 'your-app-secret',
 *   region: 'us',
 * });
 *
 * // Trade operations
 * const accounts = await client.trade.getAccountList();
 *
 * // Market data
 * const bars = await client.data.getBars({
 *   symbol: 'AAPL',
 *   category: 'US_STOCK',
 *   timespan: 'D',
 *   count: 30,
 * });
 *
 * // Real-time streaming
 * await client.streaming.connect();
 * await client.streaming.addSubscription({
 *   symbols: ['AAPL'],
 *   category: 'US_STOCK',
 *   subTypes: ['SNAPSHOT'],
 * });
 *
 * // Trade event streaming
 * const subscription = await client.events.subscribe({
 *   accounts: ['ACC123'],
 * });
 * subscription.on('data', (event) => console.log(event));
 * ```
 *
 * @module client
 */

import type { SdkConfig } from './types/common';
import type { StreamingConfig } from './types/streaming';
import type { GrpcEventConfig, SseEventConfig } from './trade/events/types';
import { resolveConfig } from './config';
import type { ResolvedConfig } from './config';
import { DefaultSigner } from './core/signer';
import { DefaultEndpointResolver } from './core/endpoint-resolver';
import { DefaultRetryPolicy } from './core/retry';
import { HttpClient } from './core/http-client';
import type { TokenManagerConfig } from './core/token-manager';
import { TradeClient } from './trade/trade-client';
import { DataClient } from './data/data-client';
import { DataStreamingClient } from './data/streaming-client';
import { GrpcEventClient } from './trade/events/grpc-event-client';
import { SseEventClient } from './trade/events/sse-event-client';


// ─── WebullClient Options ────────────────────────────────────────────────────

/**
 * Extended options for the WebullClient constructor.
 *
 * Includes the base SDK configuration plus optional streaming and event
 * client configuration overrides.
 */
export interface WebullClientOptions extends SdkConfig {
  /** Configuration overrides for the MQTT streaming client. */
  streaming?: StreamingConfig;

  /** Configuration overrides for the gRPC trade event client. */
  events?: GrpcEventConfig;

  /** Configuration overrides for the SSE trade event client. */
  sseEvents?: SseEventConfig;

  /**
   * Token (2FA) management configuration.
   *
   * When 2FA is enabled for your app, {@link WebullClient.authenticate} runs
   * token creation and verification polling. Configure timing and storage here.
   *
   * @default { autoToken: true, tokenCheckDurationSeconds: 300, tokenCheckIntervalSeconds: 5 }
   */
  token?: TokenManagerConfig;
}

// ─── WebullClient Class ──────────────────────────────────────────────────────

/**
 * Unified facade for the Webull OpenAPI TypeScript SDK.
 *
 * The WebullClient validates configuration, instantiates all shared core
 * components, and exposes sub-clients as read-only properties. It is the
 * recommended way to interact with the Webull API from TypeScript/Node.js.
 *
 * ## Sub-Clients
 *
 * | Property | Type | Description |
 * |----------|------|-------------|
 * | `trade` | {@link TradeClient} | Account management, order operations, instruments |
 * | `data` | {@link DataClient} | Market data queries (bars, quotes, snapshots, ticks) |
 * | `streaming` | {@link DataStreamingClient} | Real-time MQTT market data streaming |
 * | `events` | {@link GrpcEventClient} | Real-time gRPC trade event streaming |
 *
 * ## Lifecycle
 *
 * The WebullClient itself is stateless after construction. The `streaming` and
 * `events` sub-clients manage their own connection lifecycles. Call
 * `streaming.disconnect()` and `subscription.cancel()` when done.
 *
 * @example
 * ```typescript
 * import { WebullClient } from '@webull/openapi-sdk';
 *
 * const client = new WebullClient({
 *   appKey: 'your-app-key',
 *   appSecret: 'your-app-secret',
 *   region: 'us',
 *   timeout: 10000,
 *   retry: { maxAttempts: 5, backoff: 'exponential' },
 *   streaming: { tls: true, connectTimeout: 10000 },
 *   events: { retry: { maxAttempts: 3 } },
 * });
 *
 * // Use sub-clients
 * const balance = await client.trade.getAccountBalance('ACC123');
 * const snapshot = await client.data.getSnapshots({
 *   symbols: 'AAPL',
 *   category: 'US_STOCK',
 * });
 * ```
 */
export class WebullClient {
  /** The Trade API client for account management and order operations. */
  public readonly trade: TradeClient;

  /** The Data API client for market data queries. */
  public readonly data: DataClient;

  /** The MQTT streaming client for real-time market data. */
  public readonly streaming: DataStreamingClient;

  /** The gRPC event client for real-time trade event streaming. */
  public readonly events: GrpcEventClient;

  /**
   * The SSE event client for real-time trade event streaming.
   *
   * A drop-in alternative to {@link events} that delivers the same trade
   * events over an HTTP `text/event-stream` transport instead of gRPC. Only
   * one subscription per app key may be active across both channels.
   */
  public readonly sseEvents: SseEventClient;

  /** The fully-resolved SDK configuration (available for advanced use cases). */
  public readonly config: ResolvedConfig;

  /**
   * Creates a new WebullClient instance.
   *
   * This constructor:
   * 1. Validates the provided configuration (throws {@link ValidationError} on failure)
   * 2. Resolves default values for optional fields
   * 3. Instantiates shared core components (Signer, EndpointResolver, RetryPolicy, HttpClient)
   * 4. Creates all sub-clients with the shared components
   *
   * @param options - SDK configuration including credentials, region, and optional overrides.
   * @throws {ValidationError} If required configuration fields are missing or invalid.
   *
   * @example
   * ```typescript
   * // Minimal configuration
   * const client = new WebullClient({
   *   appKey: 'your-app-key',
   *   appSecret: 'your-app-secret',
   *   region: 'us',
   * });
   *
   * // Full configuration with all options
   * const client = new WebullClient({
   *   appKey: 'your-app-key',
   *   appSecret: 'your-app-secret',
   *   region: 'hk',
   *   accessToken: 'oauth-token',
   *   timeout: 20000,
   *   endpoints: { 'api': 'custom-api.example.com' },
   *   retry: { maxAttempts: 5, backoff: 'exponential', baseDelay: 2000 },
   *   streaming: { tls: true, port: 8883, connectTimeout: 10000 },
   *   events: { port: 443, retry: { maxAttempts: 3 } },
   * });
   * ```
   */
  constructor(options: WebullClientOptions) {
    // Step 1: Validate and resolve configuration with defaults
    this.config = resolveConfig(options);

    // Step 2: Create shared core components
    const signer = new DefaultSigner(this.config.appKey, this.config.appSecret);
    const endpointResolver = new DefaultEndpointResolver(this.config.endpoints);
    const retryPolicy = new DefaultRetryPolicy(this.config.retry);

    // Step 3: Create the HTTP client with all core dependencies
    const httpClient = new HttpClient(this.config, signer, endpointResolver, retryPolicy, options.token);

    // Step 4: Create sub-clients
    this.trade = new TradeClient(httpClient);
    this.data = new DataClient(httpClient);
    this.streaming = new DataStreamingClient(
      options,
      httpClient,
      options.streaming,
      endpointResolver,
      retryPolicy,
    );
    this.events = new GrpcEventClient(
      options,
      options.events,
      endpointResolver,
    );
    this.sseEvents = new SseEventClient(
      options,
      options.sseEvents,
      endpointResolver,
    );

    // Keep a reference to the shared HTTP client for eager token initialization.
    this.httpClient = httpClient;
  }

  /** The shared HTTP client used by the trade and data sub-clients. */
  private readonly httpClient: HttpClient;

  /**
   * Runs the 2FA token flow explicitly. Business requests never start it: an
   * `INVALID_TOKEN` response surfaces as an `ApiError` (401) and the request
   * is not replayed. Call this up front, and again after `INVALID_TOKEN`.
   *
   * When verification is pending, this waits (up to
   * `token.tokenCheckDurationSeconds`) for approval in the Webull App. Pass a
   * `signal` to abort the wait; the abort reason is rethrown.
   *
   * When 2FA is not required for the app_key (per `GET /openapi/config`), an
   * `accessToken` was supplied, or `token.autoToken` is false, this resolves
   * without side effects.
   *
   * @example
   * ```typescript
   * const client = new WebullClient({ appKey, appSecret, region: 'us' });
   * await client.authenticate({ signal: AbortSignal.timeout(120_000) });
   * const accounts = await client.trade.getAccountList();
   * ```
   */
  async authenticate(options: { signal?: AbortSignal } = {}): Promise<void> {
    await this.httpClient.initializeToken('api', options.signal);
  }

  /** Alias of {@link authenticate}, kept for compatibility. */
  async initialize(options: { signal?: AbortSignal } = {}): Promise<void> {
    await this.authenticate(options);
  }
}
