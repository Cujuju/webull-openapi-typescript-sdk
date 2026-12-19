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
 * Modified in this fork: explicit authenticate() tests.
 */

import { describe, it, expect, vi } from 'vitest';
import { WebullClient } from './client';
import { TradeClient } from './trade/trade-client';
import { DataClient } from './data/data-client';
import { DataStreamingClient } from './data/streaming-client';
import { GrpcEventClient } from './trade/events/grpc-event-client';
import { ValidationError } from './core/errors';
import { MemoryTokenStore } from './core/token-manager';

describe('WebullClient', () => {
  const validConfig = {
    appKey: 'test-app-key',
    appSecret: 'test-app-secret',
    region: 'us' as const,
  };

  describe('constructor', () => {
    it('creates a client with valid minimal configuration', () => {
      const client = new WebullClient(validConfig);

      expect(client).toBeInstanceOf(WebullClient);
      expect(client.trade).toBeInstanceOf(TradeClient);
      expect(client.data).toBeInstanceOf(DataClient);
      expect(client.streaming).toBeInstanceOf(DataStreamingClient);
      expect(client.events).toBeInstanceOf(GrpcEventClient);
    });

    it('resolves configuration with defaults', () => {
      const client = new WebullClient(validConfig);

      expect(client.config.appKey).toBe('test-app-key');
      expect(client.config.appSecret).toBe('test-app-secret');
      expect(client.config.region).toBe('us');
      expect(client.config.timeout).toBe(15000);
      expect(client.config.retry.maxAttempts).toBe(3);
      expect(client.config.retry.backoff).toBe('exponential');
      expect(client.config.retry.baseDelay).toBe(1000);
      expect(client.config.retry.maxDelay).toBe(30000);
    });

    it('accepts custom timeout and retry configuration', () => {
      const client = new WebullClient({
        ...validConfig,
        timeout: 30000,
        retry: {
          maxAttempts: 5,
          backoff: 'fixed',
          baseDelay: 2000,
          maxDelay: 60000,
        },
      });

      expect(client.config.timeout).toBe(30000);
      expect(client.config.retry.maxAttempts).toBe(5);
      expect(client.config.retry.backoff).toBe('fixed');
      expect(client.config.retry.baseDelay).toBe(2000);
      expect(client.config.retry.maxDelay).toBe(60000);
    });

    it('accepts custom endpoint overrides', () => {
      const client = new WebullClient({
        ...validConfig,
        endpoints: { 'api': 'custom-api.example.com' },
      });

      expect(client.config.endpoints['api']).toBe('custom-api.example.com');
    });

    it('accepts access token', () => {
      const client = new WebullClient({
        ...validConfig,
        accessToken: 'my-oauth-token',
      });

      expect(client.config.accessToken).toBe('my-oauth-token');
    });

    it('accepts all supported regions', () => {
      const regions = ['us', 'hk', 'jp', 'sg', 'th', 'au'] as const;

      for (const region of regions) {
        const client = new WebullClient({ ...validConfig, region });
        expect(client.config.region).toBe(region);
      }
    });

    it('accepts streaming configuration', () => {
      const client = new WebullClient({
        ...validConfig,
        streaming: {
          tls: true,
          port: 8883,
          connectTimeout: 10000,
        },
      });

      expect(client.streaming).toBeInstanceOf(DataStreamingClient);
    });

    it('accepts events configuration', () => {
      const client = new WebullClient({
        ...validConfig,
        events: {
          port: 443,
          retry: { maxAttempts: 5 },
        },
      });

      expect(client.events).toBeInstanceOf(GrpcEventClient);
    });
  });

  describe('validation errors', () => {
    it('throws ValidationError when appKey is missing', () => {
      expect(() => new WebullClient({
        appKey: '',
        appSecret: 'secret',
        region: 'us',
      })).toThrow(ValidationError);
    });

    it('throws ValidationError when appSecret is missing', () => {
      expect(() => new WebullClient({
        appKey: 'key',
        appSecret: '',
        region: 'us',
      })).toThrow(ValidationError);
    });

    it('throws ValidationError when region is invalid', () => {
      expect(() => new WebullClient({
        appKey: 'key',
        appSecret: 'secret',
        region: 'invalid' as never,
      })).toThrow(ValidationError);
    });

    it('throws ValidationError when region is missing', () => {
      expect(() => new WebullClient({
        appKey: 'key',
        appSecret: 'secret',
        region: '' as never,
      })).toThrow(ValidationError);
    });
  });

  describe('sub-client properties', () => {
    it('exposes trade client as readonly property', () => {
      const client = new WebullClient(validConfig);
      expect(client.trade).toBeDefined();
      expect(typeof client.trade.listAccount).toBe('function');
      expect(typeof client.trade.balanceAccount).toBe('function');
      expect(typeof client.trade.positionsAccount).toBe('function');
      expect(typeof client.trade.listPositionDetails).toBe('function');
      expect(typeof client.trade.previewOrder).toBe('function');
      expect(typeof client.trade.placeOrder).toBe('function');
      expect(typeof client.trade.batchPlaceOrder).toBe('function');
      expect(typeof client.trade.replaceOrder).toBe('function');
      expect(typeof client.trade.cancelOrder).toBe('function');
      expect(typeof client.trade.listOrders).toBe('function');
      expect(typeof client.trade.listOpenOrders).toBe('function');
      expect(typeof client.trade.getOrderDetail).toBe('function');
      expect(typeof client.trade.listOrderExecutions).toBe('function');
      expect(typeof client.trade.listActivities).toBe('function');
    });

    it('exposes data client as readonly property', () => {
      const client = new WebullClient(validConfig);
      expect(client.data).toBeDefined();
      expect(typeof client.data.getBars).toBe('function');
      expect(typeof client.data.getSnapshots).toBe('function');
    });

    it('exposes streaming client as readonly property', () => {
      const client = new WebullClient(validConfig);
      expect(client.streaming).toBeDefined();
      expect(typeof client.streaming.connect).toBe('function');
      expect(typeof client.streaming.addSubscription).toBe('function');
    });

    it('exposes events client as readonly property', () => {
      const client = new WebullClient(validConfig);
      expect(client.events).toBeDefined();
      expect(typeof client.events.subscribe).toBe('function');
    });

    it('exposes an initialize method for eager token setup', () => {
      const client = new WebullClient(validConfig);
      expect(typeof client.initialize).toBe('function');
    });
  });

  describe('authenticate', () => {
    it('runs the token flow only when called, with the injected fetch and store', async () => {
      const fetch = vi.fn(async (url: string) => new Response(
        JSON.stringify(url.endsWith('/openapi/config') ? { token_check_enabled: true } : { token: 'tok', expires: 1, status: 'NORMAL' }),
      ));
      const store = new MemoryTokenStore();
      const client = new WebullClient({ appKey: 'k', appSecret: 's', region: 'us', fetch, token: { tokenStore: store } });
      expect(fetch).not.toHaveBeenCalled();

      await client.authenticate();

      expect(fetch.mock.calls.map((c) => new URL(c[0]).pathname)).toEqual(['/openapi/config', '/auth/tokens/create']);
      expect(store.load()?.token).toBe('tok');
    });

    it('rejects with the abort reason', async () => {
      const fetch = vi.fn();
      const client = new WebullClient({ appKey: 'k', appSecret: 's', region: 'us', fetch, token: { tokenStore: new MemoryTokenStore() } });
      const reason = new Error('stop');
      await expect(client.authenticate({ signal: AbortSignal.abort(reason) })).rejects.toBe(reason);
      await expect(client.initialize({ signal: AbortSignal.abort(reason) })).rejects.toBe(reason);
      expect(fetch).not.toHaveBeenCalled();
    });
  });
});
