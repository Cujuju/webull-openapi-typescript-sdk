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

import { MemoryTokenStore, TokenManager } from './token-manager';
import type { StoredToken, TokenStore } from './token-manager';
import { ApiError, AuthenticationError } from './errors';
import type { ResolvedConfig } from '../config';
import type { ISigner } from '../types/common';
import type { Logger } from './logger';

const HOST = 'api.example.com';

const logLines: string[] = [];
const logger: Logger = {
  debug: (m) => logLines.push(`debug ${m}`),
  info: (m) => logLines.push(`info ${m}`),
  warn: (m) => logLines.push(`warn ${m}`),
  error: (m) => logLines.push(`error ${m}`),
};

function createSigner(): ISigner {
  return { sign: vi.fn(() => ({ headers: { 'x-signature': 'sig' } })) } as unknown as ISigner;
}

function createConfig(extra: Partial<ResolvedConfig> = {}): ResolvedConfig {
  return { appKey: 'app-key-0123456789', timeout: 1000, logger, accessToken: '', fetch: mockFetch, ...extra } as ResolvedConfig;
}

describe('TokenManager (configuration, discovery and error paths)', () => {
  let dir: string;
  let tokenFile: string;

  const manager = (config = createConfig(), tokenConfig = {}): TokenManager =>
    new TokenManager(config, createSigner(), { tokenDir: dir, ...tokenConfig });

  beforeEach(() => {
    logLines.length = 0;
    mockRequest.mockReset();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'webull-token-extra-'));
    tokenFile = path.join(dir, 'token.txt');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  describe('token source', () => {
    it('prefers the configured access token over the cached one', () => {
      fs.writeFileSync(tokenFile, 'cached\n1\nNORMAL');
      expect(manager(createConfig({ accessToken: 'static-token' })).getToken()).toBe('static-token');
    });

    it('reads the token directory from the environment when none is configured', () => {
      vi.stubEnv('WEBULL_OPENAPI_TOKEN_DIR', dir);
      fs.writeFileSync(tokenFile, 'env-token\n1\nNORMAL');
      expect(new TokenManager(createConfig(), createSigner()).getToken()).toBe('env-token');
    });

    it('loads a token file that has only the token line', () => {
      fs.writeFileSync(tokenFile, 'only-token');
      expect(manager().getToken()).toBe('only-token');
    });

    it('ignores an empty token file and a missing one', () => {
      fs.writeFileSync(tokenFile, '   \n');
      expect(manager().getToken()).toBeNull();
      fs.rmSync(tokenFile);
      expect(manager().getToken()).toBeNull();
    });

    it('ignores a token path that cannot be read', () => {
      fs.mkdirSync(tokenFile);
      expect(manager().getToken()).toBeNull();
    });

    it('reports whether automatic token handling is on', () => {
      expect(manager().isAutoTokenEnabled()).toBe(true);
      expect(manager(createConfig(), { autoToken: false }).isAutoTokenEnabled()).toBe(false);
    });

    it('invalidate() forgets the token and removes the file', () => {
      fs.writeFileSync(tokenFile, 't\n1\nNORMAL');
      const m = manager();
      m.invalidate();
      expect(m.getToken()).toBeNull();
      expect(fs.existsSync(tokenFile)).toBe(false);
      m.invalidate();
    });
  });

  describe('isTokenCheckEnabled', () => {
    it.each([
      ['camelCase', { tokenCheckEnabled: true }, true],
      ['snake_case', { token_check_enabled: true }, true],
      ['disabled', { tokenCheckEnabled: false }, false],
      ['missing', {}, false],
    ])('reads the %s flag', async (_name, data, expected) => {
      mockRequest.mockResolvedValueOnce({ status: 200, data });
      expect(await manager().isTokenCheckEnabled(HOST)).toBe(expected);
    });

    it('caches the answer per host', async () => {
      mockRequest.mockResolvedValue({ status: 200, data: { tokenCheckEnabled: true } });
      const m = manager();
      await m.isTokenCheckEnabled(HOST);
      await m.isTokenCheckEnabled(HOST);
      expect(mockRequest).toHaveBeenCalledTimes(1);
      await m.isTokenCheckEnabled('other.example.com');
      expect(mockRequest).toHaveBeenCalledTimes(2);
    });

    it('assumes disabled and warns when the config call fails', async () => {
      mockRequest.mockRejectedValueOnce(new Error('network down'));
      expect(await manager().isTokenCheckEnabled(HOST)).toBe(false);
      expect(logLines.some((l) => l.startsWith('warn') && l.includes('assuming token check is disabled'))).toBe(true);
    });

    it('handles a non-Error failure', async () => {
      mockRequest.mockRejectedValueOnce('weird');
      expect(await manager().isTokenCheckEnabled(HOST)).toBe(false);
    });

    it('treats an empty response body as disabled', async () => {
      mockRequest.mockResolvedValueOnce({ status: 200, data: undefined });
      expect(await manager().isTokenCheckEnabled(HOST)).toBe(false);
    });
  });

  describe('initialize', () => {
    it('does nothing when automatic tokens are off', async () => {
      await manager(createConfig(), { autoToken: false }).initialize(HOST);
      expect(mockRequest).not.toHaveBeenCalled();
    });

    it('does nothing when a static access token is configured', async () => {
      await manager(createConfig({ accessToken: 'static' })).initialize(HOST);
      expect(mockRequest).not.toHaveBeenCalled();
    });

    it('does not create a token when the app key does not need 2FA', async () => {
      mockRequest.mockResolvedValueOnce({ status: 200, data: { tokenCheckEnabled: false } });
      await manager().initialize(HOST);
      expect(mockRequest).toHaveBeenCalledTimes(1);
    });

    it('creates a token when 2FA is required', async () => {
      mockRequest
        .mockResolvedValueOnce({ status: 200, data: { tokenCheckEnabled: true } })
        .mockResolvedValueOnce({ status: 200, data: { token: 't1', expires: 5, status: 'NORMAL' } });
      const m = manager();
      await m.initialize(HOST);
      expect(m.getToken()).toBe('t1');
      expect(fs.readFileSync(tokenFile, 'utf8')).toBe('t1\n5\nNORMAL');
    });
  });

  describe('token API errors', () => {
    it('surfaces an HTTP error as an ApiError with the server message', async () => {
      mockRequest.mockResolvedValueOnce({
        status: 417, data: { message: '2FA verify failed' }, headers: { 'x-request-id': 'rq1' },
      });
      const error = await manager().acquireToken(HOST).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).statusCode).toBe(417);
      expect((error as ApiError).requestId).toBe('rq1');
    });

    it('wraps a transport failure as an AuthenticationError', async () => {
      mockRequest.mockRejectedValueOnce(new Error('no status'));
      await expect(manager().acquireToken(HOST)).rejects.toBeInstanceOf(AuthenticationError);
    });

    it('wraps a plain network failure', async () => {
      mockRequest.mockRejectedValueOnce(new Error('ECONNRESET'));
      await expect(manager().acquireToken(HOST)).rejects.toThrow(/failed: Network error: ECONNRESET/);
    });

    it('wraps a non-Error rejection', async () => {
      mockRequest.mockRejectedValueOnce('boom');
      await expect(manager().acquireToken(HOST)).rejects.toThrow(/failed: Network error: boom/);
    });

    it('treats an empty create response as a failure', async () => {
      mockRequest.mockResolvedValueOnce({ status: 200, data: undefined });
      await expect(manager().acquireToken(HOST)).rejects.toThrow(/Failed to create token/);
    });
  });

  describe('verification polling', () => {
    it('keeps polling while the token is pending and succeeds once it is verified', async () => {
      vi.useFakeTimers();
      try {
        mockRequest
          .mockResolvedValueOnce({ status: 200, data: { token: 't1', expires: 5, status: 'PENDING' } })
          .mockResolvedValueOnce({ status: 200, data: { token: 't1', expires: 5, status: 'PENDING' } })
          .mockResolvedValueOnce({ status: 200, data: { token: 't1', expires: 5, status: 'NORMAL' } });
        const m = manager(createConfig(), { tokenCheckDurationSeconds: 60, tokenCheckIntervalSeconds: 1 });
        const pending = m.acquireToken(HOST);
        await vi.advanceTimersByTimeAsync(2000);
        await expect(pending).resolves.toBe('t1');
        expect(m.getToken()).toBe('t1');
      } finally {
        vi.useRealTimers();
      }
    });

    it('times out when the token is never verified', async () => {
      vi.useFakeTimers();
      try {
        mockRequest.mockResolvedValue({ status: 200, data: { token: 't1', expires: 5, status: 'PENDING' } });
        const m = manager(createConfig(), { tokenCheckDurationSeconds: 2, tokenCheckIntervalSeconds: 1 });
        const pending = m.acquireToken(HOST).catch((e: unknown) => e);
        await vi.advanceTimersByTimeAsync(5000);
        const error = await pending;
        expect(error).toBeInstanceOf(AuthenticationError);
        expect((error as Error).message).toContain('timed out after 2s');
        expect(fs.readFileSync(tokenFile, 'utf8').startsWith('t1\n')).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('injected token store', () => {
    it('isolates tokens per store and never touches the token directory', async () => {
      const a = new MemoryTokenStore();
      const b = new MemoryTokenStore({ token: 'b-token', expires: 1, status: 'NORMAL' });
      mockRequest.mockResolvedValueOnce({ status: 200, data: { token: 'a-token', expires: 9, status: 'NORMAL' } });

      const ma = manager(createConfig(), { tokenStore: a });
      const mb = manager(createConfig(), { tokenStore: b });
      await ma.acquireToken(HOST);

      expect(ma.getToken()).toBe('a-token');
      expect(a.load()).toEqual({ token: 'a-token', expires: 9, status: 'NORMAL' });
      expect(mb.getToken()).toBe('b-token');
      expect(fs.existsSync(tokenFile)).toBe(false);
    });

    it('loads from an async store before the token flow', async () => {
      const store: TokenStore = {
        load: async () => ({ token: 'async', expires: 1, status: 'PENDING' }),
        save: vi.fn(),
        clear: vi.fn(),
      };
      const m = manager(createConfig(), { tokenStore: store });
      await m.ensureLoaded();
      expect(m.getToken()).toBe('async');
    });

    it('logs and continues when the store fails', async () => {
      const saved: StoredToken[] = [];
      const store: TokenStore = {
        load: () => { throw new Error('load broke'); },
        save: async (t) => { saved.push(t); throw new Error('save broke'); },
        clear: () => Promise.reject(new Error('clear broke')),
      };
      mockRequest.mockResolvedValueOnce({ status: 200, data: { token: 't1', expires: 2, status: 'NORMAL' } });

      const m = manager(createConfig(), { tokenStore: store });
      await expect(m.acquireToken(HOST)).resolves.toBe('t1');
      m.invalidate();
      await new Promise((r) => setTimeout(r, 0));

      expect(saved).toEqual([{ token: 't1', expires: 2, status: 'NORMAL' }]);
      for (const op of ['load broke', 'save broke', 'clear broke']) {
        expect(logLines.some((l) => l.startsWith('warn') && l.includes(op))).toBe(true);
      }
    });

    it('logs when an async load rejects', async () => {
      const store: TokenStore = { load: () => Promise.reject(new Error('async load broke')), save: vi.fn(), clear: vi.fn() };
      const m = manager(createConfig(), { tokenStore: store });
      await m.ensureLoaded();
      expect(m.getToken()).toBeNull();
      expect(logLines.some((l) => l.includes('async load broke'))).toBe(true);
    });
  });

  describe('cancellation', () => {
    it('propagates an abort from the config lookup instead of caching "disabled"', async () => {
      const reason = new Error('stop');
      const m = manager();
      await expect(m.isTokenCheckEnabled(HOST, AbortSignal.abort(reason))).rejects.toBe(reason);
      mockRequest.mockResolvedValueOnce({ status: 200, data: { tokenCheckEnabled: true } });
      await expect(m.isTokenCheckEnabled(HOST)).resolves.toBe(true);
    });

    it('a second caller can abandon a shared acquisition without cancelling it', async () => {
      let release: (v: unknown) => void = () => undefined;
      mockRequest.mockReturnValueOnce(new Promise((r) => { release = r; }));
      const m = manager();
      const first = m.acquireToken(HOST);
      const controller = new AbortController();
      const second = m.acquireToken(HOST, controller.signal);
      controller.abort(new Error('second gave up'));
      await expect(second).rejects.toThrow('second gave up');
      release({ status: 200, data: { token: 't1', expires: 1, status: 'NORMAL' } });
      await expect(first).resolves.toBe('t1');
    });
  });
});
