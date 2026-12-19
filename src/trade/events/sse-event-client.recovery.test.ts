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
 * Modified in this fork: new file. Lifecycle, gap, heartbeat and backoff
 * tests for the SSE trade event client.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as http2 from 'node:http2';
import type { AddressInfo } from 'node:net';
import { PassThrough } from 'node:stream';

import { SseEventClient } from './sse-event-client';
import type { SseTransport, SseTransportRequest, SseTransportResponse } from './sse-transport';
import type { SdkConfig } from '../../types/common';
import type { SseTradeEventSubscription, TradeEvent, TradeEventGap } from './types';

const sdkConfig: SdkConfig = { appKey: 'AK', appSecret: 'SEC', region: 'us' };

function frame(event: string, data: Record<string, unknown> = {}): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

const ok = (body = new PassThrough()): SseTransportResponse => ({ status: 200, headers: {}, body });
const failed = (status: number, text = ''): SseTransportResponse => {
  const body = new PassThrough();
  body.end(text);
  return { status, headers: {}, body };
};

/** Transport that hands out queued responses and records every stream. */
function scripted(...responses: Array<SseTransportResponse | Error>) {
  const requests: SseTransportRequest[] = [];
  const streams: PassThrough[] = [];
  const transport = vi.fn<SseTransport>(async (req) => {
    requests.push(req);
    const next = responses.shift() ?? ok();
    if (next instanceof Error) throw next;
    streams.push(next.body as PassThrough);
    return next;
  });
  return { transport, requests, streams };
}

function collect(sub: SseTradeEventSubscription) {
  const out = { errors: [] as Error[], gaps: [] as TradeEventGap[], data: [] as TradeEvent[], ends: 0 };
  sub.on('error', (e) => out.errors.push(e));
  sub.on('gap', (g) => out.gaps.push(g));
  sub.on('data', (d) => out.data.push(d));
  sub.on('end', () => { out.ends += 1; });
  return out;
}

const tick = (): Promise<void> => new Promise((r) => setImmediate(r));

describe('SseEventClient subscription slot', () => {
  it('cancel() releases the client for an immediate resubscribe', async () => {
    const { transport, streams } = scripted();
    const client = new SseEventClient(sdkConfig, { transport });
    const first = await client.subscribe({ accounts: ['A1'] });
    await vi.waitFor(() => expect(streams).toHaveLength(1));

    first.cancel();
    const second = await client.subscribe({ accounts: ['A1'] });

    await vi.waitFor(() => expect(streams).toHaveLength(2));
    expect(streams[0]!.destroyed).toBe(true);
    expect(streams[1]!.destroyed).toBe(false);
    second.cancel();
  });

  it('cancel() during backoff releases the client', async () => {
    const { transport } = scripted(new Error('ECONNREFUSED'));
    const client = new SseEventClient(sdkConfig, { transport, retry: { fixedDelay: 60_000 } });
    const sub = await client.subscribe({ accounts: ['A1'] });
    const seen = collect(sub);
    await vi.waitFor(() => expect(seen.errors).toHaveLength(1));

    sub.cancel();

    await expect(client.subscribe({ accounts: ['A1'] })).resolves.toBeDefined();
  });

  it('accepts a new subscription from inside an end listener', async () => {
    const { transport } = scripted(failed(401));
    const client = new SseEventClient(sdkConfig, { transport });
    const sub = await client.subscribe({ accounts: ['A1'] });
    sub.on('error', () => undefined);
    const next = new Promise<SseTradeEventSubscription>((resolve, reject) => {
      sub.on('end', () => { client.subscribe({ accounts: ['A1'] }).then(resolve, reject); });
    });
    (await next).cancel();
  });

  it('a stale subscription ending does not release a newer one', async () => {
    let resolveLate!: (r: SseTransportResponse) => void;
    const late = new PassThrough();
    const transport = vi.fn<SseTransport>()
      .mockImplementationOnce(() => new Promise((r) => { resolveLate = r; }))
      .mockResolvedValue(ok());
    const client = new SseEventClient(sdkConfig, { transport });
    const first = await client.subscribe({ accounts: ['A1'] });
    await vi.waitFor(() => expect(transport).toHaveBeenCalledTimes(1));
    first.cancel();
    const second = await client.subscribe({ accounts: ['A1'] });
    const seen = collect(first);

    // A transport that ignores abort resolves after cancel: its stream is destroyed.
    resolveLate(ok(late));
    await vi.waitFor(() => expect(late.destroyed).toBe(true));
    late.write(frame('event', { eventType: 1024 }));
    await tick();

    expect(seen.data).toEqual([]);
    await expect(client.subscribe({ accounts: ['A1'] })).rejects.toThrow(/already subscribed/);
    second.cancel();
  });

  it('an aborted request signal releases the client and drops its listener', async () => {
    const { transport } = scripted();
    const controller = new AbortController();
    const remove = vi.spyOn(controller.signal, 'removeEventListener');
    const client = new SseEventClient(sdkConfig, { transport });
    await client.subscribe({ accounts: ['A1'], signal: controller.signal });

    controller.abort();

    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
    await expect(client.subscribe({ accounts: ['A1'] })).resolves.toBeDefined();
  });

  it('the request signal listener is removed when the loop ends on its own', async () => {
    const { transport } = scripted(failed(400));
    const controller = new AbortController();
    const remove = vi.spyOn(controller.signal, 'removeEventListener');
    const sub = await new SseEventClient(sdkConfig, { transport }).subscribe({ accounts: ['A1'], signal: controller.signal });
    sub.on('error', () => undefined);
    await new Promise<void>((r) => sub.on('end', () => r()));
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
  });
});

describe('SseEventClient timers and backoff', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('cancel() leaves no timers or stream listeners behind', async () => {
    const { transport, streams } = scripted();
    const sub = await new SseEventClient(sdkConfig, { transport }).subscribe({ accounts: ['A1'] });
    await vi.waitFor(() => expect(streams).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(1); // read-timeout timer

    sub.cancel();
    await vi.advanceTimersByTimeAsync(0);

    expect(vi.getTimerCount()).toBe(0);
    expect(streams[0]!.listenerCount('data')).toBe(0);
  });

  it('abort during the connect phase clears the connect timer', async () => {
    const transport = vi.fn<SseTransport>((req) => new Promise((_r, reject) => {
      req.signal.addEventListener('abort', () => reject(req.signal.reason), { once: true });
    }));
    const sub = await new SseEventClient(sdkConfig, { transport }).subscribe({ accounts: ['A1'] });
    await vi.waitFor(() => expect(transport).toHaveBeenCalled());
    expect(vi.getTimerCount()).toBe(1); // connect timer

    sub.cancel();
    await vi.advanceTimersByTimeAsync(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('429 backs off exponentially with jitter, capped, and restarts after a stream is established', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0); // lower bound: delay / 2
    const live = new PassThrough();
    const { transport } = scripted(
      failed(429), failed(429), failed(429), failed(429), ok(live), failed(429),
    );
    const sub = await new SseEventClient(sdkConfig, {
      transport,
      retry: { throttledBaseDelay: 1000, throttledMaxDelay: 4000 },
    }).subscribe({ accounts: ['A1'] });
    const seen = collect(sub);

    const expectNextAfter = async (ms: number, calls: number): Promise<void> => {
      await vi.advanceTimersByTimeAsync(ms - 1);
      expect(transport).toHaveBeenCalledTimes(calls - 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(transport).toHaveBeenCalledTimes(calls);
    };

    await vi.advanceTimersByTimeAsync(0);
    expect(transport).toHaveBeenCalledTimes(1);
    await expectNextAfter(500, 2); // min(4000, 1000 * 2^0) / 2
    await expectNextAfter(1000, 3);
    await expectNextAfter(2000, 4);
    await expectNextAfter(2000, 5); // capped at 4000 / 2
    live.end();
    await expectNextAfter(5000, 6); // fixed delay after a server close
    // Retry 1 since the stream was established (retry 0 was the fixed-delay
    // reconnect): 1000 * 2^1 / 2. Without the restart this would be capped at 2000.
    await expectNextAfter(1000, 7);
    expect(seen.errors.filter((e) => e.message.includes('HTTP 429'))).toHaveLength(5);
    sub.cancel();
  });

  it('heartbeat comments keep the stream alive; silence triggers a read timeout and reconnect', async () => {
    const { transport, streams } = scripted();
    const sub = await new SseEventClient(sdkConfig, {
      transport, readTimeout: 45_000, retry: { fixedDelay: 1 },
    }).subscribe({ accounts: ['A1'] });
    const seen = collect(sub);
    await vi.waitFor(() => expect(streams).toHaveLength(1));

    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(20_000);
      streams[0]!.write(': heartbeat\n\n');
    }
    expect(seen.errors).toEqual([]);

    await vi.advanceTimersByTimeAsync(45_000);
    expect(seen.errors[0]!.message).toContain('read timeout after 45000ms');
    expect(streams[0]!.destroyed).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(streams).toHaveLength(2);
    sub.cancel();
  });
});

describe('SseEventClient connect timeout', () => {
  it('a response arriving after the connect timeout is destroyed and reported as the timeout', async () => {
    let resolveLate!: (r: SseTransportResponse) => void;
    const late = new PassThrough();
    const transport = vi.fn<SseTransport>()
      .mockImplementationOnce(() => new Promise((r) => { resolveLate = r; }))
      .mockResolvedValue(ok());
    const sub = await new SseEventClient(sdkConfig, {
      transport, connectTimeout: 10, retry: { fixedDelay: 1 },
    }).subscribe({ accounts: ['A1'] });
    const seen = collect(sub);
    await vi.waitFor(() => expect(transport.mock.calls[0]![0].signal.aborted).toBe(true));

    resolveLate(ok(late));

    await vi.waitFor(() => expect(seen.errors).toHaveLength(1));
    expect(seen.errors[0]!.message).toContain('SSE connect timeout after 10ms');
    expect(late.destroyed).toBe(true);
    await vi.waitFor(() => expect(transport).toHaveBeenCalledTimes(2));
    sub.cancel();
  });
});

describe('SseEventClient gap notifications', () => {
  it('emits a gap when a replacement stream is established, counting attempts', async () => {
    const first = new PassThrough();
    const { transport, streams } = scripted(ok(first), failed(503), new Error('reset'), ok());
    const sub = await new SseEventClient(sdkConfig, { transport, retry: { fixedDelay: 1 } }).subscribe({ accounts: ['A1'] });
    const seen = collect(sub);
    await vi.waitFor(() => expect(streams).toHaveLength(1));
    await tick();
    expect(seen.gaps).toEqual([]);

    first.end();

    await vi.waitFor(() => expect(seen.gaps).toHaveLength(1));
    const [gap] = seen.gaps;
    expect(gap!.attempts).toBe(3);
    expect(gap!.reconnectedAt).toBeGreaterThanOrEqual(gap!.disconnectedAt);
    expect(transport).toHaveBeenCalledTimes(4);
    sub.cancel();
  });

  it('does not emit a gap when only the first connection attempts fail', async () => {
    const { transport, streams } = scripted(new Error('down'), failed(503), ok());
    const sub = await new SseEventClient(sdkConfig, { transport, retry: { fixedDelay: 1 } }).subscribe({ accounts: ['A1'] });
    const seen = collect(sub);
    await vi.waitFor(() => expect(streams).toHaveLength(2));
    await tick();
    expect(seen.gaps).toEqual([]);
    sub.cancel();
  });

  it('never has two live streams across reconnects', async () => {
    const { transport, streams } = scripted();
    transport.mockImplementation(async () => {
      expect(streams.filter((s) => !s.destroyed && !s.writableEnded)).toHaveLength(0);
      const body = new PassThrough();
      streams.push(body);
      return ok(body);
    });
    const sub = await new SseEventClient(sdkConfig, { transport, retry: { fixedDelay: 1 } }).subscribe({ accounts: ['A1'] });
    const seen = collect(sub);
    for (let i = 1; i <= 3; i++) {
      await vi.waitFor(() => expect(streams).toHaveLength(i));
      await tick();
      streams[i - 1]!.end();
    }
    await vi.waitFor(() => expect(seen.gaps).toHaveLength(3));
    expect(seen.errors).toEqual([]);
    sub.cancel();
  });
});

describe('SseEventClient over a local HTTP/2 server', () => {
  let server: http2.Http2Server;
  let port: number;
  let open = 0;
  let maxOpen = 0;
  let handler: (stream: http2.ServerHttp2Stream, n: number) => void;
  let count = 0;

  beforeEach(async () => {
    open = 0;
    maxOpen = 0;
    count = 0;
    server = http2.createServer();
    server.on('stream', (stream) => {
      open += 1;
      maxOpen = Math.max(maxOpen, open);
      stream.on('close', () => { open -= 1; });
      stream.on('error', () => undefined);
      stream.resume();
      stream.on('end', () => handler(stream as http2.ServerHttp2Stream, ++count));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  it('times out a silent stream after heartbeats stop, reconnects with a gap, never overlapping', async () => {
    const HEARTBEAT_MS = 20;
    const timers: NodeJS.Timeout[] = [];
    handler = (stream, n) => {
      stream.respond({ ':status': 200, 'content-type': 'text/event-stream' });
      stream.write(frame('subscribeSuccess', { requestId: `r${n}` }));
      if (n === 1) {
        // Heartbeats for a while, then silence while keeping the stream open.
        let beats = 0;
        const t = setInterval(() => {
          if (++beats > 5 || stream.closed) return clearInterval(t);
          stream.write(': heartbeat\n\n');
        }, HEARTBEAT_MS);
        timers.push(t);
      }
    };

    const sub = await new SseEventClient(sdkConfig, {
      host: '127.0.0.1', port, tlsEnable: false, readTimeout: 3 * HEARTBEAT_MS, retry: { fixedDelay: 1 },
    }).subscribe({ accounts: ['A1'] });
    const seen = collect(sub);

    await vi.waitFor(() => expect(seen.gaps).toHaveLength(1), { timeout: 2000 });
    expect(seen.errors).toHaveLength(1);
    expect(seen.errors[0]!.message).toContain('read timeout');
    expect(seen.data.map((e) => e.requestId)).toEqual(['r1', 'r2']);
    expect(maxOpen).toBe(1);

    sub.cancel();
    await vi.waitFor(() => expect(open).toBe(0));
    timers.forEach(clearInterval);
  });
});
