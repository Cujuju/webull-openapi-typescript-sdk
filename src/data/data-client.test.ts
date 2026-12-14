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
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DataClient } from './data-client';
import { ValidationError } from '../core/errors';
import type { IHttpClient, HttpRequestOptions } from '../types/common';

// ─── Test Fixtures ───────────────────────────────────────────────────────────

function createMockHttpClient(): IHttpClient & { request: ReturnType<typeof vi.fn> } {
  return {
    request: vi.fn().mockResolvedValue({}),
  };
}

// ─── Constructor Tests ───────────────────────────────────────────────────────

describe('DataClient', () => {
  let mockHttpClient: ReturnType<typeof createMockHttpClient>;
  let dataClient: DataClient;

  beforeEach(() => {
    mockHttpClient = createMockHttpClient();
    dataClient = new DataClient(mockHttpClient);
  });

  describe('constructor', () => {
    it('should create a DataClient with a valid httpClient', () => {
      expect(dataClient).toBeInstanceOf(DataClient);
    });

    it('should throw ValidationError if httpClient is null', () => {
      expect(() => new DataClient(null as unknown as IHttpClient)).toThrow(ValidationError);
    });

    it('should throw ValidationError if httpClient is undefined', () => {
      expect(() => new DataClient(undefined as unknown as IHttpClient)).toThrow(ValidationError);
    });
  });

  // ─── getBars Tests ───────────────────────────────────────────────────

  describe('getBars', () => {
    it('should call httpClient with correct path and query params', async () => {
      const mockResponse = { symbol: 'AAPL', bars: [] };
      mockHttpClient.request.mockResolvedValue(mockResponse);

      const result = await dataClient.getBars({
        symbol: 'AAPL',
        category: 'US_STOCK',
        timespan: 'D',
        count: 30,
      });

      expect(result).toEqual(mockResponse);
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.method).toBe('POST');
      expect(callArgs.path).toBe('/market-data/stocks/bars/list');
      expect(callArgs.serviceType).toBe('api');
      expect(callArgs.body).toEqual({
        symbols: ['AAPL'],
        category: 'US_STOCK',
        timespan: 'D',
        count: 30,
      });
    });

    it('should include optional parameters when provided', async () => {
      mockHttpClient.request.mockResolvedValue({ symbol: 'AAPL', bars: [] });

      await dataClient.getBars({
        symbol: 'AAPL',
        category: 'US_STOCK',
        timespan: 'M1',
        count: 100,
        realTimeRequired: true,
        tradingSession: 'PRE,RTH',
        startTime: 1700000000,
        endTime: 1700100000,
      });

      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.body).toEqual({
        symbols: ['AAPL'],
        category: 'US_STOCK',
        timespan: 'M1',
        count: 100,
        real_time_required: true,
        trading_sessions: 'PRE,RTH',
        start_time: 1700000000,
        end_time: 1700100000,
      });
    });

    it('should throw ValidationError when symbol is missing', async () => {
      await expect(
        dataClient.getBars({ symbol: '', category: 'US_STOCK', timespan: 'D' }),
      ).rejects.toThrow(ValidationError);
    });

    it('should throw ValidationError when category is missing', async () => {
      await expect(
        dataClient.getBars({ symbol: 'AAPL', category: '' as never, timespan: 'D' }),
      ).rejects.toThrow(ValidationError);
    });

    it('should throw ValidationError when timespan is missing', async () => {
      await expect(
        dataClient.getBars({ symbol: 'AAPL', category: 'US_STOCK', timespan: '' as never }),
      ).rejects.toThrow(ValidationError);
    });
  });

  // ─── getBatchBars Tests ──────────────────────────────────────────────

  describe('getBatchBars', () => {
    it('should call httpClient with POST method and body', async () => {
      const mockResponse = { data: {} };
      mockHttpClient.request.mockResolvedValue(mockResponse);

      const result = await dataClient.getBatchBars({
        symbols: 'AAPL,MSFT',
        category: 'US_STOCK',
        timespan: 'D',
        count: 10,
      });

      expect(result).toEqual(mockResponse);
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.method).toBe('POST');
      expect(callArgs.path).toBe('/market-data/stocks/bars/list');
      expect(callArgs.serviceType).toBe('api');
      expect(callArgs.body).toEqual({
        symbols: ['AAPL', 'MSFT'],
        category: 'US_STOCK',
        timespan: 'D',
        count: 10,
      });
    });

    it('should include optional parameters in body when provided', async () => {
      mockHttpClient.request.mockResolvedValue({ data: {} });

      await dataClient.getBatchBars({
        symbols: 'AAPL,MSFT',
        category: 'US_STOCK',
        timespan: 'D',
        count: 10,
        realTimeRequired: true,
        tradingSession: 'RTH',
        startTime: 1700000000,
        endTime: 1700100000,
      });

      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.body).toEqual({
        symbols: ['AAPL', 'MSFT'],
        category: 'US_STOCK',
        timespan: 'D',
        count: 10,
        real_time_required: true,
        trading_sessions: 'RTH',
        start_time: 1700000000,
        end_time: 1700100000,
      });
    });

    it('should include adjust_type in body only when provided', async () => {
      mockHttpClient.request.mockResolvedValue({ data: {} });

      await dataClient.getBatchBars({
        symbols: 'AAPL',
        category: 'US_STOCK',
        timespan: 'D',
        adjustType: 'PRE_ADJ',
      });
      let callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.body).toEqual({
        symbols: ['AAPL'],
        category: 'US_STOCK',
        timespan: 'D',
        adjust_type: 'PRE_ADJ',
      });

      await dataClient.getBatchBars({ symbols: 'AAPL', category: 'US_STOCK', timespan: 'D' });
      callArgs = mockHttpClient.request.mock.calls[1]![0] as HttpRequestOptions;
      expect(callArgs.body).not.toHaveProperty('adjust_type');
    });

    it('should throw ValidationError when symbols is missing', async () => {
      await expect(
        dataClient.getBatchBars({ symbols: '', category: 'US_STOCK', timespan: 'D' }),
      ).rejects.toThrow(ValidationError);
    });

    it('should throw ValidationError when category is missing', async () => {
      await expect(
        dataClient.getBatchBars({ symbols: 'AAPL', category: '' as never, timespan: 'D' }),
      ).rejects.toThrow(ValidationError);
    });

    it('should throw ValidationError when timespan is missing', async () => {
      await expect(
        dataClient.getBatchBars({ symbols: 'AAPL', category: 'US_STOCK', timespan: '' as never }),
      ).rejects.toThrow(ValidationError);
    });
  });

  // ─── getQuote Tests ──────────────────────────────────────────────────

  describe('getQuote', () => {
    it('should call httpClient with correct path and query params', async () => {
      const mockResponse = { symbol: 'AAPL', instrumentId: '123', bids: [], asks: [] };
      mockHttpClient.request.mockResolvedValue(mockResponse);

      const result = await dataClient.getQuote({
        symbol: 'AAPL',
        category: 'US_STOCK',
      });

      expect(result).toEqual(mockResponse);
      expect(mockHttpClient.request).toHaveBeenCalledWith({
        method: 'GET',
        path: '/market-data/stocks/depths/list',
        serviceType: 'api',
        query: {
          symbol: 'AAPL',
          category: 'US_STOCK',
          depth: undefined,
          overnight_required: undefined,
        },
      });
    });

    it('should include optional depth and overnight params', async () => {
      mockHttpClient.request.mockResolvedValue({});

      await dataClient.getQuote({
        symbol: 'AAPL',
        category: 'US_STOCK',
        depth: 5,
        overnightRequired: true,
      });

      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.query).toEqual({
        symbol: 'AAPL',
        category: 'US_STOCK',
        depth: 5,
        overnight_required: 'true',
      });
    });

    it('should throw ValidationError when symbol is missing', async () => {
      await expect(
        dataClient.getQuote({ symbol: '', category: 'US_STOCK' }),
      ).rejects.toThrow(ValidationError);
    });

    it('should throw ValidationError when category is missing', async () => {
      await expect(
        dataClient.getQuote({ symbol: 'AAPL', category: '' as never }),
      ).rejects.toThrow(ValidationError);
    });
  });

  // ─── getSnapshots Tests ──────────────────────────────────────────────

  describe('getSnapshots', () => {
    it('should call httpClient with correct path and query params', async () => {
      const mockResponse = { snapshots: [] };
      mockHttpClient.request.mockResolvedValue(mockResponse);

      const result = await dataClient.getSnapshots({
        symbols: 'AAPL,MSFT',
        category: 'US_STOCK',
      });

      expect(result).toEqual(mockResponse);
      expect(mockHttpClient.request).toHaveBeenCalledWith({
        method: 'GET',
        path: '/market-data/stocks/snapshots/list',
        serviceType: 'api',
        query: {
          symbols: 'AAPL,MSFT',
          category: 'US_STOCK',
          extend_hour_required: undefined,
          overnight_required: undefined,
        },
      });
    });

    it('should include optional extend_hour and overnight params', async () => {
      mockHttpClient.request.mockResolvedValue({ snapshots: [] });

      await dataClient.getSnapshots({
        symbols: 'AAPL',
        category: 'US_STOCK',
        extendHourRequired: true,
        overnightRequired: false,
      });

      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.query).toEqual({
        symbols: 'AAPL',
        category: 'US_STOCK',
        extend_hour_required: 'true',
        overnight_required: 'false',
      });
    });

    it('should throw ValidationError when symbols is missing', async () => {
      await expect(
        dataClient.getSnapshots({ symbols: '', category: 'US_STOCK' }),
      ).rejects.toThrow(ValidationError);
    });

    it('should throw ValidationError when category is missing', async () => {
      await expect(
        dataClient.getSnapshots({ symbols: 'AAPL', category: '' as never }),
      ).rejects.toThrow(ValidationError);
    });
  });

  // ─── getTicks Tests ──────────────────────────────────────────────────

  describe('getTicks', () => {
    it('should call httpClient with correct path and query params', async () => {
      const mockResponse = { symbol: 'AAPL', ticks: [] };
      mockHttpClient.request.mockResolvedValue(mockResponse);

      const result = await dataClient.getTicks({
        symbol: 'AAPL',
        category: 'US_STOCK',
        count: 50,
      });

      expect(result).toEqual(mockResponse);
      expect(mockHttpClient.request).toHaveBeenCalledWith({
        method: 'GET',
        path: '/market-data/stocks/ticks/list',
        serviceType: 'api',
        query: {
          symbol: 'AAPL',
          category: 'US_STOCK',
          count: 50,
          trading_sessions: undefined,
        },
      });
    });

    it('should include optional trading_sessions param', async () => {
      mockHttpClient.request.mockResolvedValue({ symbol: 'AAPL', ticks: [] });

      await dataClient.getTicks({
        symbol: 'AAPL',
        category: 'US_STOCK',
        count: 30,
        tradingSession: 'PRE,RTH',
      });

      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.query!['trading_sessions']).toBe('PRE,RTH');
    });

    it('should throw ValidationError when symbol is missing', async () => {
      await expect(
        dataClient.getTicks({ symbol: '', category: 'US_STOCK' }),
      ).rejects.toThrow(ValidationError);
    });

    it('should throw ValidationError when category is missing', async () => {
      await expect(
        dataClient.getTicks({ symbol: 'AAPL', category: '' as never }),
      ).rejects.toThrow(ValidationError);
    });
  });

  // ─── getInstruments Tests ────────────────────────────────────────────

  describe('getInstruments', () => {
    it('should call httpClient with correct path and query params, returning a paginated result', async () => {
      const mockResponse = { data: [{ instrumentId: '1' }], paginationKey: 'next-cursor' };
      mockHttpClient.request.mockResolvedValue(mockResponse);

      const result = await dataClient.getInstruments({
        category: 'US_STOCK',
        symbols: 'AAPL,MSFT',
      });

      expect(result).toEqual({ items: [{ instrumentId: '1' }], paginationKey: 'next-cursor' });
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.method).toBe('GET');
      expect(callArgs.path).toBe('/trading/instruments/stocks/profiles/list');
      expect(callArgs.serviceType).toBe('api');
      expect(callArgs.query).toEqual({
        symbols: 'AAPL,MSFT',
        category: 'US_STOCK',
        status: undefined,
        sub_category: undefined,
        pagination_key: undefined,
      });
    });

    it('should throw ValidationError when category is missing', async () => {
      await expect(
        dataClient.getInstruments({ category: '' as never }),
      ).rejects.toThrow(ValidationError);
    });
  });

  // ─── Futures Methods Tests ───────────────────────────────────────────

  describe('getFuturesBars', () => {
    it('should call httpClient with correct path', async () => {
      mockHttpClient.request.mockResolvedValue({ symbol: 'ESZ6', bars: [] });

      await dataClient.getFuturesBars({
        symbols: 'ESZ6,NQZ6',
        category: 'US_FUTURES',
        timespan: 'M5',
        count: 50,
      });

      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.path).toBe('/market-data/futures/bars/list');
      expect(callArgs.serviceType).toBe('api');
    });

    it('should throw ValidationError when symbols is missing', async () => {
      await expect(
        dataClient.getFuturesBars({ symbols: '', category: 'US_FUTURES', timespan: 'D' }),
      ).rejects.toThrow(ValidationError);
    });
  });

  describe('getFuturesSnapshots', () => {
    it('should call httpClient with correct path', async () => {
      mockHttpClient.request.mockResolvedValue({ snapshots: [] });

      await dataClient.getFuturesSnapshots({
        symbols: 'ESZ6',
        category: 'US_FUTURES',
      });

      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.path).toBe('/market-data/futures/snapshots/list');
      expect(callArgs.serviceType).toBe('api');
    });
  });

  describe('getFuturesDepth', () => {
    it('should call httpClient with correct path', async () => {
      mockHttpClient.request.mockResolvedValue({ symbol: 'ESZ6', bids: [], asks: [] });

      await dataClient.getFuturesDepth({
        symbol: 'ESZ6',
        category: 'US_FUTURES',
        depth: 10,
      });

      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.path).toBe('/market-data/futures/depths/list');
      expect(callArgs.query!['depth']).toBe(10);
    });
  });

  describe('getFuturesTicks', () => {
    it('should call httpClient with correct path', async () => {
      mockHttpClient.request.mockResolvedValue({ symbol: 'ESZ6', ticks: [] });

      await dataClient.getFuturesTicks({
        symbol: 'ESZ6',
        category: 'US_FUTURES',
        count: 30,
      });

      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.path).toBe('/market-data/futures/ticks/list');
    });
  });

  // ─── Crypto Methods Tests ────────────────────────────────────────────

  describe('getCryptoSnapshots', () => {
    it('should call httpClient with correct path', async () => {
      mockHttpClient.request.mockResolvedValue({ snapshots: [] });

      await dataClient.getCryptoSnapshots({
        symbols: 'BTCUSD,ETHUSD',
        category: 'US_CRYPTO',
      });

      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.path).toBe('/market-data/crypto/snapshots/list');
      expect(callArgs.serviceType).toBe('api');
    });
  });

  describe('getCryptoBars', () => {
    it('should call httpClient with correct path', async () => {
      mockHttpClient.request.mockResolvedValue({ symbol: 'BTCUSD', bars: [] });

      await dataClient.getCryptoBars({
        symbols: 'BTCUSD,ETHUSD',
        category: 'US_CRYPTO',
        timespan: 'M60',
        count: 24,
      });

      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.path).toBe('/market-data/crypto/bars/list');
      expect(callArgs.serviceType).toBe('api');
    });

    it('should throw ValidationError when symbols is missing', async () => {
      await expect(
        dataClient.getCryptoBars({ symbols: '', category: 'US_CRYPTO', timespan: 'D' }),
      ).rejects.toThrow(ValidationError);
    });
  });

  // ─── Community Tests ─────────────────────────────────────────────────

  describe('createPost', () => {
    it('should POST text only when symbol/category are omitted', async () => {
      mockHttpClient.request.mockResolvedValue({ id: 'p1' });
      const result = await dataClient.createPost({ text: 'hello' });
      expect(result).toEqual({ id: 'p1' });
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.method).toBe('POST');
      expect(callArgs.path).toBe('/market-data/communities/posts/create');
      expect(callArgs.serviceType).toBe('api');
      expect(callArgs.body).toEqual({ text: 'hello' });
    });

    it('should include symbol and category when provided', async () => {
      await dataClient.createPost({ text: 'hi', symbol: 'AAPL', category: 'US_STOCK' });
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.body).toEqual({ text: 'hi', symbol: 'AAPL', category: 'US_STOCK' });
    });

    it('should throw ValidationError when text is missing', async () => {
      await expect(dataClient.createPost({ text: '' })).rejects.toThrow(ValidationError);
    });
  });

  describe('createComment', () => {
    it('should POST post_id and text', async () => {
      await dataClient.createComment({ postId: 'p1', text: 'nice' });
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.method).toBe('POST');
      expect(callArgs.path).toBe('/market-data/communities/comments/create');
      expect(callArgs.body).toEqual({ post_id: 'p1', text: 'nice' });
    });

    it('should throw ValidationError when postId is missing', async () => {
      await expect(dataClient.createComment({ postId: '', text: 'x' })).rejects.toThrow(ValidationError);
    });

    it('should throw ValidationError when text is missing', async () => {
      await expect(dataClient.createComment({ postId: 'p1', text: '' })).rejects.toThrow(ValidationError);
    });
  });

  describe('listHotStocks', () => {
    it('should GET the stock-rankings path', async () => {
      mockHttpClient.request.mockResolvedValue([{ symbol: 'AAPL', rank: 1 }]);
      const result = await dataClient.listHotStocks();
      expect(result).toEqual([{ symbol: 'AAPL', rank: 1 }]);
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.method).toBe('GET');
      expect(callArgs.path).toBe('/market-data/communities/stock-rankings/list');
    });
  });

  describe('listPostsBySymbol', () => {
    it('should GET with symbol/category and normalize pagination', async () => {
      mockHttpClient.request.mockResolvedValue({ data: [{ postId: 'p1' }], paginationKey: 'k2' });
      const result = await dataClient.listPostsBySymbol({
        symbol: 'AAPL',
        category: 'US_STOCK',
        keyword: 'earnings',
        paginationKey: 'k1',
      });
      expect(result).toEqual({ items: [{ postId: 'p1' }], paginationKey: 'k2' });
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.method).toBe('GET');
      expect(callArgs.path).toBe('/market-data/communities/posts/symbols/list');
      expect(callArgs.query).toEqual({
        symbol: 'AAPL',
        category: 'US_STOCK',
        keyword: 'earnings',
        pagination_key: 'k1',
      });
    });

    it('should throw ValidationError when category is missing', async () => {
      await expect(
        dataClient.listPostsBySymbol({ symbol: 'AAPL', category: '' as never }),
      ).rejects.toThrow(ValidationError);
    });
  });

  describe('getPost', () => {
    it('should GET with post_id query', async () => {
      mockHttpClient.request.mockResolvedValue({ postId: 'p1' });
      const result = await dataClient.getPost('p1');
      expect(result).toEqual({ postId: 'p1' });
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.method).toBe('GET');
      expect(callArgs.path).toBe('/market-data/communities/posts/get');
      expect(callArgs.query).toEqual({ post_id: 'p1' });
    });

    it('should throw ValidationError when postId is missing', async () => {
      await expect(dataClient.getPost('')).rejects.toThrow(ValidationError);
    });
  });

  describe('listMyPosts', () => {
    it('should GET and normalize pagination, passing the pagination key', async () => {
      mockHttpClient.request.mockResolvedValue({ data: [{ postId: 'p9' }], paginationKey: 'next' });
      const result = await dataClient.listMyPosts('cur');
      expect(result).toEqual({ items: [{ postId: 'p9' }], paginationKey: 'next' });
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.method).toBe('GET');
      expect(callArgs.path).toBe('/market-data/communities/my-posts/list');
      expect(callArgs.query).toEqual({ pagination_key: 'cur' });
    });
  });

  // ─── News Tests ──────────────────────────────────────────────────────

  describe('getStockNews', () => {
    it('should GET with symbol and default category US_STOCK', async () => {
      mockHttpClient.request.mockResolvedValue({ data: [{ newsId: 'n1' }], paginationKey: 'k2' });
      const result = await dataClient.getStockNews({ symbol: 'TSLA' });
      expect(result).toEqual({ items: [{ newsId: 'n1' }], paginationKey: 'k2' });
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.method).toBe('GET');
      expect(callArgs.path).toBe('/market-data/news/stock-news/list');
      expect(callArgs.serviceType).toBe('api');
      expect(callArgs.query).toEqual({
        symbol: 'TSLA',
        category: 'US_STOCK',
        sentiment: undefined,
        pagination_key: undefined,
      });
    });

    it('should pass through category, sentiment and pagination key', async () => {
      await dataClient.getStockNews({
        symbol: 'TSLA',
        category: 'HK_STOCK',
        sentiment: 'POSITIVE',
        paginationKey: 'k1',
      });
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.query).toEqual({
        symbol: 'TSLA',
        category: 'HK_STOCK',
        sentiment: 'POSITIVE',
        pagination_key: 'k1',
      });
    });

    it('should throw ValidationError when symbol is missing', async () => {
      await expect(dataClient.getStockNews({ symbol: '' })).rejects.toThrow(ValidationError);
    });
  });

  describe('getNewsSearch', () => {
    it('should GET with keyword and map date params', async () => {
      mockHttpClient.request.mockResolvedValue({ data: [{ newsId: 'n2' }] });
      const result = await dataClient.getNewsSearch({
        keyword: 'earnings',
        startDate: '2026-10-01',
        endDate: '2026-10-20',
        paginationKey: 'k1',
      });
      expect(result).toEqual({ items: [{ newsId: 'n2' }], paginationKey: undefined });
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.method).toBe('GET');
      expect(callArgs.path).toBe('/market-data/news/search/list');
      expect(callArgs.query).toEqual({
        keyword: 'earnings',
        start_date: '2026-10-01',
        end_date: '2026-10-20',
        pagination_key: 'k1',
      });
    });

    it('should throw ValidationError when keyword is missing', async () => {
      await expect(dataClient.getNewsSearch({ keyword: '' })).rejects.toThrow(ValidationError);
    });
  });

  describe('getNewsDetail', () => {
    it('should GET with news_id query', async () => {
      mockHttpClient.request.mockResolvedValue({ newsId: 'n3' });
      const result = await dataClient.getNewsDetail('n3');
      expect(result).toEqual({ newsId: 'n3' });
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.method).toBe('GET');
      expect(callArgs.path).toBe('/market-data/news/detail/get');
      expect(callArgs.query).toEqual({ news_id: 'n3' });
    });

    it('should throw ValidationError when newsId is missing', async () => {
      await expect(dataClient.getNewsDetail('')).rejects.toThrow(ValidationError);
    });
  });

  // ─── Screener (extra) Tests ──────────────────────────────────────────

  describe('getFearAndGreedIndex', () => {
    it('should GET with default category US_STOCK', async () => {
      mockHttpClient.request.mockResolvedValue({ value: 50 });
      const result = await dataClient.getFearAndGreedIndex();
      expect(result).toEqual({ value: 50 });
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.method).toBe('GET');
      expect(callArgs.path).toBe('/market-data/screeners/fear-greed-indexes/get');
      expect(callArgs.query).toEqual({ category: 'US_STOCK' });
    });

    it('should pass through an explicit category', async () => {
      await dataClient.getFearAndGreedIndex('HK_STOCK');
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.query).toEqual({ category: 'HK_STOCK' });
    });
  });

  describe('getStockUnusualActivities', () => {
    it('should GET with default category and no params', async () => {
      mockHttpClient.request.mockResolvedValue([{ alert: 'x' }]);
      const result = await dataClient.getStockUnusualActivities();
      expect(result).toEqual([{ alert: 'x' }]);
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.method).toBe('GET');
      expect(callArgs.path).toBe('/market-data/screeners/unusual-activities/list');
      expect(callArgs.query).toEqual({
        symbol: undefined,
        category: 'US_STOCK',
        count: undefined,
        alert_types: undefined,
        extended_hours_required: undefined,
      });
    });

    it('should map all optional params including the boolean flag', async () => {
      await dataClient.getStockUnusualActivities({
        symbol: 'AAPL',
        category: 'US_STOCK',
        count: 20,
        alertTypes: 'BLOCK_TRADE',
        extendedHoursRequired: true,
      });
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.query).toEqual({
        symbol: 'AAPL',
        category: 'US_STOCK',
        count: 20,
        alert_types: 'BLOCK_TRADE',
        extended_hours_required: 'true',
      });
    });
  });

  // ─── Fundamentals: Institution / Insider / Economic Tests ────────────

  describe('getInstitutionSearch', () => {
    it('should GET and normalize pagination', async () => {
      mockHttpClient.request.mockResolvedValue({ data: [{ cik: '1' }], paginationKey: 'k2' });
      const result = await dataClient.getInstitutionSearch({ keyword: 'vanguard', paginationKey: 'k1' });
      expect(result).toEqual({ items: [{ cik: '1' }], paginationKey: 'k2' });
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.method).toBe('GET');
      expect(callArgs.path).toBe('/market-data/fundamentals/institutions/list');
      expect(callArgs.query).toEqual({ keyword: 'vanguard', pagination_key: 'k1' });
    });

    it('should throw ValidationError when keyword is missing', async () => {
      await expect(dataClient.getInstitutionSearch({ keyword: '' })).rejects.toThrow(ValidationError);
    });
  });

  describe('getInstitutionHoldings', () => {
    it('should GET with cik', async () => {
      mockHttpClient.request.mockResolvedValue({ data: [], paginationKey: undefined });
      await dataClient.getInstitutionHoldings({ cik: '12345' });
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.path).toBe('/market-data/fundamentals/institutions/holdings/list');
      expect(callArgs.query).toEqual({ cik: '12345', pagination_key: undefined });
    });

    it('should throw ValidationError when cik is missing', async () => {
      await expect(dataClient.getInstitutionHoldings({ cik: '' })).rejects.toThrow(ValidationError);
    });
  });

  describe('getInstitutionHoldingChanges', () => {
    it('should GET with cik, position and count', async () => {
      mockHttpClient.request.mockResolvedValue({ data: [] });
      await dataClient.getInstitutionHoldingChanges({ cik: '1', position: 'OPEN', count: 5 });
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.path).toBe('/market-data/fundamentals/institutions/holding-changes/list');
      expect(callArgs.query).toEqual({
        cik: '1',
        position: 'OPEN',
        count: 5,
        pagination_key: undefined,
      });
    });

    it('should throw ValidationError when position is missing', async () => {
      await expect(
        dataClient.getInstitutionHoldingChanges({ cik: '1', position: '' }),
      ).rejects.toThrow(ValidationError);
    });
  });

  describe('getInsiderTransactions', () => {
    it('should GET with default category US_STOCK', async () => {
      mockHttpClient.request.mockResolvedValue({ data: [] });
      await dataClient.getInsiderTransactions({ symbol: 'AAPL' });
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.path).toBe('/market-data/fundamentals/insider-transactions/list');
      expect(callArgs.query).toEqual({
        symbol: 'AAPL',
        category: 'US_STOCK',
        side: undefined,
        pagination_key: undefined,
      });
    });

    it('should throw ValidationError when symbol is missing', async () => {
      await expect(dataClient.getInsiderTransactions({ symbol: '' })).rejects.toThrow(ValidationError);
    });
  });

  describe('getInsiderHoldings', () => {
    it('should GET with symbol, default category and compare months', async () => {
      mockHttpClient.request.mockResolvedValue({ total: 3 });
      const result = await dataClient.getInsiderHoldings({ symbol: 'AAPL', compareMonths: 6 });
      expect(result).toEqual({ total: 3 });
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.method).toBe('GET');
      expect(callArgs.path).toBe('/market-data/fundamentals/insider-holdings/get');
      expect(callArgs.query).toEqual({
        symbol: 'AAPL',
        category: 'US_STOCK',
        compare_months: 6,
      });
    });

    it('should throw ValidationError when symbol is missing', async () => {
      await expect(dataClient.getInsiderHoldings({ symbol: '' })).rejects.toThrow(ValidationError);
    });
  });

  describe('getEconomicCalendars', () => {
    it('should GET and normalize pagination with no params', async () => {
      mockHttpClient.request.mockResolvedValue({ data: [{ event: 'CPI' }], paginationKey: 'k2' });
      const result = await dataClient.getEconomicCalendars();
      expect(result).toEqual({ items: [{ event: 'CPI' }], paginationKey: 'k2' });
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.method).toBe('GET');
      expect(callArgs.path).toBe('/market-data/fundamentals/economic-calendars/list');
      expect(callArgs.query).toEqual({
        region: undefined,
        start_date: undefined,
        end_date: undefined,
        pagination_key: undefined,
      });
    });

    it('should map region and date range', async () => {
      await dataClient.getEconomicCalendars({
        region: 'US',
        startDate: '2026-10-01',
        endDate: '2026-10-20',
        paginationKey: 'k1',
      });
      const callArgs = mockHttpClient.request.mock.calls[0]![0] as HttpRequestOptions;
      expect(callArgs.query).toEqual({
        region: 'US',
        start_date: '2026-10-01',
        end_date: '2026-10-20',
        pagination_key: 'k1',
      });
    });
  });
});
