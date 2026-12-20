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
 * Modified in this fork: new file. Tests for the HTTP/2 SSE transport,
 * cancellation and signed-byte parity.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as http2 from 'node:http2';
import type { AddressInfo } from 'node:net';
import { PassThrough } from 'node:stream';

import { SseEventClient, signSseSubscribe } from './sse-event-client';
import { http2SseTransport } from './sse-transport';
import type { SseTransport, SseTransportRequest } from './sse-transport';
import { ApiError } from '../../core/errors';
import type { SdkConfig } from '../../types/common';
import type { TradeEvent, TradeEventSubscription } from './types';

const sdkConfig: SdkConfig = { appKey: 'AK', appSecret: 'SEC', region: 'us' };

function once<T>(sub: TradeEventSubscription, event: 'data' | 'error' | 'end'): Promise<T> {
  return new Promise<T>((resolve) => {
    (sub as unknown as NodeJS.EventEmitter).once(event, (v: T) => resolve(v));
  });
}

function frame(event: string, data: Record<string, unknown> = {}): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

describe('SseEventClient cancellation', () => {
  it('cancel() during the connect phase aborts the transport request', async () => {
    let seen: SseTransportRequest | undefined;
    const transport: SseTransport = (req) => {
      seen = req;
      return new Promise((_resolve, reject) => {
        req.signal.addEventListener('abort', () => reject(req.signal.reason), { once: true });
      });
    };
    const sub = await new SseEventClient(sdkConfig, { transport }).subscribe({ accounts: ['A1'] });
    await vi.waitFor(() => expect(seen).toBeDefined());

    sub.cancel();

    expect(seen!.signal.aborted).toBe(true);
  });

  it('aborting the request signal cancels the subscription', async () => {
    const stream = new PassThrough();
    const transport = vi.fn<SseTransport>().mockResolvedValue({ status: 200, headers: {}, body: stream });
    const controller = new AbortController();
    const sub = await new SseEventClient(sdkConfig, { transport }).subscribe({ accounts: ['A1'], signal: controller.signal });
    await vi.waitFor(() => expect(transport).toHaveBeenCalled());
    const ended = once<void>(sub, 'end');

    controller.abort();

    await ended;
    expect(stream.destroyed).toBe(true);
  });

  it('a pre-aborted signal never opens a stream', async () => {
    const transport = vi.fn<SseTransport>();
    await new SseEventClient(sdkConfig, { transport }).subscribe({ accounts: ['A1'], signal: AbortSignal.abort() });
    await new Promise((r) => setTimeout(r, 10));
    expect(transport).not.toHaveBeenCalled();
  });
});

describe('SseEventClient signed byte parity', () => {
  it('the signature verifies against the body bytes sent', async () => {
    const transport = vi.fn<SseTransport>().mockResolvedValue({ status: 200, headers: {}, body: new PassThrough() });
    const sub = await new SseEventClient(sdkConfig, { transport }).subscribe({ accounts: ['A1', 'é'] });
    await vi.waitFor(() => expect(transport).toHaveBeenCalled());
    const { body, headers } = transport.mock.calls[0]![0];

    const recomputed = signSseSubscribe('AK', 'SEC', body, {
      nonce: headers['x-signature-nonce']!,
      timestamp: headers['x-timestamp']!,
    });

    expect(headers['x-signature']).toBe(recomputed);
    sub.cancel();
  });
});

describe('http2SseTransport against a local HTTP/2 server', () => {
  let server: http2.Http2Server;
  let port: number;
  let handler: (stream: http2.ServerHttp2Stream, headers: http2.IncomingHttpHeaders, body: string) => void;
  const closed: string[] = [];

  beforeEach(async () => {
    closed.length = 0;
    server = http2.createServer();
    server.on('stream', (stream, headers) => {
      let body = '';
      stream.setEncoding('utf8');
      stream.on('data', (c: string) => { body += c; });
      stream.on('end', () => handler(stream as http2.ServerHttp2Stream, headers, body));
      stream.on('close', () => closed.push(String(headers[':path'])));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  const client = (extra = {}) => new SseEventClient(sdkConfig, {
    host: '127.0.0.1', port, tlsEnable: false, retry: { maxRetries: 0 }, ...extra,
  });

  it('streams frames through the unchanged parser and sends the signed body', async () => {
    let received: { headers: http2.IncomingHttpHeaders; body: string } | undefined;
    handler = (stream, headers, body) => {
      received = { headers, body };
      stream.respond({ ':status': 200, 'content-type': 'text/event-stream' });
      stream.write(': heartbeat\n\n');
      stream.write(frame('subscribeSuccess', { requestId: 'r1' }).slice(0, 10));
      stream.write(frame('subscribeSuccess', { requestId: 'r1' }).slice(10));
      stream.end(frame('ping'));
    };

    const sub = await client().subscribe({ accounts: ['A1'] });
    const events: TradeEvent[] = [];
    sub.on('data', (e) => events.push(e));
    await once<void>(sub, 'end');

    expect(events.length).toBe(2);
    expect(received!.headers[':method']).toBe('POST');
    expect(received!.headers[':path']).toBe('/subscribe/sse');
    expect(received!.headers['accept']).toBe('text/event-stream');
    const sig = signSseSubscribe('AK', 'SEC', received!.body, {
      nonce: String(received!.headers['x-signature-nonce']),
      timestamp: String(received!.headers['x-timestamp']),
    });
    expect(received!.headers['x-signature']).toBe(sig);
  });

  it('surfaces a non-200 status with its body and request id', async () => {
    handler = (stream) => {
      stream.respond({ ':status': 401, 'x-request-id': 'rq-9' });
      stream.end('{"error":"invalid app key"}');
    };

    const sub = await client().subscribe({ accounts: ['A1'] });
    const error = await once<ApiError>(sub, 'error');

    expect(error).toBeInstanceOf(ApiError);
    expect(error.statusCode).toBe(401);
    expect(error.requestId).toBe('rq-9');
    expect(error.serverMessage).toBe('invalid app key');
  });

  it('cancel() closes the live HTTP/2 stream', async () => {
    handler = (stream) => {
      stream.respond({ ':status': 200 });
      stream.write(frame('subscribeSuccess'));
    };

    const sub = await client().subscribe({ accounts: ['A1'] });
    await once<TradeEvent>(sub, 'data');
    sub.cancel();

    await vi.waitFor(() => expect(closed).toContain('/subscribe/sse'));
  });

  it('rejects with the abort reason when aborted before the response', async () => {
    handler = () => undefined;
    const controller = new AbortController();
    const reason = new Error('stop');
    const pending = http2SseTransport({
      url: `http://127.0.0.1:${port}/subscribe/sse`, headers: {}, body: '{}', signal: controller.signal,
    });
    await new Promise((r) => setTimeout(r, 20));
    controller.abort(reason);
    await expect(pending).rejects.toBe(reason);
  });

  it('rejects when the server is unreachable', async () => {
    await expect(http2SseTransport({
      url: 'http://127.0.0.1:1/x', headers: {}, body: '{}', signal: new AbortController().signal,
    })).rejects.toThrow();
  });
});
