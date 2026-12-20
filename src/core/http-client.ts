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
 * Modified in this fork: native fetch transport, AbortSignal support, no
 * implicit token flow or request replay on INVALID_TOKEN.
 */

/**
 * HTTP client implementation for the Webull OpenAPI TypeScript SDK.
 *
 * This module provides the core HTTP transport layer that handles:
 * - Automatic HMAC request signing via the {@link ISigner} interface
 * - Endpoint resolution via the {@link IEndpointResolver} interface
 * - Retry logic with configurable backoff via the {@link IRetryPolicy} interface
 * - JSON serialization/deserialization of request and response bodies
 * - Structured error wrapping (ApiError, NetworkError, AuthenticationError)
 * - Access token attachment for authenticated endpoints
 *
 * ## Request Lifecycle
 *
 * 1. Resolve the target hostname using EndpointResolver (or custom override)
 * 2. Serialize the request body to JSON (if present)
 * 3. Sign the request using the Signer (produces signature headers)
 * 4. Build the full URL: `https://{host}{path}`
 * 5. Attach signature headers, x-version header, and access token (if configured)
 * 6. Execute the request via the configured `fetch`
 * 7. On success: deserialize and return the typed response
 * 8. On failure: wrap the error into ApiError or NetworkError
 * 9. Check RetryPolicy — if retryable, wait with backoff and retry
 * 10. If retries exhausted, throw the last error to the caller
 *
 * An `INVALID_TOKEN` response is returned to the caller as an ApiError; the
 * request is never replayed and no 2FA flow starts implicitly. Call
 * {@link HttpClient.initializeToken} (or `WebullClient.authenticate`) instead.
 *
 * A caller `signal` aborts the in-flight request and any retry wait; the
 * abort reason is rethrown unchanged and never retried.
 *
 * ## Retry Logic
 *
 * The retry loop uses a 1-based attempt counter. After the initial request fails:
 * - The error is wrapped into a structured SDK error (ApiError or NetworkError)
 * - Non-GET requests (POST) are never retried and fail immediately, because a
 *   retried write could be applied twice (e.g. a duplicate order)
 * - For GET requests, the RetryPolicy is consulted: `shouldRetry(attemptNumber, error)`
 * - If retryable, the client waits `getDelay(attemptNumber - 1)` milliseconds
 * - The request is re-signed and re-executed (fresh nonce/timestamp each attempt)
 * - If retries are exhausted, the last error is thrown
 *
 * ## Error Wrapping
 *
 * - **Non-2xx responses** → {@link ApiError} with status code, server message, request ID
 * - **Timeouts / connection errors** → {@link NetworkError} with original cause preserved
 * - **Signing failures** → {@link AuthenticationError} (propagated from Signer)
 *
 * @module core/http-client
 */

import type {
  IHttpClient,
  HttpRequestOptions,
  ISigner,
  IEndpointResolver,
  IRetryPolicy,
  ServiceType,
  ApiVersion,
} from '../types/common';
import type { ResolvedConfig } from '../config';
import { ApiError, NetworkError, parseApiError } from './errors';
import { keysToSnakeCase, keysToCamelCase } from './naming';
import { resolveSignAlgorithm } from './sign-algorithm-resolver';
import { TokenManager } from './token-manager';
import type { TokenManagerConfig } from './token-manager';
import { DEFAULT_LOGGER } from './logger';
import type { Logger } from './logger';
import { abortableSleep, buildUrl, sendRequest } from './transport';

// ─── Constants ───────────────────────────────────────────────────────────────

/**
 * Default API version applied when a request does not specify one.
 * Every Webull endpoint targeted by this SDK is served under v3.
 */
const DEFAULT_VERSION: ApiVersion = 'v3';

/**
 * Header name for the API version.
 */
const VERSION_HEADER = 'x-version';

/**
 * Header name for the access token.
 */
const ACCESS_TOKEN_HEADER = 'x-access-token';

/**
 * Header name identifying the SDK client source.
 * This helps the Webull backend identify which SDK is making requests.
 */
const CLIENT_SOURCE_HEADER = 'x-webull-client-source';

/**
 * Default client source value identifying this as the TypeScript SDK.
 * Can be overridden via the WEBULL_CLIENT_SOURCE environment variable.
 */
const DEFAULT_CLIENT_SOURCE = 'sdk';

/**
 * Environment variable name for overriding the client source value.
 */
const CLIENT_SOURCE_ENV = 'WEBULL_CLIENT_SOURCE';

/**
 * HTTP methods that may be retried automatically.
 *
 * Only GET is retried. POST requests are never retried, because most POST
 * endpoints in this SDK change state (place / replace / cancel orders, create
 * tokens, edit watchlists, create posts, ...). When a POST times out or fails
 * with a gateway error, the server may already have processed it, so sending
 * it again could create a duplicate order. The caller must check the outcome
 * (for example by querying the order with its `clientOrderId`) instead.
 *
 * A few read-only endpoints are also POST (e.g. batch bars); they are not
 * retried either, which is the safe default.
 */
const RETRYABLE_METHODS: ReadonlySet<string> = new Set(['GET']);

/** Server `error_code` for a missing or unverified access token. */
const INVALID_TOKEN_CODE = 'INVALID_TOKEN';

// ─── Sleep Utility ───────────────────────────────────────────────────────────

/**
 * Returns a promise that resolves after the specified number of milliseconds.
 *
 * Used by the retry loop to implement backoff delays between retry attempts.
 * Extracted as a standalone function to enable easy mocking in tests.
 *
 * @param ms - The number of milliseconds to wait.
 * @returns A promise that resolves after the delay.
 *
 * @example
 * ```typescript
 * await sleep(1000); // Wait 1 second
 * ```
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ─── HttpClient Class ────────────────────────────────────────────────────────

/**
 * Fetch-based HTTP client with automatic request signing, endpoint resolution,
 * and retry handling.
 *
 * This class implements the {@link IHttpClient} interface and serves as the
 * primary transport layer for all REST API calls in the SDK. It coordinates
 * the Signer, EndpointResolver, and RetryPolicy to provide a robust and
 * authenticated HTTP transport.
 *
 * ## Construction
 *
 * The HttpClient requires a fully-resolved configuration (produced by
 * `resolveConfig()`) along with instances of the Signer, EndpointResolver,
 * and RetryPolicy. These dependencies are injected via the constructor to
 * enable testing with mocks.
 *
 * ## Thread Safety
 *
 * The HttpClient is stateless with respect to individual requests — each call
 * to `request()` generates fresh signing credentials (nonce, timestamp).
 *
 * @example
 * ```typescript
 * import { HttpClient } from './core/http-client';
 * import { DefaultSigner } from './core/signer';
 * import { DefaultEndpointResolver } from './core/endpoint-resolver';
 * import { DefaultRetryPolicy } from './core/retry';
 * import { resolveConfig } from './config';
 *
 * const config = resolveConfig({ appKey: 'key', appSecret: 'secret', region: 'us' });
 * const signer = new DefaultSigner(config.appKey, config.appSecret);
 * const resolver = new DefaultEndpointResolver(config.endpoints);
 * const retryPolicy = new DefaultRetryPolicy(config.retry);
 *
 * const httpClient = new HttpClient(config, signer, resolver, retryPolicy);
 *
 * // Make a signed GET request
 * const accounts = await httpClient.request<AccountListResponse>({
 *   method: 'GET',
 *   path: '/trade/account/list',
 * });
 *
 * // Make a signed POST request with body
 * const order = await httpClient.request<OrderResponse>({
 *   method: 'POST',
 *   path: '/trade/order/place',
 *   query: { account_id: '12345' },
 *   body: { symbol: 'AAPL', side: 'BUY', quantity: 10 },
 * });
 * ```
 */
export class HttpClient implements IHttpClient {
  /** The request signer for HMAC authentication. */
  private readonly signer: ISigner;

  /** The endpoint resolver for hostname lookup. */
  private readonly endpointResolver: IEndpointResolver;

  /** The retry policy for transient failure handling. */
  private readonly retryPolicy: IRetryPolicy;

  /** The fully-resolved SDK configuration. */
  private readonly config: ResolvedConfig;

  /** The automatic token manager for 2FA. */
  private readonly tokenManager: TokenManager;

  /** Logger for SDK diagnostics. */
  private readonly logger: Logger;

  /**
   * Creates a new HttpClient instance.
   *
   * @param config - The fully-resolved SDK configuration (from `resolveConfig()`).
   * @param signer - The request signer for computing HMAC signatures.
   * @param endpointResolver - The endpoint resolver for hostname lookup.
   * @param retryPolicy - The retry policy for handling transient failures.
   * @param tokenConfig - Optional token manager configuration for 2FA.
   */
  constructor(
    config: ResolvedConfig,
    signer: ISigner,
    endpointResolver: IEndpointResolver,
    retryPolicy: IRetryPolicy,
    tokenConfig?: TokenManagerConfig,
  ) {
    this.config = config;
    this.logger = config.logger ?? DEFAULT_LOGGER;
    this.signer = signer;
    this.endpointResolver = endpointResolver;
    this.retryPolicy = retryPolicy;
    this.tokenManager = new TokenManager(config, signer, tokenConfig);
  }

  /**
   * Sends an HTTP request with automatic signing, serialization, and retry handling.
   *
   * This method implements the full request lifecycle:
   * 1. Resolves the target hostname (custom override or EndpointResolver)
   * 2. Serializes the body to JSON
   * 3. Signs the request (fresh nonce/timestamp per attempt)
   * 4. Executes the request via the configured fetch
   * 5. On success: returns the deserialized response body
   * 6. On failure: wraps the error and consults the RetryPolicy
   * 7. If retryable: waits with backoff and retries from step 3
   * 8. If not retryable or retries exhausted: throws the error
   *
   * Each retry attempt re-signs the request with a fresh nonce and timestamp,
   * ensuring that retried requests are not rejected as replays.
   *
   * @typeParam T - The expected response type (deserialized from JSON).
   * @param options - Request configuration including method, path, query, body, and headers.
   * @returns A promise resolving to the deserialized response body of type T.
   * @throws {ApiError} When the server returns a non-2xx HTTP response.
   * @throws {NetworkError} When a connection, timeout, or DNS failure occurs.
   * @throws {AuthenticationError} When request signing fails (invalid credentials).
   *
   * @example
   * ```typescript
   * // GET request with query parameters
   * const data = await httpClient.request<BarData>({
   *   method: 'GET',
   *   path: '/data/bars',
   *   query: { symbol: 'AAPL', timespan: 'D', count: 10 },
   *   serviceType: 'api',
   * });
   *
   * // POST request with JSON body
   * const result = await httpClient.request<OrderResponse>({
   *   method: 'POST',
   *   path: '/trade/order/place',
   *   query: { account_id: '12345' },
   *   body: { symbol: 'AAPL', side: 'BUY', order_type: 'MARKET', quantity: 1 },
   * });
   * ```
   */
  async request<T>(options: HttpRequestOptions): Promise<T> {
    // ─── Step 1: Resolve Endpoint ────────────────────────────────────────
    //
    // Determine the target hostname. Custom endpoint overrides (from config)
    // take precedence over the EndpointResolver's region-based mapping.
    const serviceType: ServiceType = options.serviceType ?? 'api';
    const host = this.config.endpoints[serviceType]
      ?? this.endpointResolver.resolve(this.config.region, serviceType);

    // ─── Step 2: Build URL and Serialize Body ────────────────────────────
    //
    // Convert request body keys from camelCase to snake_case before serialization.
    // This matches the Java SDK's Gson FieldNamingPolicy.LOWER_CASE_WITH_UNDERSCORES
    // behavior, allowing SDK users to work with idiomatic camelCase types while the
    // wire format uses snake_case as expected by the Webull API.
    const url = `https://${host}${options.path}`;
    const snakeCaseBody = options.body !== undefined ? keysToSnakeCase(options.body) : undefined;
    const serializedBody = snakeCaseBody !== undefined ? JSON.stringify(snakeCaseBody) : undefined;

    // ─── Step 3: Filter Query Parameters ─────────────────────────────────
    //
    // Remove undefined values from query params and convert numbers to strings
    // for consistent signing and URL construction.
    const cleanQuery = this.buildQueryParams(options.query);

    // ─── Step 4: Retry Loop ──────────────────────────────────────────────
    //
    // The retry loop starts at attempt 0 (initial request). On failure,
    // the RetryPolicy is consulted with attempt+1 (1-based) to determine
    // if another attempt should be made.
    let lastError: unknown;
    let attempt = 0;
    const { signal } = options;
    await this.tokenManager.ensureLoaded();

    // Upper bound on iterations: the initial attempt plus the maximum number
    // of retries. The retry policy is the authoritative stop signal (it throws
    // when a failure is non-retryable or retries are exhausted); this bound is
    // a defensive ceiling that also keeps the loop condition non-constant.
    const maxIterations = this.config.retry.maxAttempts + 1;
    while (attempt <= maxIterations) {
      // Wait before retry (skip for the initial attempt)
      if (attempt > 0) {
        const delay = this.retryPolicy.getDelay(attempt - 1);
        await abortableSleep(delay, signal);
      }

      try {
        // ─── Sign the Request ────────────────────────────────────────────
        //
        // Each attempt gets a fresh signature with a new nonce and timestamp.
        // This prevents replay rejection on retried requests.
        // All v3 endpoints sign with HMAC-SHA256 regardless of host.
        const signResult = this.signer.sign({
          method: options.method,
          uri: options.path,
          host,
          queryParams: cleanQuery,
          body: serializedBody,
          algorithm: resolveSignAlgorithm(host),
        });

        // ─── Build Headers ───────────────────────────────────────────────
        //
        // Merge signature headers with the version header, access token
        // (if configured or acquired via 2FA), and any additional headers.
        const version: ApiVersion = options.version ?? DEFAULT_VERSION;
        const headers: Record<string, string> = {
          ...signResult.headers,
          [VERSION_HEADER]: version,
          [CLIENT_SOURCE_HEADER]: this.getClientSource(),
        };

        // Attach access token (from config, or from token manager)
        const accessToken = this.tokenManager.getToken();
        if (accessToken) {
          headers[ACCESS_TOKEN_HEADER] = accessToken;
        }

        // Merge caller-provided headers (they can override defaults)
        if (options.headers) {
          Object.assign(headers, options.headers);
        }

        // Set Content-Type for requests with a body
        if (serializedBody !== undefined) {
          headers['Content-Type'] = 'application/json';
        }

        // ─── Execute Request ─────────────────────────────────────────────
        const response = await sendRequest(this.config.fetch, {
          method: options.method,
          url: buildUrl(url, cleanQuery),
          headers,
          body: serializedBody,
          timeoutMs: this.config.timeout,
          signal,
        });

        if (response.status < 200 || response.status >= 300) {
          if (this.isInvalidTokenBody(response.data)) {
            this.logger.warn(`Received ${INVALID_TOKEN_CODE} from ${options.path}. Call WebullClient.authenticate() to complete token verification; the request was not retried.`);
          }
          throw parseApiError(response.status, response.data, response.headers.get('x-request-id') ?? undefined);
        }

        // ─── Success: Convert Response Keys and Return ───────────────────
        //
        // Convert response body keys from snake_case to camelCase so SDK users
        // always work with idiomatic TypeScript naming conventions. This mirrors
        // the Java SDK's Gson deserialization with LOWER_CASE_WITH_UNDERSCORES.
        return keysToCamelCase(response.data) as T;
      } catch (error) {
        // Caller cancellation: rethrow the reason unchanged, never retry.
        if (signal?.aborted) throw signal.reason;

        // ─── Wrap Error ──────────────────────────────────────────────────
        lastError = this.wrapError(error);

        // Debug-level detail for troubleshooting. The raw response body is not
        // logged (it may contain account or personal data); the parsed server
        // message and request id are enough to diagnose the failure.
        if (lastError instanceof ApiError) {
          this.logger.debug(`Request failed: ${options.method} ${options.path} -> ${lastError.statusCode} request-id:${lastError.requestId ?? 'N/A'} message:${lastError.serverMessage ?? ''}`);
        } else if (lastError instanceof Error) {
          this.logger.debug(`Request failed: ${options.method} ${options.path} -> ${lastError.message}`);
        }

        // ─── Check Retry Policy ──────────────────────────────────────────
        //
        // Non-GET requests (POST) are never retried: they may have been
        // processed by the server already, and re-sending could duplicate an
        // order or other side effect. Fail immediately so the caller decides.
        //
        // Otherwise consult the retry policy with the 1-based attempt number.
        // If the policy says not to retry, throw immediately.
        attempt++;
        if (
          !RETRYABLE_METHODS.has(options.method) ||
          !this.retryPolicy.shouldRetry(attempt, lastError)
        ) {
          throw lastError;
        }
      }
    }

    // Defensive: reached only if the iteration ceiling is hit before the retry
    // policy stops the loop. Surface the last observed error rather than
    // returning undefined.
    throw lastError ?? new NetworkError('Request failed after exhausting all retry attempts.');
  }

  /**
   * Eagerly initializes the 2FA token for the trade (`api`) service, mirroring
   * the Python/Java SDK's construction-time `ClientInitializer.init_token`.
   *
   * Resolves the `api` host and delegates to the token manager. When 2FA is
   * required and cannot be completed (e.g. a 417 2FA failure), the error
   * propagates to the caller. When auto-token is disabled or not required for
   * the app_key, this resolves without side effects.
   *
   * @param serviceType - The service whose host to initialize against. Defaults to 'api'.
   * @param signal - Aborts the flow, including the 2FA verification wait.
   */
  async initializeToken(serviceType: ServiceType = 'api', signal?: AbortSignal): Promise<void> {
    const host = this.config.endpoints[serviceType]
      ?? this.endpointResolver.resolve(this.config.region, serviceType);
    await this.tokenManager.initialize(host, signal);
  }

  /**
   * Returns the client source identifier for the x-webull-client-source header.
   *
   * Resolution priority:
   * 1. WEBULL_CLIENT_SOURCE environment variable (if set and non-empty)
   * 2. Default value "sdk"
   *
   * This matches the Python SDK's `_get_client_source()` behavior.
   */
  private getClientSource(): string {
    const envValue = process.env[CLIENT_SOURCE_ENV];
    if (envValue && envValue.trim()) {
      return envValue.trim();
    }
    return DEFAULT_CLIENT_SOURCE;
  }

  /**
   * Wraps a raw error into a structured SDK error.
   *
   * - {@link ApiError} (non-2xx) and {@link NetworkError} (timeout, connection
   *   failure) from the transport pass through unchanged.
   * - Any other error is wrapped into a {@link NetworkError} as a fallback.
   *
   * @param error - The raw error caught during the attempt.
   * @returns A structured SDK error (ApiError or NetworkError).
   */
  private wrapError(error: unknown): ApiError | NetworkError {
    if (error instanceof ApiError || error instanceof NetworkError) return error;
    const wrappedError = error instanceof Error ? error : new Error(String(error));
    return new NetworkError(
      `Unexpected error: ${wrappedError.message}`,
      wrappedError,
    );
  }

  /**
   * Builds a clean query parameter map by removing undefined values and
   * converting all values to strings.
   *
   * The Webull API expects all query parameters as strings. This method
   * ensures consistent handling regardless of whether the caller passes
   * string or number values.
   *
   * @param query - The raw query parameters from the request options.
   * @returns A clean string-to-string map, or undefined if no params exist.
   */
  private buildQueryParams(
    query?: Record<string, string | number | undefined>,
  ): Record<string, string> | undefined {
    if (!query) return undefined;

    const cleaned: Record<string, string> = {};
    let hasParams = false;

    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) {
        cleaned[key] = String(value);
        hasParams = true;
      }
    }

    return hasParams ? cleaned : undefined;
  }

  /**
   * Checks whether an error response body carries `error_code: INVALID_TOKEN`.
   *
   * @param data - The decoded response body.
   */
  private isInvalidTokenBody(data: unknown): boolean {
    return data !== null && typeof data === 'object'
      && (data as Record<string, unknown>)['error_code'] === INVALID_TOKEN_CODE;
  }
}
