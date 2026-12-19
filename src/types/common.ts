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
 * Modified in this fork: injectable fetch and per-request AbortSignal.
 */

/**
 * Common shared type definitions for the Webull OpenAPI TypeScript SDK.
 *
 * This module defines foundational types used across the entire SDK including
 * region identifiers, service types, signing algorithms, and shared configuration
 * interfaces.
 */

import type { Logger } from '../core/logger';
import type { FetchLike } from '../core/transport';

// ─── Region ──────────────────────────────────────────────────────────────────

/**
 * Supported Webull deployment regions.
 *
 * Each region maps to a distinct set of API hostnames for trade, data, and event services.
 *
 * - `'us'` — United States
 * - `'hk'` — Hong Kong
 * - `'jp'` — Japan
 * - `'sg'` — Singapore
 * - `'th'` — Thailand
 * - `'au'` — Australia
 * - `'my'` — Malaysia
 * - `'uk'` — United Kingdom
 * - `'br'` — Brazil
 * - `'mx'` — Mexico
 * - `'za'` — South Africa
 * - `'eu'` — European Union
 */
export type Region =
  | 'us'
  | 'hk'
  | 'jp'
  | 'sg'
  | 'th'
  | 'au'
  | 'my'
  | 'uk'
  | 'br'
  | 'mx'
  | 'za'
  | 'eu';

/**
 * Array of all valid region values, useful for validation.
 */
export const VALID_REGIONS: readonly Region[] = [
  'us',
  'hk',
  'jp',
  'sg',
  'th',
  'au',
  'my',
  'uk',
  'br',
  'mx',
  'za',
  'eu',
] as const;

// ─── Service Type ────────────────────────────────────────────────────────────

/**
 * Types of backend services the SDK communicates with.
 *
 * - `'api'` — Trade, account and market data REST API
 * - `'quotes-api'` — Market data MQTT streaming
 * - `'events-api'` — gRPC trade event streaming
 */
export type ServiceType = 'api' | 'quotes-api' | 'events-api';

/**
 * Array of all valid service type values, useful for validation.
 */
export const VALID_SERVICE_TYPES: readonly ServiceType[] = ['api', 'quotes-api', 'events-api'] as const;

// ─── Sign Algorithm ──────────────────────────────────────────────────────────

/**
 * HMAC signature algorithm used by the Webull API.
 *
 * - `'HMAC-SHA256'` — HMAC with SHA-256 hash (body hashed with SHA-256). Used by all v3 endpoints.
 */
export type SignAlgorithm = 'HMAC-SHA256';

// ─── API Version ─────────────────────────────────────────────────────────────

/**
 * API version sent in the `x-version` header. The SDK targets `v3` for every endpoint.
 */
export type ApiVersion = 'v3';

/**
 * Default API version applied when a request does not specify one.
 */
export const DEFAULT_API_VERSION: ApiVersion = 'v3';

// ─── SDK Configuration ───────────────────────────────────────────────────────

/**
 * Configuration for the Webull SDK client.
 *
 * Required fields: `appKey`, `appSecret`, and `region`.
 * All other fields have sensible defaults.
 */
export interface SdkConfig {
  /** Application key issued by Webull for API authentication. */
  appKey: string;

  /** Application secret issued by Webull for HMAC signing. */
  appSecret: string;

  /** Deployment region determining which API endpoints to use. */
  region: Region;

  /** Optional access token for authenticated endpoints (obtained after OAuth flow). */
  accessToken?: string;

  /**
   * Custom endpoint overrides per service type.
   * When provided, the SDK uses these hostnames instead of the default endpoint resolver mapping.
   */
  endpoints?: Partial<Record<ServiceType, string>>;

  /** HTTP request timeout in milliseconds. Defaults to 15000 (15 seconds). */
  timeout?: number;

  /**
   * Retry policy configuration for transient failure handling.
   * Set `maxAttempts: 0` to disable retries.
   */
  retry?: RetryConfig;

  /**
   * `fetch` implementation used for REST and token requests.
   * Defaults to the runtime's global `fetch`.
   */
  fetch?: FetchLike;
  /**
   * Logger for SDK diagnostics. Defaults to a console logger that only writes
   * warnings and errors. Use `createConsoleLogger('debug')` to see every step,
   * or pass your own logger (pino, winston, ...).
   */
  logger?: Logger;
}

// ─── Retry Configuration ─────────────────────────────────────────────────────

/**
 * Configuration for the retry policy applied to HTTP requests.
 *
 * Controls how the SDK handles transient failures such as rate limiting (429)
 * and server errors (5xx).
 *
 * **Only GET requests are retried.** POST requests (placing, replacing and
 * cancelling orders, and every other write) are never retried automatically,
 * because the server may already have processed the first attempt and a retry
 * could create a duplicate. If a POST fails with a timeout or a gateway error,
 * check the result (for example, query the order by its `clientOrderId`)
 * before submitting again.
 */
export interface RetryConfig {
  /** Maximum number of retry attempts before giving up. Defaults to 3. */
  maxAttempts?: number;

  /**
   * Backoff strategy between retries.
   * - `'fixed'` — Wait a constant `baseDelay` between each retry.
   * - `'exponential'` — Double the delay after each attempt (with jitter).
   * Defaults to `'exponential'`.
   */
  backoff?: 'fixed' | 'exponential';

  /** Base delay in milliseconds between retries. Defaults to 1000 (1 second). */
  baseDelay?: number;

  /** Maximum delay in milliseconds (caps exponential growth). Defaults to 30000 (30 seconds). */
  maxDelay?: number;

  /**
   * HTTP status codes that trigger a retry.
   * Defaults to [429, 500, 502, 503, 504].
   */
  retryableStatuses?: number[];
}

// ─── Pagination ──────────────────────────────────────────────────────────────

/**
 * Common cursor pagination parameter used across v3 list endpoints.
 *
 * v3 endpoints use an opaque cursor returned by the previous page. The first
 * page omits the cursor; a response without a cursor marks the last page.
 */
export interface PaginationParams {
  /** Cursor from the previous page response. Omit for the first page. */
  paginationKey?: string;
}

/**
 * Standard v3 paginated response envelope.
 *
 * v3 list endpoints return the page items alongside an opaque `paginationKey`
 * that is absent on the last page.
 *
 * @typeParam T - The item type contained in the page.
 */
export interface PaginatedResult<T> {
  /** The items on the current page. */
  items: T[];

  /** Cursor for the next page. Absent when the current page is the last one. */
  paginationKey?: string;
}

// ─── API Response Envelope ───────────────────────────────────────────────────

/**
 * Standard API response wrapper returned by Webull endpoints.
 *
 * Most Webull API responses follow this envelope pattern with a data payload
 * and optional pagination cursor.
 */
export interface ApiResponse<T> {
  /** The response payload. */
  data: T;

  /** Indicates whether there are more pages available. */
  hasNext?: boolean;

  /** Cursor for fetching the next page. */
  nextPageToken?: string;
}

// ─── Signature Interfaces ────────────────────────────────────────────────────

/**
 * Parameters required to compute an HMAC signature for an API request.
 */
export interface SignatureParams {
  /** HTTP method (GET or POST). */
  method: string;

  /** Request URI path (e.g., "/trade/order/place"). */
  uri: string;

  /** Target hostname for the Host header. */
  host: string;

  /** Query parameters to include in the signature computation. */
  queryParams?: Record<string, string>;

  /** Serialized request body (JSON string) to hash and include in signature. */
  body?: string;

  /** Signing algorithm to use. Defaults to HMAC-SHA256. */
  algorithm?: SignAlgorithm;
}

/**
 * Result of a signing operation, containing the computed signature
 * and all headers that must be attached to the outgoing request.
 */
export interface SignResult {
  /** The Base64-encoded HMAC signature value. */
  signature: string;

  /** All signature-related headers to attach to the HTTP request. */
  headers: Record<string, string>;
}

// ─── Core Interfaces ─────────────────────────────────────────────────────────

/**
 * Interface for the endpoint resolver that maps region + service type to a hostname.
 */
export interface IEndpointResolver {
  /**
   * Resolves the hostname for a given region and service type.
   *
   * @param region - The deployment region.
   * @param serviceType - The type of service (api, quotes-api, events-api).
   * @returns The resolved hostname string (e.g., "api.webull.com").
   * @throws ValidationError if the service type is unrecognized.
   */
  resolve(region: Region, serviceType: ServiceType): string;
}

/**
 * Interface for the request signer that computes HMAC signatures.
 */
export interface ISigner {
  /**
   * Signs a request and returns the signature with all required headers.
   *
   * @param params - The parameters needed to compute the signature.
   * @returns The signature result containing the signature value and headers.
   */
  sign(params: SignatureParams): SignResult;
}

/**
 * Interface for the retry policy that determines retry behavior.
 */
export interface IRetryPolicy {
  /**
   * Determines whether a failed request should be retried.
   *
   * @param attempt - The current attempt number (1-based).
   * @param error - The error that caused the failure.
   * @returns `true` if the request should be retried, `false` otherwise.
   */
  shouldRetry(attempt: number, error: unknown): boolean;

  /**
   * Computes the delay in milliseconds before the next retry attempt.
   *
   * @param attempt - The current attempt number (0-based).
   * @returns The delay in milliseconds.
   */
  getDelay(attempt: number): number;
}

/**
 * Options for making an HTTP request through the SDK's HTTP client.
 */
export interface HttpRequestOptions {
  /** HTTP method to use. */
  method: 'GET' | 'POST';

  /** Request path (e.g., "/trade/order/place"). */
  path: string;

  /** Query parameters to append to the URL. Undefined values are omitted. */
  query?: Record<string, string | number | undefined>;

  /** Request body to serialize as JSON. */
  body?: unknown;

  /** Additional headers to include in the request. */
  headers?: Record<string, string>;

  /** Override the service type for endpoint resolution. Defaults to 'api'. */
  serviceType?: ServiceType;

  /** API version sent in the `x-version` header. Defaults to 'v3'. */
  version?: ApiVersion;

  /** Aborts the request, including retry waits. The abort reason is rethrown. */
  signal?: AbortSignal;
}

/**
 * Interface for the HTTP client that handles request signing, serialization, and retries.
 */
export interface IHttpClient {
  /**
   * Sends an HTTP request with automatic signing, serialization, and retry handling.
   *
   * @typeParam T - The expected response type.
   * @param options - Request configuration options.
   * @returns A promise resolving to the deserialized response body.
   * @throws ApiError for non-2xx responses.
   * @throws NetworkError for connection/timeout failures.
   * @throws AuthenticationError for signing failures.
   */
  request<T>(options: HttpRequestOptions): Promise<T>;
}
