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
 * Modified in this fork: resolves the injectable fetch implementation.
 */

/**
 * Configuration validation and resolution for the Webull OpenAPI TypeScript SDK.
 *
 * This module provides:
 * - {@link validateConfig} — Validates an {@link SdkConfig} object, throwing a
 *   {@link ValidationError} if required fields are missing or invalid.
 * - {@link resolveConfig} — Fills in default values for optional fields, producing
 *   a fully-resolved {@link ResolvedConfig} ready for use by SDK internals.
 *
 * The validation is performed synchronously before any network calls, ensuring
 * that configuration errors are caught early with descriptive messages.
 *
 * @module config
 */

import type { SdkConfig, RetryConfig, Region, ServiceType } from './types/common';
import { VALID_REGIONS } from './types/common';
import { ValidationError } from './core/errors';
import { DEFAULT_LOGGER } from './core/logger';
import type { Logger } from './core/logger';
import { resolveFetch } from './core/transport';
import type { FetchLike } from './core/transport';

// Re-export configuration types for convenience
export type { SdkConfig, RetryConfig, Region, ServiceType } from './types/common';
export { VALID_REGIONS } from './types/common';

// ─── Default Values ──────────────────────────────────────────────────────────

/** Default HTTP request timeout in milliseconds (15 seconds). */
const DEFAULT_TIMEOUT = 15000;

/** Default maximum number of retry attempts. */
const DEFAULT_MAX_ATTEMPTS = 3;

/** Default backoff strategy for retries. */
const DEFAULT_BACKOFF = 'exponential' as const;

/** Default base delay between retries in milliseconds (1 second). */
const DEFAULT_BASE_DELAY = 1000;

/** Default maximum delay cap for exponential backoff in milliseconds (30 seconds). */
const DEFAULT_MAX_DELAY = 30000;

/** Default set of HTTP status codes that trigger a retry. */
const DEFAULT_RETRYABLE_STATUSES: number[] = [429, 500, 502, 503, 504];

// ─── Resolved Configuration ─────────────────────────────────────────────────

/**
 * Fully-resolved SDK configuration with all optional fields populated with defaults.
 *
 * This interface guarantees that every field has a concrete value, eliminating
 * the need for null/undefined checks in SDK internals. It is produced by
 * {@link resolveConfig} after validation passes.
 */
export interface ResolvedConfig {
  /** Application key issued by Webull for API authentication. */
  appKey: string;

  /** Application secret issued by Webull for HMAC signing. */
  appSecret: string;

  /** Deployment region determining which API endpoints to use. */
  region: Region;

  /** Access token for authenticated endpoints (empty string if not provided). */
  accessToken: string;

  /** Custom endpoint overrides per service type (empty object if not provided). */
  endpoints: Partial<Record<ServiceType, string>>;

  /** HTTP request timeout in milliseconds. */
  timeout: number;

  /** Fully-resolved retry policy configuration with all fields populated. */
  retry: Required<RetryConfig>;

  /** Logger for SDK diagnostics (defaults to warnings and errors on the console). */
  logger: Logger;

  /** `fetch` implementation for REST and token requests (defaults to global `fetch`). */
  fetch: FetchLike;
}

// ─── Validation ──────────────────────────────────────────────────────────────

/**
 * Validates an SDK configuration object, ensuring all required fields are present
 * and all values are within acceptable ranges.
 *
 * This function performs synchronous validation before any network calls are made.
 * If validation fails, it throws a {@link ValidationError} with a descriptive message
 * identifying the specific issue.
 *
 * Validation checks performed:
 * 1. `appKey` must be a non-empty string
 * 2. `appSecret` must be a non-empty string
 * 3. `region` must be one of the valid regions (us, hk, jp, sg, th, au, my, uk, br, mx, za, eu)
 *
 * @param config - The SDK configuration object to validate.
 * @throws {ValidationError} If any required field is missing or invalid.
 *
 * @example
 * ```typescript
 * import { validateConfig } from '@webull/openapi-sdk';
 *
 * // Throws ValidationError: "Missing required configuration field: appKey"
 * validateConfig({ appKey: '', appSecret: 'secret', region: 'us' });
 *
 * // Throws ValidationError: "Invalid region \"xx\". Valid regions are: us, hk, jp, sg, th, au, my, uk, br, mx, za, eu"
 * validateConfig({ appKey: 'key', appSecret: 'secret', region: 'xx' as any });
 *
 * // No error — valid configuration
 * validateConfig({ appKey: 'my-key', appSecret: 'my-secret', region: 'us' });
 * ```
 */
export function validateConfig(config: SdkConfig): void {
  const missingFields: string[] = [];

  // Check required string fields are present and non-empty
  if (!config.appKey || typeof config.appKey !== 'string' || config.appKey.trim() === '') {
    missingFields.push('appKey');
  }

  if (!config.appSecret || typeof config.appSecret !== 'string' || config.appSecret.trim() === '') {
    missingFields.push('appSecret');
  }

  if (!config.region || typeof config.region !== 'string' || config.region.trim() === '') {
    missingFields.push('region');
  }

  // If any required fields are missing, throw immediately with all missing fields listed
  if (missingFields.length > 0) {
    const fieldList = missingFields.join(', ');
    const plural = missingFields.length > 1 ? 's' : '';
    throw new ValidationError(
      `Missing required configuration field${plural}: ${fieldList}`,
    );
  }

  // Validate region against the set of valid regions
  if (!VALID_REGIONS.includes(config.region as Region)) {
    throw new ValidationError(
      `Invalid region "${config.region}". Valid regions are: ${VALID_REGIONS.join(', ')}`,
    );
  }
}

// ─── Config Resolution ───────────────────────────────────────────────────────

/**
 * Resolves an SDK configuration by validating it and filling in default values
 * for all optional fields.
 *
 * This function first calls {@link validateConfig} to ensure the configuration
 * is valid, then produces a {@link ResolvedConfig} where every field is guaranteed
 * to have a concrete value. SDK internals should always work with the resolved
 * config to avoid repeated null/undefined checks.
 *
 * Default values applied:
 * - `accessToken`: `''` (empty string)
 * - `endpoints`: `{}` (no overrides)
 * - `timeout`: `15000` (15 seconds)
 * - `retry.maxAttempts`: `3`
 * - `retry.backoff`: `'exponential'`
 * - `retry.baseDelay`: `1000` (1 second)
 * - `retry.maxDelay`: `30000` (30 seconds)
 * - `retry.retryableStatuses`: `[429, 500, 502, 503, 504]`
 *
 * @param config - The SDK configuration object to resolve.
 * @returns A fully-resolved configuration with all defaults applied.
 * @throws {ValidationError} If the configuration is invalid (delegated to {@link validateConfig}).
 *
 * @example
 * ```typescript
 * import { resolveConfig } from '@webull/openapi-sdk';
 *
 * const resolved = resolveConfig({
 *   appKey: 'my-key',
 *   appSecret: 'my-secret',
 *   region: 'us',
 * });
 *
 * console.log(resolved.timeout);        // 15000
 * console.log(resolved.retry.maxAttempts); // 3
 * console.log(resolved.retry.backoff);    // 'exponential'
 * ```
 */
export function resolveConfig(config: SdkConfig): ResolvedConfig {
  // Validate first — throws ValidationError if invalid
  validateConfig(config);

  // Merge user-provided retry config with defaults
  const userRetry = config.retry ?? {};
  const resolvedRetry: Required<RetryConfig> = {
    maxAttempts: userRetry.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
    backoff: userRetry.backoff ?? DEFAULT_BACKOFF,
    baseDelay: userRetry.baseDelay ?? DEFAULT_BASE_DELAY,
    maxDelay: userRetry.maxDelay ?? DEFAULT_MAX_DELAY,
    retryableStatuses: userRetry.retryableStatuses ?? [...DEFAULT_RETRYABLE_STATUSES],
  };

  return {
    appKey: config.appKey,
    appSecret: config.appSecret,
    region: config.region,
    accessToken: config.accessToken ?? '',
    endpoints: config.endpoints ?? {},
    timeout: config.timeout ?? DEFAULT_TIMEOUT,
    retry: resolvedRetry,
    logger: config.logger ?? DEFAULT_LOGGER,
    fetch: resolveFetch(config.fetch),
  };
}
