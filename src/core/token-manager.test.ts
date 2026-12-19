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

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

/**
 * Response spec returned by `mockRequest`; the injected fetch converts it to
 * a real `Response`. Calls are recorded as { method, url, headers, data }.
 */
const mockRequest = vi.fn();
const mockFetch = vi.fn(async (url: string, init: RequestInit) => {
  const spec = (await mockRequest({ method: init.method, url, headers: init.headers, data: init.body })) as
    { status?: number; data?: unknown; headers?: Record<string, string> };
  const body = spec.data === undefined ? '' : JSON.stringify(spec.data);
  return new Response(body, { status: spec.status ?? 200, headers: spec.headers });
});

import { TokenManager } from './token-manager';
import type { ResolvedConfig } from '../config';
import type { ISigner } from '../types/common';
import type { Logger } from './logger';

const HOST = 'api.example.com';

function createSigner(): ISigner {
  return {
    sign: vi.fn(() => ({ headers: { 'x-signature': 'sig', 'x-timestamp': 't', 'x-signature-nonce': 'n' } })),
  } as unknown as ISigner;
}

/** Every line written by the SDK, at every level, as "<level> <message>". */
const logLines: string[] = [];

/** Logger that records every level, so log assertions also cover debug output. */
const capturingLogger: Logger = {
  debug: (m) => logLines.push(`debug ${m}`),
  info: (m) => logLines.push(`info ${m}`),
  warn: (m) => logLines.push(`warn ${m}`),
  error: (m) => logLines.push(`error ${m}`),
};

function createConfig(): ResolvedConfig {
  return { appKey: 'app-key-0123456789', timeout: 1000, logger: capturingLogger, fetch: mockFetch } as unknown as ResolvedConfig;
}

function sentBodies(apiPath: string): Array<Record<string, unknown>> {
  return mockRequest.mock.calls
    .map((c) => c[0] as { url: string; data?: string })
    .filter((c) => c.url.endsWith(apiPath))
    .map((c) => JSON.parse(c.data ?? '{}') as Record<string, unknown>);
}

describe('TokenManager', () => {
  let dir: string;
  let tokenFile: string;

  beforeEach(() => {
    for (const method of ['log', 'debug', 'info', 'warn', 'error'] as const) {
      vi.spyOn(console, method).mockImplementation(() => undefined);
    }
    logLines.length = 0;
    mockRequest.mockReset();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'webull-token-'));
    tokenFile = path.join(dir, 'token.txt');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function createManager(tokenCheckDurationSeconds = 10, tokenCheckIntervalSeconds = 5): TokenManager {
    return new TokenManager(createConfig(), createSigner(), {
      tokenDir: dir,
      tokenCheckDurationSeconds,
      tokenCheckIntervalSeconds,
    });
  }

  it('passes the locally cached token to create_token and does not call check first', async () => {
    fs.writeFileSync(tokenFile, 'local-token\n123\nPENDING\n');
    mockRequest.mockResolvedValueOnce({ status: 200, data: { token: 'local-token', expires: 999, status: 'NORMAL' } });

    const manager = createManager();
    await expect(manager.acquireToken(HOST)).resolves.toBe('local-token');

    expect(sentBodies('/auth/tokens/create')).toEqual([{ token: 'local-token' }]);
    expect(sentBodies('/auth/tokens/check')).toEqual([]);
  });

  it('sends an empty create_token body when there is no local token', async () => {
    mockRequest.mockResolvedValueOnce({ status: 200, data: { token: 't1', expires: 1, status: 'NORMAL' } });

    await createManager().acquireToken(HOST);

    expect(sentBodies('/auth/tokens/create')).toEqual([{}]);
  });

  // Credentials must never reach the logs in clear text. The token travels in
  // the request body of create_token (cached token) and check_token (polling),
  // so the body must not be logged. The capturing logger records debug output
  // too, so these checks cover every log line the SDK can produce.
  function allLogOutput(): string {
    return logLines.join('\n');
  }

  it('does not write the full token to the logs (cached token + check_token polling)', async () => {
    const token = 'LONG-TOKEN-0123456789-ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    fs.writeFileSync(tokenFile, `${token}\n123\nPENDING\n`);
    mockRequest
      .mockResolvedValueOnce({ status: 200, data: { token, expires: 1, status: 'PENDING' } })
      .mockResolvedValueOnce({ status: 200, data: { token, expires: 2, status: 'NORMAL' } });

    await createManager().acquireToken(HOST);

    // The token really is sent in the request bodies, and the token is logged
    // (masked), so the check below is meaningful.
    expect(sentBodies('/auth/tokens/create')).toEqual([{ token }]);
    expect(sentBodies('/auth/tokens/check')).toEqual([{ token }]);
    expect(allLogOutput()).toContain('token:LONG-T***');

    expect(allLogOutput()).not.toContain(token);
    // Token masking keeps only the first 6 characters, never the end.
    expect(allLogOutput()).not.toContain(token.slice(-6));
  });

  it('masks the app key as first 4 + *** + last 4', async () => {
    mockRequest.mockResolvedValueOnce({ status: 200, data: { token: 't1', expires: 1, status: 'NORMAL' } });

    await createManager().acquireToken(HOST);

    expect(allLogOutput()).toContain('app_key:app-***6789');
    expect(allLogOutput()).not.toContain('app-key-0123456789');
  });

  it.each([
    ['create_token', [{ token: 'FULL-SECRET-TOKEN-0123456789ABCDEFGHIJ', status: 'PENDING' }]],
    ['check_token', [
      { token: 'FULL-SECRET-TOKEN-0123456789ABCDEFGHIJ', expires: 1, status: 'PENDING' },
      { token: 'FULL-SECRET-TOKEN-0123456789ABCDEFGHIJ', status: 'PENDING' },
    ]],
  ])('does not put the token into the error message when %s is missing fields', async (_api, responses) => {
    for (const data of responses) {
      mockRequest.mockResolvedValueOnce({ status: 200, data });
    }

    const error = await createManager().acquireToken(HOST).catch((e: Error) => e);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain('missing expires');
    expect((error as Error).message).not.toContain('FULL-SECRET-TOKEN');
  });

  it('shows the 2FA prompt as a warning, once, while waiting for verification', async () => {
    vi.useFakeTimers();
    mockRequest
      .mockResolvedValueOnce({ status: 200, data: { token: 't1', expires: 1, status: 'PENDING' } })
      .mockResolvedValueOnce({ status: 200, data: { token: 't1', expires: 1, status: 'PENDING' } })
      .mockResolvedValueOnce({ status: 200, data: { token: 't1', expires: 2, status: 'NORMAL' } });

    const promise = createManager().acquireToken(HOST);
    await vi.advanceTimersByTimeAsync(5000);
    await promise;

    const warnings = logLines.filter((l) => l.startsWith('warn '));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('Please approve the request in the Webull App');
  });

  it('writes nothing to the console by default when the token is already verified', async () => {
    mockRequest.mockResolvedValueOnce({ status: 200, data: { token: 't1', expires: 1, status: 'NORMAL' } });
    const config = { appKey: 'app-key-0123456789', timeout: 1000, fetch: mockFetch } as unknown as ResolvedConfig;

    await new TokenManager(config, createSigner(), { tokenDir: dir }).acquireToken(HOST);

    for (const method of ['log', 'debug', 'info', 'warn', 'error'] as const) {
      expect(vi.mocked(console[method])).not.toHaveBeenCalled();
    }
  });

  it('does not write the full request signature to the logs', async () => {
    const signature = 'SIGNATURE-0123456789-ABCDEFGHIJKLMNOPQRSTUVWXYZ=';
    const signer = {
      sign: vi.fn(() => ({
        headers: { 'x-signature': signature, 'x-timestamp': 't', 'x-signature-nonce': 'n' },
      })),
    } as unknown as ISigner;
    mockRequest.mockResolvedValueOnce({ status: 200, data: { token: 't1', expires: 1, status: 'NORMAL' } });

    await new TokenManager(createConfig(), signer, { tokenDir: dir }).acquireToken(HOST);

    expect(allLogOutput()).not.toContain(signature);
  });

  it('does not attach an unverified token to requests while polling', async () => {
    vi.useFakeTimers();
    mockRequest
      .mockResolvedValueOnce({ status: 200, data: { token: 't1', expires: 1, status: 'PENDING' } })
      .mockResolvedValueOnce({ status: 200, data: { token: 't1', expires: 1, status: 'PENDING' } })
      .mockResolvedValueOnce({ status: 200, data: { token: 't1', expires: 2, status: 'NORMAL' } });

    const manager = createManager();
    const promise = manager.acquireToken(HOST);

    // create_token (PENDING) and the first check_token (PENDING) have run.
    await vi.advanceTimersByTimeAsync(4999);
    expect(manager.getToken()).toBeNull();

    // Second check_token after the interval reports NORMAL.
    await vi.advanceTimersByTimeAsync(1);
    await expect(promise).resolves.toBe('t1');
    expect(manager.getToken()).toBe('t1');
    expect(fs.readFileSync(tokenFile, 'utf8')).toBe('t1\n2\nNORMAL');
  });

  it('runs the first check_token immediately without sleeping', async () => {
    vi.useFakeTimers();
    mockRequest
      .mockResolvedValueOnce({ status: 200, data: { token: 't1', expires: 1, status: 'PENDING' } })
      .mockResolvedValueOnce({ status: 200, data: { token: 't1', expires: 2, status: 'NORMAL' } });

    const promise = createManager().acquireToken(HOST);
    await vi.advanceTimersByTimeAsync(0);

    await expect(promise).resolves.toBe('t1');
    expect(sentBodies('/auth/tokens/check')).toEqual([{ token: 't1' }]);
  });

  it('persists the pending token on timeout so the next run continues the same session', async () => {
    vi.useFakeTimers();
    mockRequest.mockResolvedValue({ status: 200, data: { token: 't1', expires: 7, status: 'PENDING' } });

    const manager = createManager(10, 5);
    const promise = manager.acquireToken(HOST);
    const assertion = expect(promise).rejects.toThrow(/timed out/);
    await vi.advanceTimersByTimeAsync(20000);
    await assertion;

    expect(manager.getToken()).toBeNull();
    expect(fs.readFileSync(tokenFile, 'utf8')).toBe('t1\n7\nPENDING');

    // A new manager (next run) must pass the pending token to create_token.
    const next = createManager();
    mockRequest.mockReset();
    mockRequest.mockResolvedValueOnce({ status: 200, data: { token: 't1', expires: 8, status: 'NORMAL' } });
    await next.acquireToken(HOST);
    expect(sentBodies('/auth/tokens/create')).toEqual([{ token: 't1' }]);
  });

  it('throws when check_token reports INVALID or EXPIRED', async () => {
    mockRequest
      .mockResolvedValueOnce({ status: 200, data: { token: 't1', expires: 1, status: 'PENDING' } })
      .mockResolvedValueOnce({ status: 200, data: { token: 't1', expires: 1, status: 'EXPIRED' } });

    await expect(createManager().acquireToken(HOST)).rejects.toThrow(/Status: EXPIRED/);
  });

  it('throws when create_token returns no token or status', async () => {
    mockRequest.mockResolvedValueOnce({ status: 200, data: { token: 't1' } });
    await expect(createManager().acquireToken(HOST)).rejects.toThrow(/Failed to create token/);
  });

  it('shares one in-flight acquisition and propagates its failure to all callers', async () => {
    mockRequest.mockResolvedValueOnce({ status: 200, data: {} });

    const manager = createManager();
    const a = manager.acquireToken(HOST);
    const b = manager.acquireToken(HOST);

    await expect(a).rejects.toThrow(/Failed to create token/);
    await expect(b).rejects.toThrow(/Failed to create token/);
    expect(sentBodies('/auth/tokens/create')).toHaveLength(1);
  });

  it('throws when check_token returns a response with missing fields', async () => {
    mockRequest
      .mockResolvedValueOnce({ status: 200, data: { token: 't1', expires: 1, status: 'PENDING' } })
      .mockResolvedValueOnce({ status: 200, data: { token: 't1', status: 'NORMAL' } });

    await expect(createManager().acquireToken(HOST)).rejects.toThrow(/Failed to check token/);
  });

  it('loads the local token as-is without status or expiry checks', () => {
    fs.writeFileSync(tokenFile, 'local\n1\nPENDING\n');
    expect(createManager().getToken()).toBe('local');
  });
});
