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
 * Modified in this fork: comment updated for the fetch transport.
 */

/**
 * Error class hierarchy for the Webull OpenAPI TypeScript SDK.
 *
 * This module defines a structured error hierarchy that enables consumers to
 * catch and handle specific failure modes using `instanceof` checks. All SDK
 * errors extend the base {@link WebullSdkError} class, which itself extends
 * the native `Error` class.
 *
 * ## Error Hierarchy
 *
 * ```
 * Error
 *  └── WebullSdkError (base SDK error with code + cause)
 *       ├── ValidationError (client-side input validation failures)
 *       ├── NetworkError (connection, timeout, DNS failures)
 *       ├── ApiError (non-2xx HTTP responses from the server)
 *       └── AuthenticationError (signing or credential failures)
 * ```
 *
 * ## Usage Example
 *
 * ```typescript
 * import { WebullSdkError, ApiError, NetworkError } from '@webull/openapi-sdk';
 *
 * try {
 *   await client.trade.placeOrder(accountId, order);
 * } catch (error) {
 *   if (error instanceof ApiError) {
 *     console.error(`API error ${error.statusCode}: ${error.serverMessage}`);
 *   } else if (error instanceof NetworkError) {
 *     console.error('Network failure, retrying...', error.cause);
 *   } else if (error instanceof WebullSdkError) {
 *     console.error(`SDK error [${error.code}]: ${error.message}`);
 *   }
 * }
 * ```
 */

// ─── Error Code Constants ─────────────────────────────────────────────────────

/**
 * Machine-readable error codes used by the SDK error hierarchy.
 *
 * These constants allow consumers to compare error codes programmatically
 * without relying on string literals.
 *
 * @example
 * ```typescript
 * import { WebullSdkError, ErrorCodes } from '@webull/openapi-sdk';
 *
 * if (error instanceof WebullSdkError && error.code === ErrorCodes.NETWORK_ERROR) {
 *   // Handle network failure
 * }
 * ```
 */
export const ErrorCodes = {
  /** Error code for client-side validation failures. */
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  /** Error code for network-level transport failures. */
  NETWORK_ERROR: 'NETWORK_ERROR',
  /** Error code for non-2xx API responses. */
  API_ERROR: 'API_ERROR',
  /** Error code for authentication and signing failures. */
  AUTH_ERROR: 'AUTH_ERROR',
} as const;

/**
 * Union type of all possible SDK error code values.
 */
export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];

// ─── Base SDK Error ──────────────────────────────────────────────────────────

/**
 * Base error class for all Webull SDK errors.
 *
 * Every error thrown by the SDK is an instance of this class, enabling
 * consumers to catch all SDK errors with a single `instanceof` check.
 *
 * @example
 * ```typescript
 * try {
 *   await client.trade.getAccountList();
 * } catch (error) {
 *   if (error instanceof WebullSdkError) {
 *     console.error(`[${error.code}] ${error.message}`);
 *     if (error.cause) {
 *       console.error('Caused by:', error.cause);
 *     }
 *   }
 * }
 * ```
 */
export class WebullSdkError extends Error {
  /**
   * Creates a new WebullSdkError.
   *
   * @param message - Human-readable description of the error.
   * @param code - Machine-readable error code for programmatic handling.
   * @param cause - Optional underlying error that caused this error (for error chaining).
   */
  constructor(
    message: string,
    public readonly code: string,
    public readonly cause?: Error,
  ) {
    super(message);
    this.name = 'WebullSdkError';
    // Ensure proper prototype chain for instanceof checks in TypeScript
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// ─── Validation Error ────────────────────────────────────────────────────────

/**
 * Thrown when client-side validation fails before any network call is made.
 *
 * This error indicates that the provided input does not meet the SDK's
 * requirements. Common causes include missing required configuration fields,
 * invalid region values, or malformed request parameters.
 *
 * Validation errors are always thrown synchronously and never involve network
 * communication, making them safe to catch and handle immediately.
 *
 * @example
 * ```typescript
 * import { ValidationError } from '@webull/openapi-sdk';
 *
 * try {
 *   const client = new WebullClient({ appKey: '', appSecret: 'secret', region: 'us' });
 * } catch (error) {
 *   if (error instanceof ValidationError) {
 *     // error.message identifies the invalid field(s)
 *     console.error('Invalid config:', error.message);
 *   }
 * }
 * ```
 */
export class ValidationError extends WebullSdkError {
  /**
   * Creates a new ValidationError.
   *
   * @param message - Description of what validation failed and why.
   */
  constructor(message: string) {
    super(message, ErrorCodes.VALIDATION_ERROR);
    this.name = 'ValidationError';
  }
}

// ─── Network Error ───────────────────────────────────────────────────────────

/**
 * Thrown when a network-level failure occurs during an HTTP request.
 *
 * This error wraps underlying transport failures such as:
 * - Connection refused (server unreachable)
 * - DNS resolution failures
 * - Request timeouts (exceeded configured timeout)
 * - Socket hang-up or reset
 *
 * Network errors are typically transient and may be retried by the SDK's
 * retry policy. The original transport error is preserved in the `cause` field.
 *
 * @example
 * ```typescript
 * import { NetworkError } from '@webull/openapi-sdk';
 *
 * try {
 *   await client.data.getBars({ symbol: 'AAPL', category: 'US_STOCK', timespan: 'D', count: 10 });
 * } catch (error) {
 *   if (error instanceof NetworkError) {
 *     console.error('Network failure:', error.message);
 *     console.error('Original error:', error.cause?.message);
 *   }
 * }
 * ```
 */
export class NetworkError extends WebullSdkError {
  /**
   * Creates a new NetworkError.
   *
   * @param message - Description of the network failure.
   * @param cause - The underlying transport error (e.g., from fetch or Node.js net module).
   */
  constructor(message: string, cause?: Error) {
    super(message, ErrorCodes.NETWORK_ERROR, cause);
    this.name = 'NetworkError';
  }
}

// ─── API Error ───────────────────────────────────────────────────────────────

/**
 * Thrown when the Webull API returns a non-2xx HTTP response.
 *
 * This error contains structured information about the server's error response,
 * including the HTTP status code, the server-provided error message, and the
 * request ID for support inquiries.
 *
 * Common status codes:
 * - 400: Bad request (invalid parameters)
 * - 401: Unauthorized (invalid or expired token)
 * - 403: Forbidden (insufficient permissions)
 * - 404: Not found (invalid endpoint or resource)
 * - 429: Too many requests (rate limited — retryable)
 * - 500/502/503/504: Server errors (retryable)
 *
 * @example
 * ```typescript
 * import { ApiError } from '@webull/openapi-sdk';
 *
 * try {
 *   await client.trade.placeOrder(accountId, order);
 * } catch (error) {
 *   if (error instanceof ApiError) {
 *     console.error(`HTTP ${error.statusCode}: ${error.serverMessage}`);
 *     console.error(`Request ID: ${error.requestId}`);
 *
 *     if (error.statusCode === 429) {
 *       // Rate limited — wait and retry
 *     }
 *   }
 * }
 * ```
 */
export class ApiError extends WebullSdkError {
  /**
   * Creates a new ApiError.
   *
   * @param message - Human-readable error description.
   * @param statusCode - The HTTP status code from the server response.
   * @param requestId - The x-request-id header value from the response (useful for support).
   * @param serverMessage - The error message extracted from the server response body.
   */
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly requestId?: string,
    public readonly serverMessage?: string,
  ) {
    super(message, ErrorCodes.API_ERROR);
    this.name = 'ApiError';
  }
}

// ─── Authentication Error ────────────────────────────────────────────────────

/**
 * Thrown when request signing or authentication fails.
 *
 * This error indicates a problem with the SDK's ability to authenticate
 * requests. Common causes include:
 * - Invalid or malformed app_secret (cannot compute HMAC)
 * - Crypto operation failures during signing
 * - Missing or expired access token for authenticated endpoints
 *
 * Authentication errors are not retryable — they indicate a configuration
 * or credential problem that must be resolved by the developer.
 *
 * @example
 * ```typescript
 * import { AuthenticationError } from '@webull/openapi-sdk';
 *
 * try {
 *   await client.trade.getAccountList();
 * } catch (error) {
 *   if (error instanceof AuthenticationError) {
 *     console.error('Auth failed:', error.message);
 *     console.error('Cause:', error.cause?.message);
 *     // Check app_key/app_secret configuration
 *   }
 * }
 * ```
 */
export class AuthenticationError extends WebullSdkError {
  /**
   * Creates a new AuthenticationError.
   *
   * @param message - Description of the authentication failure.
   * @param cause - The underlying crypto or auth error.
   */
  constructor(message: string, cause?: Error) {
    super(message, ErrorCodes.AUTH_ERROR, cause);
    this.name = 'AuthenticationError';
  }
}

// ─── Server Error Response Interface ─────────────────────────────────────────

/**
 * Shape of error response bodies returned by the Webull API.
 *
 * The server may use either `message` or `msg` for the error description,
 * and optionally includes an `error_code` for machine-readable classification.
 */
export interface ServerErrorResponse {
  /** Machine-readable error code from the server. */
  error_code?: string;
  /** Human-readable error message (primary field). */
  message?: string;
  /** Human-readable error message (alternative field used by some endpoints). */
  msg?: string;
}

// ─── Error Parsing Helper ────────────────────────────────────────────────────

/**
 * Parses a server error response body into a structured {@link ApiError}.
 *
 * This helper handles the various response body formats returned by the Webull
 * API, extracting the most informative error message available. It gracefully
 * handles cases where the body is not valid JSON or does not match the expected
 * shape.
 *
 * @param status - The HTTP status code from the response.
 * @param body - The raw response body (may be a parsed object, string, or undefined).
 * @param requestId - The x-request-id header value, if present.
 * @returns A structured ApiError with all available context.
 *
 * @example
 * ```typescript
 * import { parseApiError } from '@webull/openapi-sdk';
 *
 * // Parsing a JSON error response
 * const error = parseApiError(400, { message: 'Invalid order type', error_code: 'INVALID_PARAM' }, 'req-123');
 * // error.statusCode === 400
 * // error.serverMessage === 'Invalid order type'
 * // error.requestId === 'req-123'
 *
 * // Parsing when body is a plain string
 * const error2 = parseApiError(500, 'Internal Server Error');
 * // error2.serverMessage === 'Internal Server Error'
 *
 * // Parsing when body is null/undefined
 * const error3 = parseApiError(502, null);
 * // error3.serverMessage === 'HTTP 502'
 * ```
 */
export function parseApiError(status: number, body: unknown, requestId?: string): ApiError {
  let serverMessage: string;

  if (body !== null && body !== undefined && typeof body === 'object') {
    const parsed = body as ServerErrorResponse;
    serverMessage = parsed.message ?? parsed.msg ?? `HTTP ${status}`;
  } else if (typeof body === 'string' && body.length > 0) {
    serverMessage = body;
  } else {
    serverMessage = `HTTP ${status}`;
  }

  const message = `Webull API error (${status}): ${serverMessage}`;
  return new ApiError(message, status, requestId, serverMessage);
}
