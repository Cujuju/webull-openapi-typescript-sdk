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
 * Modified in this fork: new file. Native HTTP/2 SSE transport replacing Axios.
 * A stream closed before its response head rejects.
 */

/**
 * Streaming transport for the SSE trade event channel.
 *
 * The default {@link http2SseTransport} uses `node:http2`: TLS with ALPN `h2`
 * for `https` URLs, cleartext prior-knowledge h2c for `http` URLs. One session
 * per subscribe attempt; the session closes when its stream closes.
 *
 * @module trade/events/sse-transport
 */

import * as http2 from 'node:http2';
import type { Readable } from 'node:stream';

/** One SSE subscribe request. */
export interface SseTransportRequest {
  url: string;
  headers: Record<string, string>;
  /** Exact body bytes; the same string that was signed. */
  body: string;
  /** Aborts the connect phase and the stream. */
  signal: AbortSignal;
}

/** Response head plus the live body stream. */
export interface SseTransportResponse {
  status: number;
  headers: Record<string, string | undefined>;
  body: Readable;
}

/**
 * Opens a streaming POST. Resolves on response headers for any status;
 * rejects with the abort reason on abort, or with the transport error.
 */
export type SseTransport = (request: SseTransportRequest) => Promise<SseTransportResponse>;

/** Flattens HTTP/2 response headers, dropping pseudo-headers. */
function flattenHeaders(headers: http2.IncomingHttpHeaders): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (k.startsWith(':')) continue;
    out[k] = Array.isArray(v) ? v.join(', ') : v;
  }
  return out;
}

/** Default SSE transport over native HTTP/2. */
export const http2SseTransport: SseTransport = (request) =>
  new Promise<SseTransportResponse>((resolve, reject) => {
    const { signal } = request;
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }

    const url = new URL(request.url);
    const session = http2.connect(url.origin);
    let settled = false;

    const fail = (error: unknown): void => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      session.destroy();
      reject(error);
    };
    const onAbort = (): void => fail(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    session.once('error', fail);

    const headers: http2.OutgoingHttpHeaders = {
      [http2.constants.HTTP2_HEADER_METHOD]: 'POST',
      [http2.constants.HTTP2_HEADER_PATH]: `${url.pathname}${url.search}`,
    };
    for (const [k, v] of Object.entries(request.headers)) {
      headers[k.toLowerCase()] = v;
    }

    const stream = session.request(headers);
    stream.once('error', fail);
    stream.once('close', () => {
      // A reset without an error code (NO_ERROR) closes the stream with no
      // 'error' and no 'response'; fail instead of waiting for the abort.
      fail(new Error('HTTP/2 stream closed before the response head'));
      session.close();
    });
    stream.once('response', (responseHeaders) => {
      if (settled) return;
      settled = true;
      stream.removeListener('error', fail);
      session.removeListener('error', fail);
      // Session errors after the head surface as stream errors/close.
      session.on('error', () => stream.destroy());
      // Abort after the head tears the stream down; the consumer sees 'close'.
      signal.removeEventListener('abort', onAbort);
      signal.addEventListener('abort', () => stream.destroy(), { once: true });
      resolve({
        status: Number(responseHeaders[http2.constants.HTTP2_HEADER_STATUS]),
        headers: flattenHeaders(responseHeaders),
        body: stream,
      });
    });
    stream.end(request.body, 'utf8');
  });
