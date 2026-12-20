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
 * Modified in this fork: tests inject the SSE transport instead of Axios.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PassThrough } from 'node:stream';

const requestMock = vi.fn<SseTransport>();
const transport: SseTransport = (req) => requestMock(req);

import { SseEventClient } from './sse-event-client';
import { ApiError, NetworkError, ValidationError } from '../../core/errors';
import type { SdkConfig } from '../../types/common';
import type { TradeEvent, TradeEventSubscription } from './types';
import type { SseTransport } from './sse-transport';

const sdkConfig: SdkConfig = { appKey: 'AK', appSecret: 'SEC', region: 'us' };

/** Resolves with the first value emitted for `event`. */
function once<T>(sub: TradeEventSubscription, event: 'data' | 'error' | 'end'): Promise<T> {
  return new Promise<T>((resolve) => {
    (sub as unknown as NodeJS.EventEmitter).once(event, (v: T) => resolve(v));
  });
}

function streamResponse(status: number, stream: PassThrough, headers: Record<string, string> = {}) {
  return { status, body: stream, headers };
}

function frame(event: string, data: Record<string, unknown> = {}): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

describe('SseEventClient', () => {
  beforeEach(() => {
    requestMock.mockReset();
  });

  describe('subscribe validation', () => {
    it('rejects an empty account list', async () => {
      const client = new SseEventClient(sdkConfig, { transport });
      await expect(client.subscribe({ accounts: [] })).rejects.toThrow(ValidationError);
    });

    it('rejects a second concurrent subscription', async () => {
      const stream = new PassThrough();
      requestMock.mockResolvedValue(streamResponse(200, stream));
      const client = new SseEventClient(sdkConfig, { transport });
      const sub = await client.subscribe({ accounts: ['A1'] });
      await expect(client.subscribe({ accounts: ['A1'] })).rejects.toThrow(/already subscribed/);
      sub.cancel();
    });
  });

  describe('request construction', () => {
    it('posts a signed body to the resolved events host', async () => {
      const stream = new PassThrough();
      requestMock.mockResolvedValue(streamResponse(200, stream));
      const client = new SseEventClient(sdkConfig, { transport });
      const sub = await client.subscribe({ accounts: ['A1', 'A2'] });
      await vi.waitFor(() => expect(requestMock).toHaveBeenCalled());
      const options = requestMock.mock.calls[0]![0];
      expect(options.url).toBe('https://events-api.webull.com:443/subscribe/sse');
      const body = JSON.parse(options.body);
      expect(body.accounts).toEqual(['A1', 'A2']);
      expect(body.subscribeType).toBe(7);
      expect(options.headers['x-app-key']).toBe('AK');
      expect(options.headers['x-signature']).toBeTruthy();
      expect(options.headers.Accept).toBe('text/event-stream');
      sub.cancel();
    });

    it('honours host, port, tls and path overrides and the configured subscribe type', async () => {
      const stream = new PassThrough();
      requestMock.mockResolvedValue(streamResponse(200, stream));
      const client = new SseEventClient(sdkConfig, {
        transport,
        host: 'localhost',
        port: 8080,
        tlsEnable: false,
        subscribePath: '/custom',
        subscribeType: 3,
      });
      const sub = await client.subscribe({ accounts: ['A1'], subscribeType: 9 });
      await vi.waitFor(() => expect(requestMock).toHaveBeenCalled());
      const options = requestMock.mock.calls[0]![0];
      expect(options.url).toBe('http://localhost:8080/custom');
      expect(JSON.parse(options.body).subscribeType).toBe(3);
      sub.cancel();
    });

    it('uses the request subscribe type when the config has none', async () => {
      const stream = new PassThrough();
      requestMock.mockResolvedValue(streamResponse(200, stream));
      const client = new SseEventClient(sdkConfig, { transport });
      const sub = await client.subscribe({ accounts: ['A1'], subscribeType: 9 });
      await vi.waitFor(() => expect(requestMock).toHaveBeenCalled());
      expect(JSON.parse(requestMock.mock.calls[0]![0].body).subscribeType).toBe(9);
      sub.cancel();
    });
  });

  describe('streaming', () => {
    it('emits business events and ignores undecodable frames', async () => {
      const stream = new PassThrough();
      requestMock.mockResolvedValue(streamResponse(200, stream));
      const client = new SseEventClient(sdkConfig, { transport });
      const sub = await client.subscribe({ accounts: ['A1'] });
      const received: TradeEvent[] = [];
      (sub as unknown as NodeJS.EventEmitter).on('data', (e: TradeEvent) => received.push(e));
      await vi.waitFor(() => expect(requestMock).toHaveBeenCalled());

      stream.write('event: event\ndata: "not an object"\n\n');
      stream.write(frame('event', { eventType: 1024, payload: '{"orderId":"1"}', requestId: 'r1' }));
      stream.write(frame('ping'));

      await vi.waitFor(() => expect(received.length).toBe(2));
      expect(received[0]!.eventType).toBe(1024);
      expect(received[0]!.requestId).toBe('r1');
      sub.cancel();
    });

    it('cancel() destroys the stream, emits end once and is idempotent', async () => {
      const stream = new PassThrough();
      requestMock.mockResolvedValue(streamResponse(200, stream));
      const client = new SseEventClient(sdkConfig, { transport });
      const sub = await client.subscribe({ accounts: ['A1'] });
      await vi.waitFor(() => expect(requestMock).toHaveBeenCalled());
      await new Promise((r) => setImmediate(r));
      const ended = vi.fn();
      sub.on('end', ended);
      sub.cancel();
      sub.cancel();
      expect(ended).toHaveBeenCalledTimes(1);
      expect((sub as unknown as { isCancelled(): boolean }).isCancelled()).toBe(true);
      expect(stream.destroyed).toBe(true);
    });

    it('reconnects after the server closes the stream', async () => {
      const first = new PassThrough();
      const second = new PassThrough();
      requestMock
        .mockResolvedValueOnce(streamResponse(200, first))
        .mockResolvedValue(streamResponse(200, second));
      const client = new SseEventClient(sdkConfig, { transport, retry: { fixedDelay: 1 } });
      const sub = await client.subscribe({ accounts: ['A1'] });
      await vi.waitFor(() => expect(requestMock).toHaveBeenCalledTimes(1));
      first.end();
      await vi.waitFor(() => expect(requestMock).toHaveBeenCalledTimes(2));
      sub.cancel();
    });

    it('stops after maxRetries and releases the client for a new subscription', async () => {
      const first = new PassThrough();
      requestMock.mockResolvedValue(streamResponse(200, first));
      const client = new SseEventClient(sdkConfig, { transport, retry: { maxRetries: 0 } });
      const sub = await client.subscribe({ accounts: ['A1'] });
      const ended = once<void>(sub, 'end');
      await vi.waitFor(() => expect(requestMock).toHaveBeenCalled());
      first.end();
      await ended;
      expect(requestMock).toHaveBeenCalledTimes(1);

      const next = new PassThrough();
      requestMock.mockResolvedValue(streamResponse(200, next));
      const again = await client.subscribe({ accounts: ['A1'] });
      again.cancel();
    });

    it('reports a stream error as a NetworkError', async () => {
      const stream = new PassThrough();
      requestMock.mockResolvedValue(streamResponse(200, stream));
      const client = new SseEventClient(sdkConfig, { transport, retry: { maxRetries: 0 } });
      const sub = await client.subscribe({ accounts: ['A1'] });
      const error = once<Error>(sub, 'error');
      await vi.waitFor(() => expect(requestMock).toHaveBeenCalled());
      await new Promise((r) => setImmediate(r));
      stream.emit('error', new Error('boom'));
      const err = await error;
      expect(err).toBeInstanceOf(NetworkError);
      expect(err.message).toContain('boom');
    });

    it('reports a read timeout when no data arrives', async () => {
      const stream = new PassThrough();
      requestMock.mockResolvedValue(streamResponse(200, stream));
      const client = new SseEventClient(sdkConfig, { transport, readTimeout: 20, retry: { maxRetries: 0 } });
      const sub = await client.subscribe({ accounts: ['A1'] });
      const err = await once<Error>(sub, 'error');
      expect(err).toBeInstanceOf(NetworkError);
      expect(err.message).toContain('read timeout');
    });
  });

  describe('control frames', () => {
    it('treats authError as fatal and stops without retrying', async () => {
      const stream = new PassThrough();
      requestMock.mockResolvedValue(streamResponse(200, stream));
      const client = new SseEventClient(sdkConfig, { transport, retry: { fixedDelay: 1 } });
      const sub = await client.subscribe({ accounts: ['A1'] });
      const error = once<Error>(sub, 'error');
      const ended = once<void>(sub, 'end');
      await vi.waitFor(() => expect(requestMock).toHaveBeenCalled());
      await new Promise((r) => setImmediate(r));
      stream.write(frame('authError', { payload: 'bad signature', requestId: 'r9' }));
      expect((await error).message).toContain('authentication failed: bad signature');
      await ended;
      expect(requestMock).toHaveBeenCalledTimes(1);
    });

    it('treats subscribeExpired as fatal', async () => {
      const stream = new PassThrough();
      requestMock.mockResolvedValue(streamResponse(200, stream));
      const client = new SseEventClient(sdkConfig, { transport });
      const sub = await client.subscribe({ accounts: ['A1'] });
      const error = once<Error>(sub, 'error');
      await vi.waitFor(() => expect(requestMock).toHaveBeenCalled());
      await new Promise((r) => setImmediate(r));
      stream.write(frame('subscribeExpired'));
      expect((await error).message).toContain('expired: renew required');
    });

    it('treats numOfConnExceed as throttled and retries', async () => {
      const first = new PassThrough();
      const second = new PassThrough();
      requestMock
        .mockResolvedValueOnce(streamResponse(200, first))
        .mockResolvedValue(streamResponse(200, second));
      const client = new SseEventClient(sdkConfig, {
        transport,
        retry: { throttledBaseDelay: 1, throttledMaxDelay: 2 },
      });
      const sub = await client.subscribe({ accounts: ['A1'] });
      const error = once<Error>(sub, 'error');
      await vi.waitFor(() => expect(requestMock).toHaveBeenCalledTimes(1));
      await new Promise((r) => setImmediate(r));
      first.write(frame('numOfConnExceed'));
      expect((await error).message).toContain('Maximum number of concurrent connections exceeded');
      await vi.waitFor(() => expect(requestMock).toHaveBeenCalledTimes(2));
      sub.cancel();
    });
  });

  describe('HTTP failures', () => {
    function errorResponse(status: number, body: string, headers: Record<string, string> = {}) {
      const stream = new PassThrough();
      stream.end(body);
      return streamResponse(status, stream, headers);
    }

    it('does not retry a 4xx and surfaces the server message', async () => {
      requestMock.mockResolvedValue(errorResponse(401, '{"error":"invalid app key"}', { 'x-request-id': 'rq1' }));
      const client = new SseEventClient(sdkConfig, { transport });
      const sub = await client.subscribe({ accounts: ['A1'] });
      const error = once<ApiError>(sub, 'error');
      const ended = once<void>(sub, 'end');
      const err = await error;
      expect(err).toBeInstanceOf(ApiError);
      expect(err.message).toContain('HTTP 401');
      expect(err.message).toContain('invalid app key');
      await ended;
      expect(requestMock).toHaveBeenCalledTimes(1);
    });

    it('keeps a non-JSON error body as the message', async () => {
      requestMock.mockResolvedValue(errorResponse(400, 'plain text failure'));
      const client = new SseEventClient(sdkConfig, { transport });
      const sub = await client.subscribe({ accounts: ['A1'] });
      const err = await once<ApiError>(sub, 'error');
      expect(err.message).toContain('plain text failure');
    });

    it('retries a 5xx', async () => {
      requestMock
        .mockResolvedValueOnce(errorResponse(503, 'unavailable'))
        .mockResolvedValue(streamResponse(200, new PassThrough()));
      const client = new SseEventClient(sdkConfig, { transport, retry: { fixedDelay: 1 } });
      const sub = await client.subscribe({ accounts: ['A1'] });
      const err = await once<ApiError>(sub, 'error');
      expect(err.message).toContain('HTTP 503');
      await vi.waitFor(() => expect(requestMock).toHaveBeenCalledTimes(2));
      sub.cancel();
    });

    it('treats 429 as throttled and retries with backoff', async () => {
      requestMock
        .mockResolvedValueOnce(errorResponse(429, 'slow down', { 'X-Request-Id': 'rq2' }))
        .mockResolvedValue(streamResponse(200, new PassThrough()));
      const client = new SseEventClient(sdkConfig, {
        transport,
        retry: { throttledBaseDelay: 1, throttledMaxDelay: 2 },
      });
      const sub = await client.subscribe({ accounts: ['A1'] });
      const err = await once<Error>(sub, 'error');
      expect(err.message).toContain('throttled (HTTP 429)');
      await vi.waitFor(() => expect(requestMock).toHaveBeenCalledTimes(2));
      sub.cancel();
    });

    it('wraps a failed connection in a NetworkError and retries', async () => {
      requestMock
        .mockRejectedValueOnce(new Error('ECONNREFUSED'))
        .mockResolvedValue(streamResponse(200, new PassThrough()));
      const client = new SseEventClient(sdkConfig, { transport, retry: { fixedDelay: 1 } });
      const sub = await client.subscribe({ accounts: ['A1'] });
      const err = await once<Error>(sub, 'error');
      expect(err).toBeInstanceOf(NetworkError);
      expect(err.message).toContain('ECONNREFUSED');
      await vi.waitFor(() => expect(requestMock).toHaveBeenCalledTimes(2));
      sub.cancel();
    });

    it('wraps a non-Error rejection', async () => {
      requestMock.mockRejectedValueOnce('string failure');
      const client = new SseEventClient(sdkConfig, { transport, retry: { maxRetries: 0 } });
      const sub = await client.subscribe({ accounts: ['A1'] });
      const err = await once<Error>(sub, 'error');
      expect(err.message).toContain('string failure');
    });

    it('does not emit after the subscription is cancelled', async () => {
      requestMock.mockRejectedValue(new Error('down'));
      const client = new SseEventClient(sdkConfig, { transport, retry: { fixedDelay: 5 } });
      const sub = await client.subscribe({ accounts: ['A1'] });
      await once<Error>(sub, 'error');
      sub.cancel();
      const calls = requestMock.mock.calls.length;
      await new Promise((r) => setTimeout(r, 30));
      expect(requestMock.mock.calls.length).toBe(calls);
    });
  });
});
