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
 * Modified in this fork: new file. Redirect handling of the fetch transport.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';

import { resolveFetch, sendRequest } from './transport';
import { NetworkError } from './errors';
import { TokenManager, MemoryTokenStore } from './token-manager';
import { createConsoleLogger } from './logger';
import type { ResolvedConfig } from '../config';
import type { ISigner } from '../types/common';

const SIGNED_HEADERS = {
  'x-app-key': 'AK',
  'x-signature': 'SIG',
  'x-signature-nonce': 'N',
  'x-timestamp': 'T',
  'x-access-token': 'TOKEN',
};

interface Seen { method: string; url: string; headers: http.IncomingHttpHeaders }

describe('sendRequest never follows redirects', () => {
  let server: http.Server;
  let base: string;
  const seen: Seen[] = [];

  beforeEach(async () => {
    seen.length = 0;
    server = http.createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        seen.push({ method: req.method!, url: req.url!, headers: req.headers });
        const m = /^\/start\/(\d{3})$/.exec(req.url!);
        if (m) {
          res.writeHead(Number(m[1]), { Location: '/next', 'x-request-id': 'rid-3xx' });
          res.end('{"message":"moved"}');
        } else {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end('{"ok":true}');
        }
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  it.each([307, 308])('POST + %i: sent exactly once, 3xx returned, nothing forwarded', async (status) => {
    const response = await sendRequest(resolveFetch(), {
      method: 'POST',
      url: `${base}/start/${status}`,
      headers: { ...SIGNED_HEADERS, 'Content-Type': 'application/json' },
      body: '{"order":1}',
      timeoutMs: 5000,
    });

    expect(response.status).toBe(status);
    expect(response.headers.get('location')).toBe('/next');
    expect(response.headers.get('x-request-id')).toBe('rid-3xx');
    expect(response.data).toEqual({ message: 'moved' });
    expect(seen.map((s) => `${s.method} ${s.url}`)).toEqual([`POST /start/${status}`]);
  });

  it.each([301, 302, 303, 307, 308])('GET + %i is not followed either', async (status) => {
    const response = await sendRequest(resolveFetch(), {
      method: 'GET', url: `${base}/start/${status}`, headers: SIGNED_HEADERS, timeoutMs: 5000,
    });
    expect(response.status).toBe(status);
    expect(seen).toHaveLength(1);
  });

  it('a token API POST that is redirected is sent once and surfaces the 3xx as ApiError', async () => {
    const config = {
      appKey: 'AK', timeout: 5000, accessToken: '', logger: createConsoleLogger('silent'), fetch: resolveFetch(),
    } as unknown as ResolvedConfig;
    const signer = { sign: () => ({ signature: 'SIG', headers: SIGNED_HEADERS }) } as unknown as ISigner;
    // Route token create to the redirecting path via a fetch that rewrites the URL.
    const fetch = (url: string, init: RequestInit) =>
      globalThis.fetch(url.replace(/^https:\/\/[^/]+\/auth\/tokens\/create$/, `${base}/start/307`), init);
    const m = new TokenManager({ ...config, fetch }, signer, { tokenStore: new MemoryTokenStore() });

    await expect(m.acquireToken('api.example.com')).rejects.toMatchObject({ statusCode: 307, requestId: 'rid-3xx' });
    expect(seen.map((s) => `${s.method} ${s.url}`)).toEqual(['POST /start/307']);
  });
});

describe('injected fetch contract', () => {
  it("passes redirect: 'manual' to the injected fetch", async () => {
    const fetch = vi.fn(async () => new Response('{}'));
    await sendRequest(fetch, { method: 'POST', url: 'https://x.example/p', headers: {}, body: '{}', timeoutMs: 1000 });
    expect(fetch).toHaveBeenCalledWith('https://x.example/p', expect.objectContaining({ redirect: 'manual' }));
  });

  it('rejects a response from a fetch that followed a redirect anyway', async () => {
    const followed = new Response('{"ok":true}', { status: 200 });
    Object.defineProperty(followed, 'redirected', { value: true });
    Object.defineProperty(followed, 'url', { value: 'https://x.example/next' });
    const fetch = vi.fn(async () => followed);

    const error = await sendRequest(fetch, { method: 'POST', url: 'https://x.example/p', headers: {}, body: '{}', timeoutMs: 1000 })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(NetworkError);
    expect((error as Error).message).toMatch(/followed a redirect from https:\/\/x\.example\/p to https:\/\/x\.example\/next/);
  });
});
