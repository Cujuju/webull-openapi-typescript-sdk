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
 * Modified in this fork: new file. Recovery, cancellation and binary decoding
 * tests for the MQTT streaming client.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'node:events';
import * as path from 'node:path';
import protobuf from 'protobufjs';

class FakeMqtt extends EventEmitter {
  end = vi.fn((_force?: boolean, _opts?: unknown, cb?: () => void) => {
    if (cb) cb();
  });
}

const brokers: FakeMqtt[] = [];
const connectMock = vi.fn(() => {
  const broker = new FakeMqtt();
  brokers.push(broker);
  return broker;
});
vi.mock('mqtt', () => ({ default: { connect: () => connectMock() } }));

import { DataStreamingClient } from './streaming-client';
import type { SdkConfig, IHttpClient, IEndpointResolver, IRetryPolicy, HttpRequestOptions } from '../types/common';
import type { MarketData, SubscriptionParams } from '../types/streaming';

const sdkConfig: SdkConfig = { appKey: 'AK', appSecret: 'SEC', region: 'us' };
const resolver: IEndpointResolver = { resolve: () => 'data-api.webull.com' };
const A: SubscriptionParams = { symbols: ['AAPL'], category: 'US_STOCK', subTypes: ['QUOTE'] };
const B: SubscriptionParams = { symbols: ['MSFT'], category: 'US_STOCK', subTypes: ['QUOTE'] };
const C: SubscriptionParams = { symbols: ['TSLA'], category: 'US_STOCK', subTypes: ['TICK'] };

type Http = IHttpClient & { request: ReturnType<typeof vi.fn> };

function makeClient(policy: Partial<IRetryPolicy> = {}) {
  const http: Http = { request: vi.fn().mockResolvedValue({}) };
  const retry: IRetryPolicy = { shouldRetry: () => true, getDelay: () => 1, ...policy };
  const client = new DataStreamingClient(sdkConfig, http, {}, resolver, retry);
  const errors: Error[] = [];
  client.on('error', (e: Error) => errors.push(e));
  return { http, client, errors };
}

const latest = (): FakeMqtt => brokers[brokers.length - 1]!;

/** Waits for broker number `n` (1-based) and acknowledges its CONNECT. */
async function ack(n: number): Promise<void> {
  await vi.waitFor(() => expect(brokers.length).toBeGreaterThanOrEqual(n));
  brokers[n - 1]!.emit('connect');
}

async function connect(client: DataStreamingClient): Promise<void> {
  const pending = client.connect();
  await ack(brokers.length + 1);
  await pending;
}

/** Request summaries: `+AAPL` subscribe, `-AAPL` unsubscribe, `-*` unsubscribe all. */
function calls(http: Http): string[] {
  return http.request.mock.calls.map((args: unknown[]) => {
    const opts = args[0] as HttpRequestOptions;
    const body = opts.body as { symbols?: string[]; unsubscribe_all?: boolean };
    if (opts.path.endsWith('/subscribe')) return `+${body.symbols!.join()}`;
    return body.unsubscribe_all ? '-*' : `-${body.symbols!.join()}`;
  });
}

const failFor = (symbol: string) => (opts: HttpRequestOptions) =>
  (opts.body as { symbols?: string[] }).symbols?.includes(symbol)
    ? Promise.reject(new Error(`${symbol} rejected`))
    : Promise.resolve({});

describe('DataStreamingClient recovery', () => {
  beforeEach(() => {
    brokers.length = 0;
    connectMock.mockClear();
  });

  it('replays only the failed entry after a partial replay failure', async () => {
    const { http, client, errors } = makeClient();
    await connect(client);
    for (const p of [A, B, C]) await client.addSubscription(p);
    http.request.mockClear();
    http.request.mockImplementationOnce(() => Promise.resolve({}))
      .mockImplementationOnce(() => Promise.reject(new Error('MSFT rejected')));

    latest().emit('close');
    await ack(2);

    await vi.waitFor(() => expect(calls(http)).toEqual(['+AAPL', '+MSFT', '+TSLA', '+MSFT']));
    expect(errors[0]!.message).toContain('1 subscription change(s) not restored: MSFT rejected');
    expect(client.getSubscriptions()).toEqual([A, B, C]);
    expect(connectMock).toHaveBeenCalledTimes(2);
  });

  it('a failed unsubscribe is never replayed and is retried after reconnect', async () => {
    const { http, client } = makeClient();
    await connect(client);
    await client.addSubscription(A);
    await client.addSubscription(B);
    http.request.mockImplementationOnce(() => Promise.reject(new Error('down')));
    await expect(client.removeSubscription(A)).rejects.toThrow('down');
    expect(client.getSubscriptions()).toEqual([B]);
    http.request.mockClear();

    latest().emit('close');
    await ack(2);

    await vi.waitFor(() => expect(calls(http)).toEqual(['-AAPL', '+MSFT']));
  });

  it('a failed unsubscribe-all is retried before later subscriptions are replayed', async () => {
    const { http, client } = makeClient();
    await connect(client);
    await client.addSubscription(A);
    http.request.mockImplementationOnce(() => Promise.reject(new Error('down')));
    await expect(client.removeAllSubscriptions()).rejects.toThrow('down');
    await client.addSubscription(B);
    http.request.mockClear();

    latest().emit('close');
    await ack(2);

    await vi.waitFor(() => expect(calls(http)).toEqual(['-*', '+MSFT']));
    expect(client.getSubscriptions()).toEqual([B]);
  });

  it('does not duplicate a subscription added twice', async () => {
    const { http, client } = makeClient();
    await connect(client);
    await client.addSubscription(A);
    await client.addSubscription({ ...A, symbols: [...A.symbols] });
    expect(client.getSubscriptions()).toHaveLength(1);
    http.request.mockClear();

    latest().emit('close');
    await ack(2);
    await vi.waitFor(() => expect(calls(http)).toEqual(['+AAPL']));
  });

  it('serializes a caller unsubscribe behind an in-flight replay', async () => {
    const { http, client } = makeClient();
    await connect(client);
    await client.addSubscription(A);
    let release!: () => void;
    http.request.mockClear();
    http.request.mockImplementationOnce(() => new Promise((r) => { release = () => r({}); }));

    latest().emit('close');
    await ack(2);
    await vi.waitFor(() => expect(http.request).toHaveBeenCalledTimes(1));
    const removal = client.removeSubscription(A);
    await new Promise((r) => setImmediate(r));
    expect(http.request).toHaveBeenCalledTimes(1);
    release();
    await removal;

    expect(calls(http)).toEqual(['+AAPL', '-AAPL']);
    expect(client.getSubscriptions()).toEqual([]);
  });

  it('replays a subscription added before connect() once connected', async () => {
    const { http, client } = makeClient();
    await client.addSubscription(B);
    await connect(client);
    await vi.waitFor(() => expect(calls(http)).toEqual(['+MSFT', '+MSFT']));
  });

  it('keeps retrying a rejected entry per the retry policy, then gives up', async () => {
    const shouldRetry = vi.fn((attempt: number) => attempt < 3);
    const { http, client, errors } = makeClient({ shouldRetry });
    await connect(client);
    await client.addSubscription(A);
    await client.addSubscription(B);
    http.request.mockClear();
    http.request.mockImplementation(failFor('AAPL'));

    latest().emit('close');
    await ack(2);

    await vi.waitFor(() => expect(errors[errors.length - 1]!.message).toContain('Reconnection failed after 2 attempts'));
    expect(calls(http)).toEqual(['+AAPL', '+MSFT', '+AAPL']);
    expect(client.getSubscriptions()).toEqual([A, B]);
  });

  it('ignores events from a replaced client and removes its listeners', async () => {
    const { client } = makeClient();
    await connect(client);
    const first = latest();
    const messages: MarketData[] = [];
    client.on('message', (m: MarketData) => messages.push(m));
    first.emit('close');
    await ack(2);
    await vi.waitFor(() => expect(client.isConnected()).toBe(true));

    expect(first.listenerCount('message')).toBe(0);
    expect(first.listenerCount('close')).toBe(0);
    first.emit('message', 'custom', Buffer.from('stale'));
    first.emit('close');
    expect(messages).toHaveLength(0);
    expect(connectMock).toHaveBeenCalledTimes(2);
    expect(() => first.emit('error', new Error('late'))).not.toThrow();
  });

  it('a close before CONNACK fails the attempt instead of hanging', async () => {
    const { client } = makeClient();
    const pending = client.connect();
    await vi.waitFor(() => expect(brokers).toHaveLength(1));
    latest().emit('close');
    await expect(pending).rejects.toThrow('closed before CONNACK');
    expect(connectMock).toHaveBeenCalledTimes(1);
  });
});

describe('DataStreamingClient cancellation', () => {
  beforeEach(() => {
    brokers.length = 0;
    connectMock.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('concurrent connect() calls share one broker connection', async () => {
    const { client } = makeClient();
    const first = client.connect();
    const second = client.connect();
    await ack(1);
    await Promise.all([first, second]);
    expect(connectMock).toHaveBeenCalledTimes(1);
  });

  it('disconnect() during a pending connect rejects it and closes the client', async () => {
    const { client } = makeClient();
    const pending = client.connect();
    await vi.waitFor(() => expect(brokers).toHaveLength(1));
    await client.disconnect();
    await expect(pending).rejects.toThrow('cancelled');
    expect(brokers[0]!.end).toHaveBeenCalledWith(true);
    brokers[0]!.emit('connect');
    expect(client.isConnected()).toBe(false);
  });

  it('disconnect() during backoff stops recovery and leaves no timer', async () => {
    const { client, errors } = makeClient({ getDelay: () => 60_000 });
    await connect(client);
    vi.useFakeTimers();
    latest().emit('close');
    expect(vi.getTimerCount()).toBe(1);
    await client.disconnect();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(connectMock).toHaveBeenCalledTimes(1);
    expect(errors).toEqual([]);
  });

  it('disconnect() during a recovery connect stops recovery silently', async () => {
    const { client, errors } = makeClient();
    await connect(client);
    latest().emit('close');
    await vi.waitFor(() => expect(brokers).toHaveLength(2));
    await client.disconnect();
    await new Promise((r) => setTimeout(r, 20));
    expect(connectMock).toHaveBeenCalledTimes(2);
    expect(errors).toEqual([]);
  });

  it('reconnects and resubscribes immediately on the same client after disconnect()', async () => {
    const { http, client } = makeClient();
    await connect(client);
    const session = client.getSessionId();
    await client.addSubscription(A);
    await client.disconnect();
    expect(client.getSubscriptions()).toEqual([]);
    http.request.mockClear();

    await connect(client);
    await client.addSubscription(B);

    expect(calls(http)).toEqual(['+MSFT']);
    expect(client.getSessionId()).toBe(session);
    expect(client.isConnected()).toBe(true);
    expect(connectMock).toHaveBeenCalledTimes(2);
  });

  it('a failed unsubscribe-all during disconnect() is retried on the next connect', async () => {
    const { http, client } = makeClient();
    await connect(client);
    await client.addSubscription(A);
    http.request.mockImplementationOnce(() => Promise.reject(new Error('down')));
    await client.disconnect();
    http.request.mockClear();

    await connect(client);
    await vi.waitFor(() => expect(calls(http)).toEqual(['-*']));
  });
});

describe('DataStreamingClient binary decoding', () => {
  const PROTO = path.resolve(__dirname, 'proto', 'quote_message.proto');
  let root: protobuf.Root;

  beforeEach(async () => {
    brokers.length = 0;
    root = await protobuf.load(PROTO);
  });

  function encode(typeName: string, value: Record<string, unknown>): Buffer {
    const type = root.lookupType(`openapi.message.${typeName}`);
    return Buffer.from(type.encode(type.create(value)).finish());
  }

  async function connected() {
    const ctx = makeClient();
    await connect(ctx.client);
    const messages: MarketData[] = [];
    ctx.client.on('message', (m: MarketData) => messages.push(m));
    return { ...ctx, messages };
  }

  it('decodes a binary level-2 quote with its book and instrument id', async () => {
    const { messages } = await connected();
    const raw = encode('Quote', {
      basic: { symbol: 'AAPL', instrumentId: '913256135', timestamp: '1700000000000' },
      asks: [{ price: '190.12', size: '300' }],
      bids: [{ price: '190.10', size: '100' }, { price: '190.05', size: '50' }],
    });
    latest().emit('message', 'quote', raw);

    expect(messages[0]).toMatchObject({
      topic: 'quote',
      dataType: 0,
      instrumentId: '913256135',
      payload: {
        basic: { symbol: 'AAPL' },
        asks: [{ price: '190.12', size: '300' }],
        bids: [{ price: '190.10' }, { price: '190.05', size: '50' }],
      },
    });
    expect(messages[0]!.raw).toBe(raw);
  });

  it('decodes a binary snapshot on an instrument topic', async () => {
    const { messages } = await connected();
    latest().emit('message', '913256135-1-0', encode('Snapshot', { price: '10.5', volume: '1200' }));
    expect(messages[0]).toMatchObject({ instrumentId: '913256135', dataType: 1, payload: { price: '10.5', volume: '1200' } });
  });

  it('reports a corrupt binary payload as an error without throwing', async () => {
    const { messages, errors } = await connected();
    expect(() => latest().emit('message', 'quote', Buffer.from([0x0a, 0xff, 0xff, 0xff]))).not.toThrow();
    expect(messages).toHaveLength(0);
    expect(errors[0]!.message).toContain('Failed to decode quote payload');
  });
});
