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
 * Modified in this fork: new file. HTTP/2 session cleanup regressions against
 * a local h2c server.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as http2 from 'node:http2';
import type { AddressInfo } from 'node:net';

import { SseEventClient } from './sse-event-client';
import { http2SseTransport } from './sse-transport';
import type { SdkConfig } from '../../types/common';
import type { SseEventConfig, SseTradeEventSubscription, TradeEvent } from './types';

const sdkConfig: SdkConfig = { appKey: 'AK', appSecret: 'SEC', region: 'us' };
/** Bound for waits on socket-level effects; loopback teardown takes a few ms. */
const SETTLE_TIMEOUT_MS = 2000;

function frame(event: string, data: Record<string, unknown> = {}): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

type Handler = (stream: http2.ServerHttp2Stream, n: number) => void;

describe('SSE HTTP/2 session cleanup (local h2c)', () => {
  let server: http2.Http2Server;
  let port: number;
  let handler: Handler;
  let requests: number;
  let sessionsOpened: number;
  const openSessions = new Set<http2.ServerHttp2Session>();
  const serverTimers: NodeJS.Timeout[] = [];

  beforeEach(async () => {
    requests = 0;
    sessionsOpened = 0;
    openSessions.clear();
    server = http2.createServer();
    server.on('session', (session) => {
      sessionsOpened += 1;
      openSessions.add(session);
      session.on('close', () => openSessions.delete(session));
      session.on('error', () => undefined);
    });
    server.on('stream', (stream) => {
      stream.on('error', () => undefined);
      stream.resume();
      stream.on('end', () => handler(stream as http2.ServerHttp2Stream, ++requests));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
  });

  afterEach(async () => {
    serverTimers.forEach(clearInterval);
    serverTimers.length = 0;
    for (const s of openSessions) s.destroy();
    await new Promise<void>((r) => server.close(() => r()));
  });

  function subscribe(extra: SseEventConfig = {}) {
    const client = new SseEventClient(sdkConfig, {
      host: '127.0.0.1', port, tlsEnable: false, retry: { fixedDelay: 1 }, ...extra,
    });
    return client.subscribe({ accounts: ['A1'] }).then((sub) => {
      const seen = { errors: [] as Error[], data: [] as TradeEvent[], ends: 0, gaps: 0 };
      sub.on('error', (e) => seen.errors.push(e));
      sub.on('data', (d) => seen.data.push(d));
      sub.on('end', () => { seen.ends += 1; });
      sub.on('gap', () => { seen.gaps += 1; });
      return { client, sub: sub as SseTradeEventSubscription, seen };
    });
  }

  const allSessionsClosed = (): Promise<void> =>
    vi.waitFor(() => expect(openSessions.size).toBe(0), { timeout: SETTLE_TIMEOUT_MS });

  const live: Handler = (stream, n) => {
    stream.respond({ ':status': 200, 'content-type': 'text/event-stream' });
    stream.write(frame('subscribeSuccess', { requestId: `r${n}` }));
  };

  it('cancel() of a live stream closes its session', async () => {
    handler = live;
    const { sub, seen } = await subscribe();
    await vi.waitFor(() => expect(seen.data).toHaveLength(1));

    sub.cancel();

    await allSessionsClosed();
    expect(seen.ends).toBe(1);
    expect(seen.errors).toEqual([]);
  });

  it('server-ended streams close each session across reconnects', async () => {
    handler = (stream, n) => {
      live(stream, n);
      if (n < 4) stream.end();
    };
    const { sub, seen } = await subscribe();
    await vi.waitFor(() => expect(seen.gaps).toBe(3), { timeout: SETTLE_TIMEOUT_MS });
    // Only the fourth (still open) stream's session may remain.
    await vi.waitFor(() => expect(openSessions.size).toBe(1), { timeout: SETTLE_TIMEOUT_MS });

    sub.cancel();

    await allSessionsClosed();
    expect(sessionsOpened).toBe(4);
    expect(seen.ends).toBe(1);
    expect(seen.errors).toEqual([]);
  });

  it('a read timeout closes the silent session before reconnecting', async () => {
    handler = live; // never writes again
    const { sub, seen } = await subscribe({ readTimeout: 50 });
    await vi.waitFor(() => expect(seen.gaps).toBe(2), { timeout: SETTLE_TIMEOUT_MS });
    await vi.waitFor(() => expect(openSessions.size).toBeLessThanOrEqual(1), { timeout: SETTLE_TIMEOUT_MS });

    sub.cancel();

    await allSessionsClosed();
    expect(seen.errors.every((e) => e.message.includes('read timeout'))).toBe(true);
    expect(seen.ends).toBe(1);
  });

  it('a fatal frame ends once and closes the session', async () => {
    handler = (stream) => {
      stream.respond({ ':status': 200 });
      stream.write(frame('authError', { payload: 'bad signature' }));
    };
    const { sub, seen } = await subscribe();
    await vi.waitFor(() => expect(seen.ends).toBe(1));

    await allSessionsClosed();
    sub.cancel();
    expect(seen.ends).toBe(1);
    expect(seen.errors).toHaveLength(1);
    expect(requests).toBe(1);
  });

  it('non-200 responses (429, 503) close their sessions', async () => {
    handler = (stream, n) => {
      if (n === 1) {
        stream.respond({ ':status': 429 });
        stream.end('busy');
      } else if (n === 2) {
        stream.respond({ ':status': 503 });
        stream.end('x'.repeat(4096)); // longer than the echoed error body
      } else {
        live(stream, n);
      }
    };
    const { sub, seen } = await subscribe({ retry: { fixedDelay: 1, throttledBaseDelay: 2, throttledMaxDelay: 2 } });
    await vi.waitFor(() => expect(seen.data).toHaveLength(1), { timeout: SETTLE_TIMEOUT_MS });
    await vi.waitFor(() => expect(openSessions.size).toBe(1), { timeout: SETTLE_TIMEOUT_MS });

    sub.cancel();

    await allSessionsClosed();
    expect(seen.errors.map((e) => e.message)).toEqual([
      expect.stringContaining('HTTP 429'),
      expect.stringContaining('HTTP 503'),
    ]);
  });

  it('a server stream reset closes the session and reconnects', async () => {
    handler = (stream, n) => {
      live(stream, n);
      if (n === 1) setImmediate(() => stream.close(http2.constants.NGHTTP2_INTERNAL_ERROR));
    };
    const { sub, seen } = await subscribe();
    await vi.waitFor(() => expect(seen.gaps).toBe(1), { timeout: SETTLE_TIMEOUT_MS });
    await vi.waitFor(() => expect(openSessions.size).toBe(1), { timeout: SETTLE_TIMEOUT_MS });

    sub.cancel();

    await allSessionsClosed();
    expect(seen.ends).toBe(1);
  });

  it('cancel() during the connect phase closes the pending session', async () => {
    handler = () => undefined; // never responds
    const { sub, seen } = await subscribe();
    await vi.waitFor(() => expect(requests).toBe(1));

    sub.cancel();

    await allSessionsClosed();
    expect(seen.ends).toBe(1);
    expect(seen.errors).toEqual([]);
  });

  it('a reset before the response head rejects the transport promptly', async () => {
    handler = (stream) => stream.close(http2.constants.NGHTTP2_NO_ERROR);
    const pending = http2SseTransport({
      url: `http://127.0.0.1:${port}/subscribe/sse`, headers: {}, body: '{}', signal: new AbortController().signal,
    });
    await expect(pending).rejects.toThrow(/closed before the response/);
    await allSessionsClosed();
  });
});
