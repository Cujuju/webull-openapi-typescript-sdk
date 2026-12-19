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
 * Modified in this fork: new file. Native fetch transport replacing Axios.
 */

/**
 * Native `fetch` transport shared by the REST client and the token manager.
 *
 * - The fetch implementation is injectable (`SdkConfig.fetch`).
 * - One deadline covers connect, headers and body, like the previous Axios
 *   `timeout`.
 * - A caller `AbortSignal` aborts the request; its reason is rethrown as-is.
 * - Non-2xx responses resolve; callers map them to SDK errors.
 * - Redirects are never followed (`redirect: 'manual'`): following a 307/308
 *   would replay a signed write. A 3xx resolves like any other non-2xx.
 *
 * @module core/transport
 */

import { NetworkError, ValidationError } from './errors';

/**
 * Minimal `fetch` signature the SDK depends on. Compatible with `globalThis.fetch`.
 *
 * An injected implementation must honor `init.redirect === 'manual'`: return
 * the 3xx response itself and never re-send the request. A response with
 * `redirected: true` is rejected as a {@link NetworkError}.
 */
export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** One HTTP request as sent by {@link sendRequest}. */
export interface TransportRequest {
  method: 'GET' | 'POST';
  url: string;
  headers: Record<string, string>;
  /** Exact body bytes; the same string that was signed. */
  body?: string;
  /** Deadline in milliseconds for the whole exchange, body included. */
  timeoutMs: number;
  /** Caller cancellation. */
  signal?: AbortSignal;
}

/** A fully-read HTTP response. */
export interface TransportResponse {
  status: number;
  headers: Headers;
  /** JSON-decoded body, or the raw text when it is not JSON. */
  data: unknown;
}

/** Header set by the runtime from the URL; a caller-provided copy is dropped. */
const HOST_HEADER = 'host';

/** Never follow redirects: a followed 307/308 replays the signed request. */
const REDIRECT_POLICY: RequestInit['redirect'] = 'manual';

/** Accept header the previous Axios transport sent; kept for wire parity. */
const DEFAULT_ACCEPT = 'application/json, text/plain, */*';

/**
 * Returns the fetch implementation to use, or throws when none exists.
 *
 * @param injected - The configured fetch, if any.
 */
export function resolveFetch(injected?: FetchLike): FetchLike {
  if (injected) return injected;
  if (typeof globalThis.fetch !== 'function') {
    throw new ValidationError('No fetch implementation available. Pass `fetch` in the SDK config.');
  }
  return (input, init) => globalThis.fetch(input, init);
}

/**
 * Encodes one query component exactly as Axios did, so request URLs stay
 * byte-identical: `encodeURIComponent`, then `: $ , [ ]` left raw and spaces as `+`.
 */
function encodeQueryComponent(value: string): string {
  return encodeURIComponent(value)
    .replace(/%3A/gi, ':')
    .replace(/%24/g, '$')
    .replace(/%2C/gi, ',')
    .replace(/%20/g, '+')
    .replace(/%5B/gi, '[')
    .replace(/%5D/gi, ']');
}

/**
 * Appends query parameters to a URL in insertion order.
 *
 * @param url - Base URL without a query string.
 * @param query - Parameters; omitted when undefined or empty.
 */
export function buildUrl(url: string, query?: Record<string, string>): string {
  if (!query) return url;
  const parts = Object.entries(query).map(
    ([k, v]) => `${encodeQueryComponent(k)}=${encodeQueryComponent(v)}`,
  );
  return parts.length > 0 ? `${url}?${parts.join('&')}` : url;
}

/** Parses a body as JSON, falling back to the raw text (Axios default behavior). */
function decodeBody(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Throws the caller's abort reason when the signal is already aborted. */
export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw signal.reason;
}

/**
 * Sends one request and reads the full body.
 *
 * @returns The response for any HTTP status.
 * @throws The caller's abort reason when `signal` aborts.
 * @throws {NetworkError} On timeout or transport failure.
 */
export async function sendRequest(fetchImpl: FetchLike, req: TransportRequest): Promise<TransportResponse> {
  throwIfAborted(req.signal);

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, req.timeoutMs);
  const onCallerAbort = (): void => controller.abort(req.signal?.reason);
  req.signal?.addEventListener('abort', onCallerAbort, { once: true });

  const headers: Record<string, string> = { Accept: DEFAULT_ACCEPT };
  for (const [k, v] of Object.entries(req.headers)) {
    if (k.toLowerCase() !== HOST_HEADER) headers[k] = v;
  }

  try {
    const response = await fetchImpl(req.url, {
      method: req.method,
      headers,
      body: req.body,
      signal: controller.signal,
      redirect: REDIRECT_POLICY,
    });
    if (response.redirected) {
      // The injected fetch ignored `redirect: 'manual'`; the request may have been replayed.
      throw new RedirectFollowedError(req.url, response.url);
    }
    const text = await response.text();
    return { status: response.status, headers: response.headers, data: decodeBody(text) };
  } catch (error) {
    if (req.signal?.aborted) throw req.signal.reason;
    if (error instanceof RedirectFollowedError) throw error;
    if (timedOut) {
      throw new NetworkError(`Request timed out after ${req.timeoutMs}ms`, asError(error));
    }
    const err = asError(error);
    const cause = (err as { cause?: unknown }).cause;
    const detail = cause instanceof Error ? `${err.message}: ${cause.message}` : err.message;
    throw new NetworkError(`Network error: ${detail}`, err);
  } finally {
    clearTimeout(timer);
    req.signal?.removeEventListener('abort', onCallerAbort);
  }
}

/**
 * Resolves after `ms`, or rejects with the abort reason when `signal` aborts.
 */
export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** Raised when a fetch implementation followed a redirect despite `redirect: 'manual'`. */
class RedirectFollowedError extends NetworkError {
  constructor(from: string, to: string) {
    super(`fetch followed a redirect from ${from} to ${to}; the fetch implementation must honor redirect: 'manual'`);
  }
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}
