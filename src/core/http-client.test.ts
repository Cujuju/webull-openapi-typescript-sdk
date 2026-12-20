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
 * Modified in this fork: tests drive an injected fetch instead of Axios.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as os from 'node:os';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { HttpClient, sleep } from './http-client';
import { ApiError, NetworkError } from './errors';
import { createConsoleLogger } from './logger';
import { DefaultRetryPolicy } from './retry';
import { DefaultSigner, composeSignature } from './signer';
import { MemoryTokenStore } from './token-manager';
import type { ResolvedConfig } from '../config';
import type { ISigner, IEndpointResolver, IRetryPolicy, SignResult } from '../types/common';

// ─── Fetch Double ────────────────────────────────────────────────────────────
//
// `mockRequest` returns a response spec; the injected fetch turns it into a
// real `Response`. `{ hang: true }` never answers until the request aborts.

interface RecordedCall { method?: string; url: string; headers: Record<string, string>; data?: string }
interface ResponseSpec { status?: number; data?: unknown; headers?: Record<string, string>; hang?: boolean }

const mockRequest = vi.fn<(call: RecordedCall) => Promise<ResponseSpec> | ResponseSpec>();
const mockFetch = vi.fn(async (url: string, init: RequestInit): Promise<Response> => {
  const call: RecordedCall = {
    method: init.method,
    url,
    headers: init.headers as Record<string, string>,
    data: init.body as string | undefined,
  };
  const spec = await mockRequest(call);
  if (spec.hang) {
    return new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
    });
  }
  const body = spec.data === undefined ? '' : JSON.stringify(spec.data);
  return new Response(body, { status: spec.status ?? 200, headers: spec.headers });
});

/** Calls to business endpoints (excludes token API calls). */
function businessCalls(): RecordedCall[] {
  return mockRequest.mock.calls.map((c) => c[0]).filter((c) => !/\/(openapi\/config|auth\/tokens)/.test(c.url));
}

function lastCall(): RecordedCall {
  const calls = mockRequest.mock.calls;
  return calls[calls.length - 1]![0];
}

// ─── Test Fixtures ───────────────────────────────────────────────────────────

function createMockConfig(overrides?: Partial<ResolvedConfig>): ResolvedConfig {
  return {
    appKey: 'test-app-key',
    appSecret: 'test-app-secret',
    region: 'us',
    accessToken: '',
    endpoints: {},
    timeout: 15000,
    retry: {
      maxAttempts: 3,
      backoff: 'exponential',
      baseDelay: 1000,
      maxDelay: 30000,
      retryableStatuses: [429, 500, 502, 503, 504],
    },
    logger: createConsoleLogger('silent'),
    fetch: mockFetch,
    ...overrides,
  };
}

function createMockSigner(): ISigner {
  const mockSignResult: SignResult = {
    signature: 'mock-signature',
    headers: {
      'x-app-key': 'test-app-key',
      'x-timestamp': '1700000000000',
      'x-signature-version': '1.0',
      'x-signature-algorithm': 'HMAC-SHA256',
      'x-signature-nonce': 'mock-nonce',
      'x-signature': 'mock-signature',
      'Host': 'api.webull.com',
    },
  };
  return {
    sign: vi.fn().mockReturnValue(mockSignResult),
  };
}

function createMockEndpointResolver(): IEndpointResolver {
  return {
    resolve: vi.fn().mockReturnValue('api.webull.com'),
  };
}

function createMockRetryPolicy(): IRetryPolicy {
  return {
    shouldRetry: vi.fn().mockReturnValue(false),
    getDelay: vi.fn().mockReturnValue(100),
  };
}


// ─── Tests ───────────────────────────────────────────────────────────────────

const INVALID_TOKEN_SPEC: ResponseSpec = {
  status: 401,
  data: { error_code: 'INVALID_TOKEN', message: 'Header x-access-token is missing or invalid.' },
};

describe('HttpClient', () => {
  let config: ResolvedConfig;
  let signer: ISigner;
  let resolver: IEndpointResolver;
  let retryPolicy: IRetryPolicy;
  let httpClient: HttpClient;

  beforeEach(() => {
    vi.clearAllMocks();
    mockRequest.mockReset();
    config = createMockConfig();
    signer = createMockSigner();
    resolver = createMockEndpointResolver();
    retryPolicy = createMockRetryPolicy();
    httpClient = new HttpClient(config, signer, resolver, retryPolicy, { tokenStore: new MemoryTokenStore() });
  });

  describe('request - successful GET', () => {
    it('resolves endpoint, signs request, and returns response data', async () => {
      mockRequest.mockResolvedValueOnce({ data: { accounts: [{ id: '123' }] } });

      const result = await httpClient.request({ method: 'GET', path: '/trade/account/list' });

      expect(result).toEqual({ accounts: [{ id: '123' }] });
      expect(resolver.resolve).toHaveBeenCalledWith('us', 'api');
      expect(signer.sign).toHaveBeenCalledWith({
        method: 'GET',
        uri: '/trade/account/list',
        host: 'api.webull.com',
        queryParams: undefined,
        body: undefined,
        algorithm: 'HMAC-SHA256',
      });
      expect(lastCall().method).toBe('GET');
      expect(lastCall().url).toBe('https://api.webull.com/trade/account/list');
    });

    it('passes query parameters to the signer and the URL', async () => {
      mockRequest.mockResolvedValueOnce({ data: {} });

      await httpClient.request({ method: 'GET', path: '/data/bars', query: { symbol: 'AAPL', count: 10 } });

      expect(signer.sign).toHaveBeenCalledWith(expect.objectContaining({ queryParams: { symbol: 'AAPL', count: '10' } }));
      expect(lastCall().url).toBe('https://api.webull.com/data/bars?symbol=AAPL&count=10');
    });

    it('encodes query values as the previous transport did', async () => {
      mockRequest.mockResolvedValueOnce({ data: {} });

      await httpClient.request({
        method: 'GET',
        path: '/q',
        query: { symbols: 'AAPL,TSLA', q: 'a b:c$[d]', t: '2026-01-01T00:00:00Z', e: 'x&y=z/é' },
      });

      expect(lastCall().url).toBe(
        'https://api.webull.com/q?symbols=AAPL,TSLA&q=a+b:c$[d]&t=2026-01-01T00:00:00Z&e=x%26y%3Dz%2F%C3%A9',
      );
    });

    it('filters out undefined query parameters', async () => {
      mockRequest.mockResolvedValueOnce({ data: {} });

      await httpClient.request({ method: 'GET', path: '/data/bars', query: { symbol: 'AAPL', count: undefined, timespan: 'D' } });

      expect(signer.sign).toHaveBeenCalledWith(expect.objectContaining({ queryParams: { symbol: 'AAPL', timespan: 'D' } }));
      expect(lastCall().url).toBe('https://api.webull.com/data/bars?symbol=AAPL&timespan=D');
    });

    it('returns a non-JSON body as text', async () => {
      mockFetch.mockImplementationOnce(async () => new Response('plain', { status: 200 }));
      await expect(httpClient.request({ method: 'GET', path: '/t' })).resolves.toBe('plain');
    });
  });

  describe('request - successful POST', () => {
    it('sends the exact serialized body that was signed', async () => {
      mockRequest.mockResolvedValueOnce({ data: { order_id: 'ord-1' } });

      const body = { symbol: 'AAPL', side: 'BUY', quantity: 10 };
      const result = await httpClient.request({ method: 'POST', path: '/trade/order/place', query: { account_id: '12345' }, body });

      expect(result).toEqual({ orderId: 'ord-1' });
      expect(signer.sign).toHaveBeenCalledWith(expect.objectContaining({ method: 'POST', body: JSON.stringify(body) }));
      expect(lastCall().data).toBe(JSON.stringify(body));
      expect(lastCall().headers['Content-Type']).toBe('application/json');
    });
  });

  describe('request - headers', () => {
    it('attaches x-version v3, signature headers and the Accept header', async () => {
      mockRequest.mockResolvedValueOnce({ data: {} });

      await httpClient.request({ method: 'GET', path: '/test' });

      expect(lastCall().headers).toMatchObject({
        'x-version': 'v3',
        'x-app-key': 'test-app-key',
        'x-signature': 'mock-signature',
        'x-signature-algorithm': 'HMAC-SHA256',
        'x-signature-nonce': 'mock-nonce',
        'x-timestamp': '1700000000000',
        Accept: 'application/json, text/plain, */*',
      });
    });

    it('leaves the Host header to the runtime (derived from the URL)', async () => {
      mockRequest.mockResolvedValueOnce({ data: {} });
      await httpClient.request({ method: 'GET', path: '/test' });
      expect(Object.keys(lastCall().headers).map((k) => k.toLowerCase())).not.toContain('host');
    });

    it('attaches access token header when configured', async () => {
      const client = new HttpClient(createMockConfig({ accessToken: 'my-access-token' }), signer, resolver, retryPolicy);
      mockRequest.mockResolvedValueOnce({ data: {} });

      await client.request({ method: 'GET', path: '/test' });

      expect(lastCall().headers['x-access-token']).toBe('my-access-token');
    });

    it('attaches a token loaded from the injected store', async () => {
      const store = new MemoryTokenStore({ token: 'stored-token', expires: 0, status: 'NORMAL' });
      const client = new HttpClient(config, signer, resolver, retryPolicy, { tokenStore: store });
      mockRequest.mockResolvedValueOnce({ data: {} });

      await client.request({ method: 'GET', path: '/test' });

      expect(lastCall().headers['x-access-token']).toBe('stored-token');
    });

    it('waits for an async store before the first request', async () => {
      const store = {
        load: () => new Promise<{ token: string; expires: number; status: string }>((r) => setTimeout(() => r({ token: 'async-token', expires: 0, status: 'NORMAL' }), 5)),
        save: vi.fn(),
        clear: vi.fn(),
      };
      const client = new HttpClient(config, signer, resolver, retryPolicy, { tokenStore: store });
      mockRequest.mockResolvedValueOnce({ data: {} });

      await client.request({ method: 'GET', path: '/test' });

      expect(lastCall().headers['x-access-token']).toBe('async-token');
    });

    it('does not attach access token header when not configured', async () => {
      mockRequest.mockResolvedValueOnce({ data: {} });
      await httpClient.request({ method: 'GET', path: '/test' });
      expect(lastCall().headers['x-access-token']).toBeUndefined();
    });

    it('allows caller-provided headers to override defaults', async () => {
      mockRequest.mockResolvedValueOnce({ data: {} });
      await httpClient.request({ method: 'GET', path: '/test', headers: { 'x-custom': 'value', 'x-version': 'v2' } });
      expect(lastCall().headers).toMatchObject({ 'x-custom': 'value', 'x-version': 'v2' });
    });
  });

  describe('request - endpoint resolution', () => {
    it('uses custom endpoint override when configured', async () => {
      const client = new HttpClient(createMockConfig({ endpoints: { api: 'custom-api.example.com' } }), signer, resolver, retryPolicy);
      mockRequest.mockResolvedValueOnce({ data: {} });

      await client.request({ method: 'GET', path: '/test' });

      expect(resolver.resolve).not.toHaveBeenCalled();
      expect(lastCall().url).toBe('https://custom-api.example.com/test');
    });

    it('resolves different service types', async () => {
      mockRequest.mockResolvedValueOnce({ data: {} });
      (resolver.resolve as ReturnType<typeof vi.fn>).mockReturnValueOnce('data-api.webull.com');

      await httpClient.request({ method: 'GET', path: '/data/bars', serviceType: 'quotes-api' });

      expect(resolver.resolve).toHaveBeenCalledWith('us', 'quotes-api');
      expect(lastCall().url).toBe('https://data-api.webull.com/data/bars');
    });
  });

  describe('request - error handling', () => {
    it('wraps non-2xx responses into ApiError with status, message and request id', async () => {
      mockRequest.mockResolvedValueOnce({ status: 500, data: { message: 'Internal error' }, headers: { 'x-request-id': 'req-abc-123' } });

      const error = await httpClient.request({ method: 'GET', path: '/test' }).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ statusCode: 500, requestId: 'req-abc-123', serverMessage: 'Internal error' });
    });

    it('wraps a timeout into NetworkError', async () => {
      const client = new HttpClient(createMockConfig({ timeout: 20 }), signer, resolver, retryPolicy);
      mockRequest.mockResolvedValueOnce({ hang: true });

      await expect(client.request({ method: 'GET', path: '/test' })).rejects.toThrow(/Request timed out after 20ms/);
    });

    it('wraps connection errors into NetworkError with the cause', async () => {
      mockRequest.mockRejectedValueOnce(Object.assign(new TypeError('fetch failed'), { cause: new Error('connect ECONNREFUSED 127.0.0.1:443') }));

      const error = await httpClient.request({ method: 'GET', path: '/test' }).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(NetworkError);
      expect((error as Error).message).toBe('Network error: fetch failed: connect ECONNREFUSED 127.0.0.1:443');
    });

    it('wraps signing failures into NetworkError, as before', async () => {
      (signer.sign as ReturnType<typeof vi.fn>).mockImplementationOnce(() => { throw new Error('unexpected'); });
      await expect(httpClient.request({ method: 'GET', path: '/test' })).rejects.toThrow(/Unexpected error: unexpected/);
    });
  });

  describe('request - logging', () => {
    const failure: ResponseSpec = {
      status: 400,
      data: { message: 'Bad request', account_number: 'ACCT-SECRET-123' },
      headers: { 'x-request-id': 'req-42' },
    };

    it('logs failures at debug level with request id and server message, not the raw body', async () => {
      const lines: string[] = [];
      const record = (level: string) => (m: string) => { lines.push(`${level} ${m}`); };
      const client = new HttpClient(
        createMockConfig({ logger: { debug: record('debug'), info: record('info'), warn: record('warn'), error: record('error') } }),
        signer, resolver, retryPolicy, { tokenStore: new MemoryTokenStore() },
      );
      mockRequest.mockResolvedValueOnce(failure);

      await expect(client.request({ method: 'GET', path: '/test' })).rejects.toThrow(ApiError);

      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatch(/^debug Request failed: GET \/test -> 400 request-id:req-42 message:Bad request$/);
      expect(lines.join('\n')).not.toContain('ACCT-SECRET-123');
    });

    it('writes nothing to the console for a failed request with the default logger', async () => {
      const spies = (['log', 'debug', 'info', 'warn', 'error'] as const)
        .map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
      const defaultConfig = { ...createMockConfig() } as Partial<ResolvedConfig>;
      delete defaultConfig.logger;
      const client = new HttpClient(defaultConfig as ResolvedConfig, signer, resolver, retryPolicy, {
        tokenDir: path.join(os.tmpdir(), `webull-sdk-test-${randomUUID()}`),
      });
      mockRequest.mockResolvedValueOnce(failure);

      await expect(client.request({ method: 'GET', path: '/test' })).rejects.toThrow(ApiError);

      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
      for (const spy of spies) spy.mockRestore();
    });
  });

  describe('request - POST is never retried', () => {
    it('does not retry a POST that times out, even if the policy would allow it', async () => {
      const client = new HttpClient(createMockConfig({ timeout: 20 }), signer, resolver, retryPolicy);
      mockRequest.mockResolvedValueOnce({ hang: true });
      (retryPolicy.shouldRetry as ReturnType<typeof vi.fn>).mockReturnValue(true);

      await expect(client.request({ method: 'POST', path: '/trading/orders/place', body: { symbol: 'AAPL' } })).rejects.toThrow(NetworkError);

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(retryPolicy.shouldRetry).not.toHaveBeenCalled();
    });

    it('does not retry a POST that gets a retryable status (503)', async () => {
      mockRequest.mockResolvedValueOnce({ status: 503, data: { message: 'Service unavailable' } });
      (retryPolicy.shouldRetry as ReturnType<typeof vi.fn>).mockReturnValue(true);

      await expect(httpClient.request({ method: 'POST', path: '/trading/orders/place', body: { symbol: 'AAPL' } })).rejects.toThrow(ApiError);

      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('still retries a GET with the same failure', async () => {
      mockRequest.mockResolvedValueOnce({ status: 503, data: {} }).mockResolvedValueOnce({ data: { ok: true } });
      (retryPolicy.shouldRetry as ReturnType<typeof vi.fn>).mockReturnValueOnce(true);

      await expect(httpClient.request({ method: 'GET', path: '/test' })).resolves.toEqual({ ok: true });
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });
  });

  describe('request - retry logic', () => {
    const unavailable: ResponseSpec = { status: 503, data: { message: 'Service unavailable' } };

    it('retries on retryable errors when policy allows', async () => {
      mockRequest.mockResolvedValueOnce(unavailable).mockResolvedValueOnce({ data: { success: true } });
      (retryPolicy.shouldRetry as ReturnType<typeof vi.fn>).mockReturnValueOnce(true);

      await expect(httpClient.request({ method: 'GET', path: '/test' })).resolves.toEqual({ success: true });
      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(retryPolicy.getDelay).toHaveBeenCalledWith(0);
    });

    it('does not retry when policy says no', async () => {
      mockRequest.mockResolvedValueOnce({ status: 400, data: { message: 'Bad request' } });

      await expect(httpClient.request({ method: 'GET', path: '/test' })).rejects.toThrow(ApiError);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('throws last error when retries are exhausted', async () => {
      mockRequest.mockResolvedValue(unavailable);
      (retryPolicy.shouldRetry as ReturnType<typeof vi.fn>)
        .mockReturnValueOnce(true).mockReturnValueOnce(true).mockReturnValueOnce(false);

      await expect(httpClient.request({ method: 'GET', path: '/test' })).rejects.toThrow(ApiError);
      expect(mockFetch).toHaveBeenCalledTimes(3);
      expect(retryPolicy.getDelay).toHaveBeenCalledTimes(2);
    });

    it('re-signs request on each retry attempt', async () => {
      mockRequest.mockResolvedValueOnce({ status: 500, data: {} }).mockResolvedValueOnce({ data: {} });
      (retryPolicy.shouldRetry as ReturnType<typeof vi.fn>).mockReturnValueOnce(true);

      await httpClient.request({ method: 'GET', path: '/test' });
      expect(signer.sign).toHaveBeenCalledTimes(2);
    });

    it('sends exactly one GET when retries are disabled with maxAttempts: 0', async () => {
      const noRetry = createMockConfig({ retry: { ...createMockConfig().retry, maxAttempts: 0 } });
      const client = new HttpClient(noRetry, signer, resolver, new DefaultRetryPolicy(noRetry.retry));
      mockRequest.mockResolvedValue(unavailable);

      await expect(client.request({ method: 'GET', path: '/test' })).rejects.toThrow(ApiError);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });
  });

  describe('INVALID_TOKEN is never handled implicitly', () => {
    it('sends a 401 POST exactly once and starts no token flow', async () => {
      mockRequest.mockResolvedValue(INVALID_TOKEN_SPEC);
      (retryPolicy.shouldRetry as ReturnType<typeof vi.fn>).mockReturnValue(true);

      const error = await httpClient.request({ method: 'POST', path: '/trade/order/place', body: { symbol: 'AAPL' } })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).statusCode).toBe(401);
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(businessCalls()).toHaveLength(1);
    });

    it('does not call the token API for a 401 GET either', async () => {
      mockRequest.mockResolvedValue(INVALID_TOKEN_SPEC);

      await expect(httpClient.request({ method: 'GET', path: '/trade/account/list' })).rejects.toMatchObject({ statusCode: 401 });
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(lastCall().url).toBe('https://api.webull.com/trade/account/list');
    });

    it('logs a warning pointing to authenticate()', async () => {
      const warn = vi.fn();
      const client = new HttpClient(
        createMockConfig({ logger: { debug: vi.fn(), info: vi.fn(), warn, error: vi.fn() } }),
        signer, resolver, retryPolicy, { tokenStore: new MemoryTokenStore() },
      );
      mockRequest.mockResolvedValue(INVALID_TOKEN_SPEC);

      await expect(client.request({ method: 'GET', path: '/x' })).rejects.toThrow(ApiError);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('authenticate()'));
    });
  });

  describe('request - cancellation', () => {
    it('rejects with the abort reason without calling fetch when already aborted', async () => {
      const reason = new Error('stop');
      await expect(httpClient.request({ method: 'GET', path: '/x', signal: AbortSignal.abort(reason) })).rejects.toBe(reason);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('aborts an in-flight request and never retries it', async () => {
      mockRequest.mockResolvedValue({ hang: true });
      (retryPolicy.shouldRetry as ReturnType<typeof vi.fn>).mockReturnValue(true);
      const controller = new AbortController();
      const reason = new Error('user cancelled');

      const pending = httpClient.request({ method: 'GET', path: '/x', signal: controller.signal });
      await vi.waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));
      controller.abort(reason);

      await expect(pending).rejects.toBe(reason);
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(retryPolicy.shouldRetry).not.toHaveBeenCalled();
    });

    it('propagates the signal to fetch', async () => {
      mockRequest.mockResolvedValue({ hang: true });
      const controller = new AbortController();
      const pending = httpClient.request({ method: 'GET', path: '/x', signal: controller.signal });
      await vi.waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));
      const fetchSignal = mockFetch.mock.calls[0]![1].signal!;
      expect(fetchSignal.aborted).toBe(false);
      controller.abort();
      await expect(pending).rejects.toBeDefined();
      expect(fetchSignal.aborted).toBe(true);
    });

    it('aborts during the retry wait', async () => {
      mockRequest.mockResolvedValue({ status: 503, data: {} });
      (retryPolicy.shouldRetry as ReturnType<typeof vi.fn>).mockReturnValue(true);
      (retryPolicy.getDelay as ReturnType<typeof vi.fn>).mockReturnValue(60_000);
      const controller = new AbortController();
      const reason = new Error('stop waiting');

      const pending = httpClient.request({ method: 'GET', path: '/x', signal: controller.signal });
      await vi.waitFor(() => expect(retryPolicy.getDelay).toHaveBeenCalled());
      controller.abort(reason);

      await expect(pending).rejects.toBe(reason);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });
  });
});

describe('HttpClient signed byte parity', () => {
  beforeEach(() => {
    mockRequest.mockReset();
    mockFetch.mockClear();
  });

  it.each([
    ['GET with query', { method: 'GET' as const, path: '/data/bars', query: { symbols: 'AAPL,TSLA', q: 'a b', n: 3 } }],
    ['POST with body', { method: 'POST' as const, path: '/trade/order/place', query: { account_id: 'A1' }, body: { clientOrderId: 'c-1', note: 'é & "q"' } }],
  ])('the signature verifies against the bytes on the wire (%s)', async (_name, options) => {
    const config = createMockConfig({ appKey: 'AK', appSecret: 'SECRET' });
    const client = new HttpClient(config, new DefaultSigner('AK', 'SECRET'), createMockEndpointResolver(), createMockRetryPolicy(), {
      tokenStore: new MemoryTokenStore(),
    });
    mockRequest.mockResolvedValueOnce({ data: {} });

    await client.request(options);

    const call = lastCall();
    const url = new URL(call.url);
    const queryParams = Object.fromEntries(url.searchParams.entries());
    const recomputed = composeSignature({
      appKey: 'AK',
      appSecret: 'SECRET',
      uri: url.pathname,
      host: url.host,
      queryParams: Object.keys(queryParams).length > 0 ? queryParams : undefined,
      body: call.data,
      algorithm: 'HMAC-SHA256',
      nonce: call.headers['x-signature-nonce'],
      timestamp: call.headers['x-timestamp'],
    });
    expect(call.headers['x-signature']).toBe(recomputed.signature);
  });
});

describe('HttpClient token initialization and client source', () => {
  function build(overrides?: Partial<ResolvedConfig>) {
    const cfg = createMockConfig(overrides);
    const resolver = createMockEndpointResolver();
    const client = new HttpClient(cfg, createMockSigner(), resolver, createMockRetryPolicy(), {
      tokenStore: new MemoryTokenStore(),
    });
    return { client, resolver };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mockRequest.mockReset();
  });

  it('initializeToken resolves the api host through the endpoint resolver', async () => {
    const { client, resolver } = build();
    mockRequest.mockResolvedValue({ data: { tokenCheckEnabled: false } });
    await client.initializeToken();
    expect(resolver.resolve).toHaveBeenCalledWith('us', 'api');
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(lastCall().url).toBe('https://api.webull.com/openapi/config');
  });

  it('initializeToken prefers a configured endpoint override', async () => {
    const { client, resolver } = build({ endpoints: { api: 'custom.example.com' } });
    mockRequest.mockResolvedValue({ data: { tokenCheckEnabled: false } });
    await client.initializeToken('api');
    expect(resolver.resolve).not.toHaveBeenCalled();
    expect(lastCall().url).toBe('https://custom.example.com/openapi/config');
  });

  it('initializeToken surfaces the real token creation error (e.g. 417)', async () => {
    const { client } = build();
    mockRequest
      .mockResolvedValueOnce({ data: { token_check_enabled: true } })
      .mockResolvedValueOnce({
        status: 417,
        data: { error_code: '2FA_VERIFY_FAILED', message: 'start 2FA verification failed.' },
        headers: { 'x-request-id': 'req-2fa' },
      });

    await expect(client.initializeToken()).rejects.toMatchObject({
      statusCode: 417, serverMessage: 'start 2FA verification failed.', requestId: 'req-2fa',
    });
  });

  it('initializeToken aborts the verification wait', async () => {
    const { client } = build();
    mockRequest
      .mockResolvedValueOnce({ data: { token_check_enabled: true } })
      .mockResolvedValue({ data: { token: 't', expires: 1, status: 'PENDING' } });
    const controller = new AbortController();
    const reason = new Error('give up');

    const pending = client.initializeToken('api', controller.signal);
    await vi.waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(3)); // config, create, first check
    controller.abort(reason);

    await expect(pending).rejects.toBe(reason);
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it('sends the client source from the environment when set', async () => {
    vi.stubEnv('WEBULL_CLIENT_SOURCE', '  my-app  ');
    const { client } = build();
    mockRequest.mockResolvedValue({ data: {} });
    await client.request({ method: 'GET', path: '/x' });
    expect(Object.values(lastCall().headers)).toContain('my-app');
    vi.unstubAllEnvs();
  });
});

describe('sleep', () => {
  it('resolves after the specified delay', async () => {
    vi.useFakeTimers();
    const promise = sleep(1000);
    vi.advanceTimersByTime(1000);
    await promise;
    vi.useRealTimers();
  });

  it('resolves immediately for 0ms delay', async () => {
    vi.useFakeTimers();
    const promise = sleep(0);
    vi.advanceTimersByTime(0);
    await promise;
    vi.useRealTimers();
  });
});
