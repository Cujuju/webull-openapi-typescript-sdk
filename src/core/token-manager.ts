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
 * Modified in this fork: native fetch transport, injectable token storage,
 * AbortSignal support. The flow runs only when called explicitly.
 */

/**
 * Automatic Token (2FA) management for the Webull OpenAPI TypeScript SDK.
 *
 * Mirrors the Python/Java SDK's token management behavior:
 * 1. On startup, load the persisted token from the {@link TokenStore}
 * 2. When the caller explicitly authenticates, check `GET /openapi/config` to
 *    confirm this app_key actually requires 2FA (`token_check_enabled`)
 * 3. If enabled, create a token via the API (always passing the locally
 *    cached token, if any, so the server can continue an existing 2FA session)
 * 4. If create_token does not return NORMAL, poll check_token until the status
 *    becomes NORMAL (user verifies in App)
 * 5. Persist the token to the store for reuse across restarts. A token that is
 *    still PENDING when polling times out is persisted too, so the next run
 *    continues the same 2FA session instead of starting a new one.
 *
 * Only a NORMAL token is ever attached to business requests. Business
 * requests never start this flow: an `INVALID_TOKEN` response surfaces to the
 * caller, who re-runs {@link TokenManager.initialize} explicitly.
 *
 * @module core/token-manager
 */

import type { ISigner, SignAlgorithm } from '../types/common';
import type { ResolvedConfig } from '../config';
import { AuthenticationError, parseApiError } from './errors';
import { resolveSignAlgorithm } from './sign-algorithm-resolver';
import { DEFAULT_LOGGER, maskKey, maskToken } from './logger';
import type { Logger } from './logger';
import { abortableSleep, sendRequest, throwIfAborted } from './transport';
import * as fs from 'node:fs';
import * as path from 'node:path';

// ─── Constants ───────────────────────────────────────────────────────────────

const TOKEN_CREATE_PATH = '/auth/tokens/create';
const TOKEN_CHECK_PATH = '/auth/tokens/check';
const CONFIG_PATH = '/openapi/config';
const DEFAULT_TOKEN_CHECK_DURATION = 300;
const DEFAULT_TOKEN_CHECK_INTERVAL = 5;
const TOKEN_STATUS_NORMAL = 'NORMAL';
const TOKEN_STATUS_INVALID = 'INVALID';
const TOKEN_STATUS_EXPIRED = 'EXPIRED';

// ─── Configuration ───────────────────────────────────────────────────────────

export interface TokenManagerConfig {
  tokenCheckDurationSeconds?: number;
  tokenCheckIntervalSeconds?: number;
  /** When false, {@link TokenManager.initialize} is a no-op. Defaults to true. */
  autoToken?: boolean;
  /** Directory for the default {@link FileTokenStore}. Ignored when `tokenStore` is set. */
  tokenDir?: string;
  /** Token persistence. Defaults to a {@link FileTokenStore} in `tokenDir`. */
  tokenStore?: TokenStore;
}

// ─── Token Storage ───────────────────────────────────────────────────────────

/** A persisted token record. */
export interface StoredToken {
  token: string;
  /** Expiry as returned by the server (0 when unknown). */
  expires: number;
  status: string;
}

/**
 * Persistence for the 2FA token. Each TokenManager owns its store, so clients
 * with different stores never share tokens. Methods may be sync or async.
 */
export interface TokenStore {
  load(): StoredToken | null | Promise<StoredToken | null>;
  save(token: StoredToken): void | Promise<void>;
  clear(): void | Promise<void>;
}

/** In-memory store; tokens live only as long as the instance. */
export class MemoryTokenStore implements TokenStore {
  private value: StoredToken | null;

  constructor(initial: StoredToken | null = null) {
    this.value = initial;
  }

  load(): StoredToken | null {
    return this.value;
  }

  save(token: StoredToken): void {
    this.value = { ...token };
  }

  clear(): void {
    this.value = null;
  }
}

/** File name used by {@link FileTokenStore}, matching the Python SDK. */
const TOKEN_FILE_NAME = 'token.txt';

/**
 * File store: `<dir>/token.txt` holding "token\nexpires\nstatus", matching the
 * Python SDK. I/O errors are ignored, as before.
 */
export class FileTokenStore implements TokenStore {
  readonly filePath: string;

  constructor(dir: string) {
    this.filePath = path.join(dir, TOKEN_FILE_NAME);
  }

  load(): StoredToken | null {
    try {
      if (!fs.existsSync(this.filePath)) return null;
      const content = fs.readFileSync(this.filePath, 'utf8').trim();
      if (!content) return null;
      const lines = content.split('\n').map((l) => l.trim());
      if (!lines[0]) return null;
      const expires = lines[1] && /^\d+$/.test(lines[1]) ? Number(lines[1]) : 0;
      return { token: lines[0], expires, status: lines[2] ?? '' };
    } catch {
      return null;
    }
  }

  save(token: StoredToken): void {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(this.filePath, `${token.token}\n${token.expires}\n${token.status}`, 'utf8');
    } catch {
      // Silently ignore
    }
  }

  clear(): void {
    try {
      if (fs.existsSync(this.filePath)) fs.unlinkSync(this.filePath);
    } catch {
      // Silently ignore
    }
  }
}

/** Default token directory when neither `tokenDir` nor the env var is set. */
function defaultTokenDir(): string {
  return process.env['WEBULL_OPENAPI_TOKEN_DIR'] ?? path.join(process.cwd(), 'conf');
}

/** Converts a server `expires` value to the stored numeric form. */
function toExpires(expires: string | number | undefined): number {
  const n = Number(expires ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/** Rejects with the abort reason if `signal` aborts before `promise` settles. */
function raceAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  throwIfAborted(signal);
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (v) => { signal.removeEventListener('abort', onAbort); resolve(v); },
      (e) => { signal.removeEventListener('abort', onAbort); reject(e); },
    );
  });
}

// ─── Helper: describe incomplete responses ───────────────────────────────────

/**
 * Lists the required fields missing from a token API response. Used in error
 * messages instead of the raw response, which may contain the full token.
 */
function missingFields(response: Record<string, unknown> | undefined, fields: string[]): string {
  return fields.filter((f) => response?.[f] === undefined || response?.[f] === null || response?.[f] === '').join(', ');
}

// ─── TokenManager Class ──────────────────────────────────────────────────────

export class TokenManager {
  /** Verified (NORMAL) token that is attached to business requests. */
  private token: string | null = null;
  /** Last known token (verified or pending); passed to create_token. */
  private localToken: string | null = null;
  /** In-flight acquisition shared by concurrent callers. */
  private inflight: Promise<string> | null = null;
  private readonly config: ResolvedConfig;
  private readonly signer: ISigner;
  private readonly logger: Logger;
  private readonly checkDuration: number;
  private readonly checkInterval: number;
  private readonly autoToken: boolean;
  private readonly store: TokenStore;
  /** Pending async load from the store; null once loaded. */
  private loading: Promise<void> | null = null;

  /** Per-host cache of the `token_check_enabled` flag from `GET /openapi/config`. */
  private readonly tokenCheckEnabledByHost = new Map<string, boolean>();

  constructor(config: ResolvedConfig, signer: ISigner, tokenConfig?: TokenManagerConfig) {
    this.config = config;
    this.signer = signer;
    this.logger = config.logger ?? DEFAULT_LOGGER;
    this.checkDuration = tokenConfig?.tokenCheckDurationSeconds ?? DEFAULT_TOKEN_CHECK_DURATION;
    this.checkInterval = tokenConfig?.tokenCheckIntervalSeconds ?? DEFAULT_TOKEN_CHECK_INTERVAL;
    this.autoToken = tokenConfig?.autoToken ?? true;

    this.store = tokenConfig?.tokenStore
      ?? new FileTokenStore(tokenConfig?.tokenDir ?? defaultTokenDir());

    this.loadFromStore();
  }

  /** Resolves once the persisted token (if any) has been loaded. */
  async ensureLoaded(): Promise<void> {
    if (this.loading) await this.loading;
  }

  getToken(): string | null {
    if (this.config.accessToken) return this.config.accessToken;
    return this.token;
  }

  isAutoTokenEnabled(): boolean {
    return this.autoToken;
  }

  /**
   * Checks whether 2FA token verification is enabled for this app_key by
   * calling `GET /openapi/config` and reading `token_check_enabled`.
   *
   * Mirrors the Python/Java SDK's `ClientInitializer._check_token_enable()`:
   * some app_keys never require the create/check token flow, so the SDK must
   * consult this config before reacting to an `INVALID_TOKEN` error — otherwise
   * it would attempt to start a 2FA flow that the account was never meant to use.
   *
   * The result is cached per host for the lifetime of this TokenManager.
   * Config lookup failures are treated as "disabled" so a transient config
   * outage does not block already-authenticated requests.
   *
   * @param host - The API hostname to query.
   * @returns `true` if the 2FA token flow should be used for this host.
   */
  async isTokenCheckEnabled(host: string, signal?: AbortSignal): Promise<boolean> {
    const cached = this.tokenCheckEnabledByHost.get(host);
    if (cached !== undefined) return cached;

    try {
      const config = await this.callTokenApi('GET', host, CONFIG_PATH, undefined, signal);
      const enabled = config?.['tokenCheckEnabled'] === true || config?.['token_check_enabled'] === true;
      this.tokenCheckEnabledByHost.set(host, enabled);
      return enabled;
    } catch (error) {
      // Caller cancellation is not a config outage: propagate, do not cache.
      if (signal?.aborted) throw signal.reason;
      this.logger.warn(`token_manager: Failed to fetch /openapi/config, assuming token check is disabled. ${error instanceof Error ? error.message : String(error)}`);
      this.tokenCheckEnabledByHost.set(host, false);
      return false;
    }
  }

  /**
   * Eagerly initializes the 2FA token for a host, mirroring the Python/Java
   * SDK's `ClientInitializer.init_token` invoked during client construction.
   *
   * Checks `GET /openapi/config`; if `token_check_enabled` is true, runs the
   * create/check token flow so the token is ready before the first business
   * request. Errors (e.g. a 417 2FA failure) propagate to the caller with
   * their real cause instead of being deferred to a later request.
   *
   * When auto-token is disabled or the config reports token check disabled,
   * this is a no-op.
   *
   * @param host - The API hostname to initialize the token for.
   * @param signal - Aborts the flow, including the verification wait.
   */
  async initialize(host: string, signal?: AbortSignal): Promise<void> {
    if (!this.autoToken) return;
    if (this.config.accessToken) return;
    await this.ensureLoaded();

    const enabled = await this.isTokenCheckEnabled(host, signal);
    if (!enabled) return;

    await this.acquireToken(host, signal);
  }

  /**
   * Acquires a verified token, mirroring the Python SDK's `init_token`.
   *
   * Always calls `POST /auth/tokens/create` (passing the locally cached token,
   * if any). If the returned status is not NORMAL, polls
   * `POST /auth/tokens/check` until the user verifies in the Webull App.
   *
   * Concurrent callers share the same in-flight acquisition, including its
   * failure. The shared run is bound to the first caller's signal; a later
   * caller's signal only abandons its own wait.
   */
  acquireToken(host: string, signal?: AbortSignal): Promise<string> {
    if (this.inflight) return raceAbort(this.inflight, signal);
    const run = this.fetchToken(host, signal).finally(() => {
      this.inflight = null;
    });
    this.inflight = run;
    return run;
  }

  invalidate(): void {
    this.token = null;
    this.localToken = null;
    this.persist(() => this.store.clear());
  }

  // ─── Private: Token Flow ─────────────────────────────────────────────

  private async fetchToken(host: string, signal?: AbortSignal): Promise<string> {
    await this.ensureLoaded();
    this.logger.debug('token_manager: Creating token...');
    const createBody = this.localToken ? { token: this.localToken } : undefined;
    const createResult = await this.callTokenApi('POST', host, TOKEN_CREATE_PATH, createBody, signal);
    const token = createResult?.token as string | undefined;
    const expires = createResult?.expires as string | number | undefined;
    const status = createResult?.status as string | undefined;

    this.logger.debug(`token_manager: create_token result. token:${maskToken(token)} expires:${expires ?? 0} status:${status ?? 'unknown'}`);

    if (!token || !expires || status === undefined) {
      throw new AuthenticationError(
        `Failed to create token: response is missing ${missingFields(createResult, ['token', 'expires', 'status'])}.`,
      );
    }

    // Remember the token so it is sent to create_token next time, but do not
    // use it for business requests until it is verified.
    this.localToken = token;

    // If create_token already reports NORMAL, the token is immediately usable.
    if (status === TOKEN_STATUS_NORMAL) {
      this.logger.info('token_manager: New token is already verified. Saving to file.');
      this.activateToken(token, expires, status);
      return token;
    }

    return this.waitForVerification(host, token, expires, status, signal);
  }

  /**
   * Polls check_token until the token status becomes NORMAL.
   *
   * The first check runs immediately. If the token is still not verified when
   * the polling window ends, the pending token is persisted so the next run can
   * continue the same 2FA session, and an error is thrown.
   */
  private async waitForVerification(
    host: string,
    token: string,
    expires: string | number | undefined,
    status: string,
    signal?: AbortSignal,
  ): Promise<string> {
    // Warn level so the prompt is visible with the default logger: without it
    // the user would not know the SDK is waiting for them.
    this.logger.warn(`token_manager: 2FA verification required. Please approve the request in the Webull App (waiting up to ${this.checkDuration}s).`);
    this.logger.debug(`token_manager: started check_token loop. token:${maskToken(token)} duration_seconds:${this.checkDuration} interval_seconds:${this.checkInterval}`);

    const startTime = Date.now();

    for (;;) {
      const loopStart = Date.now();

      const checkResult = await this.callTokenApi('POST', host, TOKEN_CHECK_PATH, { token }, signal);
      const checkToken = checkResult?.token as string | undefined;
      const checkStatus = checkResult?.status as string | undefined;
      const checkExpires = checkResult?.expires as string | number | undefined;

      this.logger.debug(`token_manager: check_token result. token:${maskToken(checkToken)} expires:${checkExpires ?? 'N/A'} status:${checkStatus ?? 'unknown'}`);

      if (!checkToken || !checkExpires || checkStatus === undefined) {
        throw new AuthenticationError(
          `Failed to check token: response is missing ${missingFields(checkResult, ['token', 'expires', 'status'])}.`,
        );
      }

      if (checkStatus === TOKEN_STATUS_INVALID || checkStatus === TOKEN_STATUS_EXPIRED) {
        throw new AuthenticationError(
          `Token verification failed. Status: ${checkStatus}`,
        );
      }

      if (checkStatus === TOKEN_STATUS_NORMAL) {
        this.logger.info('token_manager: Token verified. Saving to file.');
        this.activateToken(checkToken, checkExpires, checkStatus);
        return checkToken;
      }

      const elapsedMs = Date.now() - startTime;
      if (elapsedMs >= this.checkDuration * 1000) break;

      this.logger.debug(`token_manager: status not verified, waiting ${this.checkInterval}s... (elapsed ${Math.round(elapsedMs / 1000)}s / ${this.checkDuration}s).`);

      const sleepMs = this.checkInterval * 1000 - (Date.now() - loopStart);
      if (sleepMs > 0) await abortableSleep(sleepMs, signal);
    }

    this.saveTokenToDisk(token, expires, status);
    throw new AuthenticationError(
      `Token verification timed out after ${this.checkDuration}s. Please verify in Webull App within 5 minutes.`,
    );
  }

  /** Marks a verified token as active and persists it. */
  private activateToken(token: string, expires: string | number | undefined, status: string): void {
    this.token = token;
    this.localToken = token;
    this.saveTokenToDisk(token, expires, status);
  }

  // ─── Persistence ─────────────────────────────────────────────────────

  private applyLoaded(stored: StoredToken | null): void {
    if (!stored?.token) return;
    this.token = stored.token;
    this.localToken = stored.token;
    this.logger.debug(`token_manager: Loaded token from store. token:${maskToken(stored.token)} expires:${stored.expires} status:${stored.status}`);
  }

  private loadFromStore(): void {
    try {
      const result = this.store.load();
      if (result instanceof Promise) {
        this.loading = result
          .then((stored) => this.applyLoaded(stored))
          .catch((error: unknown) => this.logStoreError('load', error))
          .finally(() => { this.loading = null; });
      } else {
        this.applyLoaded(result);
      }
    } catch (error) {
      this.logStoreError('load', error);
    }
  }

  private saveTokenToDisk(token: string, expires?: string | number, status?: string): void {
    const record: StoredToken = { token, expires: toExpires(expires), status: status ?? TOKEN_STATUS_NORMAL };
    this.persist(() => this.store.save(record));
    this.logger.debug(`token_manager: Saved token. token:${maskToken(token)} expires:${expires ?? 'N/A'} status:${record.status}`);
  }

  /** Runs a store write; failures are logged, never thrown (as before). */
  private persist(write: () => void | Promise<void>): void {
    try {
      const result = write();
      if (result instanceof Promise) result.catch((error: unknown) => this.logStoreError('write', error));
    } catch (error) {
      this.logStoreError('write', error);
    }
  }

  private logStoreError(op: string, error: unknown): void {
    this.logger.warn(`token_manager: token store ${op} failed. ${error instanceof Error ? error.message : String(error)}`);
  }

  // ─── HTTP Helpers ────────────────────────────────────────────────────

  private async callTokenApi(
    method: 'GET' | 'POST',
    host: string,
    apiPath: string,
    body?: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const algorithm: SignAlgorithm = resolveSignAlgorithm(host);
    // For POST requests, always send a JSON body (empty object if none provided)
    // This ensures Content-Type: application/json is respected by the server
    const requestBody = method === 'POST' ? (body ?? {}) : undefined;
    const serializedBody = requestBody !== undefined ? JSON.stringify(requestBody) : undefined;

    const signResult = this.signer.sign({
      method,
      uri: apiPath,
      host,
      algorithm,
      body: serializedBody,
    });

    const headers: Record<string, string> = {
      ...signResult.headers,
      'x-version': 'v3',
      'Content-Type': 'application/json',
    };

    const url = `https://${host}${apiPath}`;

    // NOTE: the request body is deliberately NOT logged. For check_token and
    // create_token (with a cached token) it contains the full token.
    this.logger.debug(
      `token_manager: ${method} ${apiPath} (host:${host}, algo:${algorithm}) ` +
      `app_key:${maskKey(this.config.appKey)} timestamp:${signResult.headers['x-timestamp'] ?? ''} ` +
      `nonce:${signResult.headers['x-signature-nonce'] ?? ''} signature:${maskKey(signResult.headers['x-signature'])}`,
    );

    let response;
    try {
      response = await sendRequest(this.config.fetch, {
        method,
        url,
        headers,
        body: serializedBody,
        timeoutMs: this.config.timeout,
        signal,
      });
    } catch (error) {
      if (signal?.aborted) throw signal.reason;
      throw new AuthenticationError(
        `Token API ${method} ${apiPath} failed: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error : undefined,
      );
    }

    if (response.status < 200 || response.status >= 300) {
      // Non-2xx responses (e.g. 417 2FA_VERIFY_FAILED) are surfaced as a
      // structured ApiError, matching the Python SDK's ServerException.
      const requestId = response.headers.get('x-request-id') ?? undefined;
      const apiError = parseApiError(response.status, response.data, requestId);
      // Log the parsed server message, not the raw body.
      this.logger.debug(`token_manager: ${method} ${apiPath} -> ${response.status} request-id:${requestId ?? 'N/A'} message:${apiError.serverMessage ?? ''}`);
      throw apiError;
    }

    this.logger.debug(`token_manager: ${method} ${apiPath} -> ${response.status}`);
    const data = response.data;
    return (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  }
}
