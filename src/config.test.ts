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
 * Modified in this fork: fetch resolution tests.
 */

import { describe, it, expect, vi } from 'vitest';
import { validateConfig, resolveConfig, ResolvedConfig } from './config';
import { ValidationError } from './core/errors';
import type { SdkConfig } from './types/common';

/**
 * Unit tests for configuration validation and resolution.
 *
 * Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5
 */
describe('config', () => {
  // ─── Valid Configuration Baseline ────────────────────────────────────────

  const validConfig: SdkConfig = {
    appKey: 'test-app-key',
    appSecret: 'test-app-secret',
    region: 'us',
  };

  // ─── validateConfig ──────────────────────────────────────────────────────

  describe('validateConfig', () => {
    it('should pass for a valid minimal configuration', () => {
      expect(() => validateConfig(validConfig)).not.toThrow();
    });

    it('should pass for a valid configuration with all optional fields', () => {
      const fullConfig: SdkConfig = {
        ...validConfig,
        accessToken: 'token-123',
        timeout: 30000,
        endpoints: { api: 'custom.api.com' },
        retry: { maxAttempts: 5, backoff: 'fixed', baseDelay: 2000 },
      };
      expect(() => validateConfig(fullConfig)).not.toThrow();
    });

    // ─── Missing Required Fields ─────────────────────────────────────────

    it('should throw ValidationError when appKey is missing', () => {
      const config = { ...validConfig, appKey: '' };
      expect(() => validateConfig(config)).toThrow(ValidationError);
      expect(() => validateConfig(config)).toThrow(/appKey/);
    });

    it('should throw ValidationError when appSecret is missing', () => {
      const config = { ...validConfig, appSecret: '' };
      expect(() => validateConfig(config)).toThrow(ValidationError);
      expect(() => validateConfig(config)).toThrow(/appSecret/);
    });

    it('should throw ValidationError when region is missing', () => {
      const config = { ...validConfig, region: '' as any };
      expect(() => validateConfig(config)).toThrow(ValidationError);
      expect(() => validateConfig(config)).toThrow(/region/);
    });

    it('should throw ValidationError listing all missing fields when multiple are empty', () => {
      const config = { appKey: '', appSecret: '', region: '' as any };
      expect(() => validateConfig(config)).toThrow(ValidationError);
      expect(() => validateConfig(config)).toThrow(/appKey/);
      expect(() => validateConfig(config)).toThrow(/appSecret/);
      expect(() => validateConfig(config)).toThrow(/region/);
    });

    it('should throw ValidationError for whitespace-only appKey', () => {
      const config = { ...validConfig, appKey: '   ' };
      expect(() => validateConfig(config)).toThrow(ValidationError);
      expect(() => validateConfig(config)).toThrow(/appKey/);
    });

    it('should throw ValidationError for whitespace-only appSecret', () => {
      const config = { ...validConfig, appSecret: '   ' };
      expect(() => validateConfig(config)).toThrow(ValidationError);
      expect(() => validateConfig(config)).toThrow(/appSecret/);
    });

    // ─── Invalid Region ──────────────────────────────────────────────────

    it('should throw ValidationError for an invalid region', () => {
      const config = { ...validConfig, region: 'xx' as any };
      expect(() => validateConfig(config)).toThrow(ValidationError);
      expect(() => validateConfig(config)).toThrow(/Invalid region "xx"/);
      expect(() => validateConfig(config)).toThrow(/us, hk, jp, sg, th, au/);
    });

    it('should accept all valid regions', () => {
      const regions = ['us', 'hk', 'jp', 'sg', 'th', 'au'] as const;
      for (const region of regions) {
        expect(() => validateConfig({ ...validConfig, region })).not.toThrow();
      }
    });
  });

  // ─── resolveConfig ─────────────────────────────────────────────────────

  describe('resolveConfig', () => {
    it('should return a ResolvedConfig with all defaults applied', () => {
      const resolved = resolveConfig(validConfig);

      expect(resolved.appKey).toBe('test-app-key');
      expect(resolved.appSecret).toBe('test-app-secret');
      expect(resolved.region).toBe('us');
      expect(resolved.accessToken).toBe('');
      expect(resolved.endpoints).toEqual({});
      expect(resolved.timeout).toBe(15000);
      expect(resolved.retry).toEqual({
        maxAttempts: 3,
        backoff: 'exponential',
        baseDelay: 1000,
        maxDelay: 30000,
        retryableStatuses: [429, 500, 502, 503, 504],
      });
    });

    it('should preserve user-provided optional values', () => {
      const config: SdkConfig = {
        ...validConfig,
        accessToken: 'my-token',
        timeout: 5000,
        endpoints: { api: 'custom.host.com' },
        retry: {
          maxAttempts: 5,
          backoff: 'fixed',
          baseDelay: 500,
          maxDelay: 10000,
          retryableStatuses: [429, 503],
        },
      };

      const resolved = resolveConfig(config);

      expect(resolved.accessToken).toBe('my-token');
      expect(resolved.timeout).toBe(5000);
      expect(resolved.endpoints).toEqual({ api: 'custom.host.com' });
      expect(resolved.retry.maxAttempts).toBe(5);
      expect(resolved.retry.backoff).toBe('fixed');
      expect(resolved.retry.baseDelay).toBe(500);
      expect(resolved.retry.maxDelay).toBe(10000);
      expect(resolved.retry.retryableStatuses).toEqual([429, 503]);
    });

    it('should fill in defaults for partially-provided retry config', () => {
      const config: SdkConfig = {
        ...validConfig,
        retry: { maxAttempts: 5 },
      };

      const resolved = resolveConfig(config);

      expect(resolved.retry.maxAttempts).toBe(5);
      expect(resolved.retry.backoff).toBe('exponential');
      expect(resolved.retry.baseDelay).toBe(1000);
      expect(resolved.retry.maxDelay).toBe(30000);
      expect(resolved.retry.retryableStatuses).toEqual([429, 500, 502, 503, 504]);
    });

    it('should throw ValidationError for invalid config (delegates to validateConfig)', () => {
      const config = { appKey: '', appSecret: 'secret', region: 'us' as const };
      expect(() => resolveConfig(config)).toThrow(ValidationError);
    });
  });

  describe('fetch resolution', () => {
    const base: SdkConfig = { appKey: 'k', appSecret: 's', region: 'us' };

    it('uses the injected fetch', () => {
      const fetch = vi.fn();
      expect(resolveConfig({ ...base, fetch }).fetch).toBe(fetch);
    });

    it('defaults to the global fetch, looked up at call time', async () => {
      const stub = vi.fn(async () => new Response('{}'));
      vi.stubGlobal('fetch', stub);
      try {
        await resolveConfig(base).fetch('https://x.example/', {});
        expect(stub).toHaveBeenCalledWith('https://x.example/', {});
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('throws a ValidationError when no fetch exists', () => {
      vi.stubGlobal('fetch', undefined);
      try {
        expect(() => resolveConfig(base)).toThrow(ValidationError);
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });
});
