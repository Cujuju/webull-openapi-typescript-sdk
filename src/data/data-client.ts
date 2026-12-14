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

/**
 * Data API client for market data queries.
 *
 * Provides typed access to Webull market data endpoints including bars
 * (candlesticks), quotes, snapshots, ticks, footprints, NOII, options, futures,
 * crypto, event contracts, fundamentals, screeners, and watchlists.
 *
 * Every endpoint targets the v3 API surface (`/market-data/*`,
 * `/trading/instruments/*`, `/instrument/*`) and is sent with the `x-version: v3`
 * header by the underlying HTTP client. All requests are routed through the
 * `api` service type for endpoint resolution, the same hostname used by the
 * trading API (e.g., `api.webull.com` for the US region).
 *
 * @module data/data-client
 *
 * @example
 * ```typescript
 * import { DataClient } from './data/data-client';
 * import { HttpClient } from './core/http-client';
 *
 * const dataClient = new DataClient(httpClient);
 *
 * // Fetch daily bars for AAPL
 * const bars = await dataClient.getBars({
 *   symbol: 'AAPL',
 *   category: 'US_STOCK',
 *   timespan: 'D',
 *   count: 30,
 * });
 *
 * // Fetch real-time snapshot for multiple symbols
 * const snapshots = await dataClient.getSnapshots({
 *   symbols: 'AAPL,MSFT,GOOGL',
 *   category: 'US_STOCK',
 *   extendHourRequired: true,
 * });
 * ```
 */

import type { IHttpClient, PaginatedResult } from '../types/common';
import type {
  IDataClient,
  BarsRequest,
  BarsResponse,
  BatchBarsRequest,
  BatchBarsResponse,
  QuoteRequest,
  QuoteResponse,
  SnapshotsRequest,
  Snapshot,
  TicksRequest,
  TicksResponse,
  InstrumentsRequest,
  InstrumentInfo,
  FuturesBarsRequest,
  FuturesSnapshotsRequest,
  FuturesDepthRequest,
  DepthResponse,
  FuturesTicksRequest,
  CryptoSnapshotsRequest,
  CryptoBarsRequest,
  EventCategory,
  EventSeriesListRequest,
  EventSeries,
  EventEventsRequest,
  EventEvent,
  EventInstrumentsRequest,
  EventInstrument,
  EventSnapshotsRequest,
  EventSnapshot,
  EventDepthRequest,
  EventDepthResponse,
  EventBarsRequest,
  EventBarsItem,
  EventTicksRequest,
  EventTicksResponse,
  Watchlist,
  CreateWatchlistResponse,
  WatchlistInstrumentsResponse,
  WatchlistInstrumentItem,
  FootprintRequest,
  FootprintItem,
  NoiiBarsRequest,
  NoiiBar,
  NoiiSnapshotRequest,
  NoiiSnapshotResponse,
  CompanyProfile,
  AnalystTargetPrice,
  AnalystRating,
  CapitalFlow,
  IndustryComparison,
  SecFiling,
  EarningsCalendar,
  DividendCalendar,
  ForecastEps,
  FundSplit,
  FundRating,
  FundPerformance,
  FundNetValue,
  FundHolding,
  FundFile,
  FundDividend,
  FundBrief,
  FundAllocation,
  FinancialIndicators,
  FinancialIncome,
  FinancialCashflow,
  FinancialBalanceSheet,
  FinancialAlert,
  GainersLosersRequest,
  MostActiveRequest,
  MarketSectorsRequest,
  MarketSectorsDetailRequest,
  HighDividendRequest,
  FiftyTwoWeekRequest,
  ScreenerStock,
  MarketSector,
  MarketSectorDetail,
  HighDividendStock,
  FiftyTwoWeekStock,
  FuturesProduct,
  FuturesProductClass,
  FuturesInstrumentsRequest,
  FuturesInstrument,
  FuturesFootprintRequest,
  OptionBarsRequest,
  OptionBar,
  OptionTicksRequest,
  OptionTick,
  OptionSnapshotsRequest,
  OptionSnapshot,
  OptionContractsRequest,
  OptionContract,
  CryptoInstrumentsRequest,
  CryptoInstrument,
  CreatePostRequest,
  CreateCommentRequest,
  ListPostsBySymbolRequest,
  CommunityCreateResponse,
  HotStock,
  CommunityPost,
  StockNewsRequest,
  NewsSearchRequest,
  NewsItem,
  NewsDetail,
  FearGreedIndex,
  StockUnusualActivitiesRequest,
  StockUnusualActivity,
  InstitutionSearchRequest,
  InstitutionHoldingsRequest,
  InstitutionHoldingChangesRequest,
  InsiderTransactionsRequest,
  InsiderHoldingsRequest,
  EconomicCalendarRequest,
  Institution,
  InstitutionHolding,
  InsiderTransaction,
  InsiderHoldings,
  EconomicCalendarEntry,
  MarketCategory,
} from '../types/data';
import { ValidationError } from '../core/errors';

// ─── Stock Market Data API Paths ─────────────────────────────────────────────

/** Path for multi-symbol batch candlestick bar data. */
const BATCH_BARS_PATH = '/market-data/stocks/bars/list';

/** Path for real-time quote with bid/ask depth. */
const QUOTES_PATH = '/market-data/stocks/depths/list';

/** Path for market data snapshots. */
const SNAPSHOTS_PATH = '/market-data/stocks/snapshots/list';

/** Path for tick-by-tick trade data. */
const TICKS_PATH = '/market-data/stocks/ticks/list';

/** Path for stock footprint data. */
const FOOTPRINT_PATH = '/market-data/stocks/footprints/list';

/** Path for NOII bar data. */
const NOII_BARS_PATH = '/market-data/stocks/noii-bars/list';

/** Path for NOII snapshot data. */
const NOII_SNAPSHOT_PATH = '/market-data/stocks/noii-snapshots/list';

// ─── Futures API Paths ───────────────────────────────────────────────────────

/** Path for futures candlestick bar data. */
const FUTURES_BARS_PATH = '/market-data/futures/bars/list';

/** Path for futures snapshot data. */
const FUTURES_SNAPSHOTS_PATH = '/market-data/futures/snapshots/list';

/** Path for futures order book depth. */
const FUTURES_DEPTH_PATH = '/market-data/futures/depths/list';

/** Path for futures tick data. */
const FUTURES_TICKS_PATH = '/market-data/futures/ticks/list';

/** Path for futures footprint data. */
const FUTURES_FOOTPRINT_PATH = '/market-data/futures/footprints/list';

/** Path for futures product codes. */
const FUTURES_PRODUCTS_PATH = '/trading/instruments/futures/product-codes/list';

/** Path for futures product classes. */
const FUTURES_PRODUCT_CLASSES_PATH = '/trading/instruments/futures/product-classes/list';

/** Path for futures contracts list. */
const FUTURES_INSTRUMENTS_PATH = '/trading/instruments/futures/contracts/list';

// ─── Option Market Data API Paths ────────────────────────────────────────────

/** Path for option historical bars data. */
const OPTION_BARS_PATH = '/market-data/options/bars/list';

/** Path for option tick data. */
const OPTION_TICKS_PATH = '/market-data/options/ticks/list';

/** Path for option snapshot data. */
const OPTION_SNAPSHOTS_PATH = '/market-data/options/snapshots/list';

/** Path for option contracts list. */
const OPTION_CONTRACTS_PATH = '/trading/instruments/options/contracts/list';

// ─── Crypto API Paths ────────────────────────────────────────────────────────

/** Path for crypto candlestick bar data. */
const CRYPTO_BARS_PATH = '/market-data/crypto/bars/list';

/** Path for crypto snapshot data. */
const CRYPTO_SNAPSHOTS_PATH = '/market-data/crypto/snapshots/list';

/** Path for crypto instrument profiles list. */
const CRYPTO_INSTRUMENTS_PATH = '/trading/instruments/crypto/profiles/list';

// ─── Event Contracts API Paths ───────────────────────────────────────────────

/** Path for event contract categories. */
const EVENT_CATEGORIES_PATH = '/trading/instruments/event-contracts/categories/list';

/** Path for event contract series list. */
const EVENT_SERIES_LIST_PATH = '/trading/instruments/event-contracts/series/list';

/** Path for events within a series. */
const EVENT_EVENTS_PATH = '/trading/instruments/event-contracts/events/list';

/** Path for event contract markets (instruments) list. */
const EVENT_INSTRUMENTS_PATH = '/trading/instruments/event-contracts/markets/list';

/** Path for event contract snapshot data. */
const EVENT_SNAPSHOTS_PATH = '/market-data/event-contracts/snapshots/list';

/** Path for event contract order book depth. */
const EVENT_DEPTH_PATH = '/market-data/event-contracts/depths/list';

/** Path for event contract candlestick bar data. */
const EVENT_BARS_PATH = '/market-data/event-contracts/bars/list';

/** Path for event contract tick data. */
const EVENT_TICKS_PATH = '/market-data/event-contracts/ticks/list';

// ─── Stock Instruments API Path ──────────────────────────────────────────────

/** Path for stock instrument profiles list. */
const INSTRUMENTS_PATH = '/trading/instruments/stocks/profiles/list';

// ─── Fundamentals API Paths ──────────────────────────────────────────────────

/** Path for company profile data. */
const COMPANY_PROFILE_PATH = '/market-data/fundamentals/company-profiles/get';

/** Path for analyst target price data. */
const ANALYST_TARGET_PRICE_PATH = '/market-data/fundamentals/analysis/target-prices/get';

/** Path for analyst rating data. */
const ANALYST_RATING_PATH = '/market-data/fundamentals/analysis/ratings/get';

/** Path for capital flow data. */
const CAPITAL_FLOW_PATH = '/market-data/fundamentals/capital-flows/get';

/** Path for industry comparison data. */
const INDUSTRY_COMPARISON_PATH = '/market-data/fundamentals/industry-comparisons/get';

/** Path for SEC filings. */
const SEC_FILINGS_PATH = '/market-data/fundamentals/filings/list';

/** Path for earnings calendar. */
const EARNINGS_CALENDAR_PATH = '/market-data/fundamentals/earnings-calendars/list';

/** Path for dividend calendar. */
const DIVIDEND_CALENDAR_PATH = '/market-data/fundamentals/dividend-calendars/list';

/** Path for forecast EPS data. */
const FORECAST_EPS_PATH = '/market-data/fundamentals/forecast-eps/get';

/** Path for fund split data. */
const FUND_SPLITS_PATH = '/market-data/fundamentals/fund-splits/get';

/** Path for fund rating data. */
const FUND_RATING_PATH = '/market-data/fundamentals/fund-ratings/get';

/** Path for fund performance data. */
const FUND_PERFORMANCE_PATH = '/market-data/fundamentals/fund-performances/get';

/** Path for fund net value data. */
const FUND_NET_VALUE_PATH = '/market-data/fundamentals/fund-net-values/get';

/** Path for fund holdings data. */
const FUND_HOLDINGS_PATH = '/market-data/fundamentals/fund-holdings/get';

/** Path for fund files/documents. */
const FUND_FILES_PATH = '/market-data/fundamentals/fund-files/get';

/** Path for fund dividends. */
const FUND_DIVIDENDS_PATH = '/market-data/fundamentals/fund-dividends/get';

/** Path for fund brief/summary. */
const FUND_BRIEF_PATH = '/market-data/fundamentals/fund-brief/get';

/** Path for fund allocation data. */
const FUND_ALLOCATION_PATH = '/market-data/fundamentals/fund-allocations/get';

/** Path for financial indicators. */
const FINANCIALS_INDICATORS_PATH = '/market-data/fundamentals/indicators/get';

/** Path for financial income statements. */
const FINANCIALS_INCOME_PATH = '/market-data/fundamentals/income-statements/get';

/** Path for financial cash flow statements. */
const FINANCIALS_CASHFLOW_PATH = '/market-data/fundamentals/cash-flows/get';

/** Path for financial balance sheets. */
const FINANCIALS_BALANCE_SHEET_PATH = '/market-data/fundamentals/balance-sheets/get';

/** Path for financial alerts. */
const FINANCIALS_ALERT_PATH = '/market-data/fundamentals/financial-alerts/get';

// ─── Screener API Paths ──────────────────────────────────────────────────────

/** Path for gainers and losers screener. */
const SCREENER_GAINERS_LOSERS_PATH = '/market-data/screeners/gainers-losers/list';

/** Path for most active screener. */
const SCREENER_MOST_ACTIVE_PATH = '/market-data/screeners/top-actives/list';

/** Path for market sectors ranking. */
const SCREENER_MARKET_SECTORS_PATH = '/market-data/screeners/market-sectors/list';

/** Path for market sector detail. */
const SCREENER_MARKET_SECTORS_DETAIL_PATH = '/market-data/screeners/market-sectors/get';

/** Path for high-dividend ranking. */
const SCREENER_HIGH_DIVIDEND_PATH = '/market-data/screeners/high-dividend-ranks/list';

/** Path for 52-week high/low ranking. */
const SCREENER_52_WEEK_HIGH_LOW_PATH = '/market-data/screeners/week52-high-low/list';

// ─── Watchlist API Paths ─────────────────────────────────────────────────────

/** Path for listing all watchlists. */
const WATCHLIST_LIST_PATH = '/market-data/watchlists/list';

/** Path for creating a watchlist. */
const WATCHLIST_CREATE_PATH = '/market-data/watchlists/create';

/** Path for updating a watchlist. */
const WATCHLIST_UPDATE_PATH = '/market-data/watchlists/update';

/** Path for deleting a watchlist. */
const WATCHLIST_DELETE_PATH = '/market-data/watchlists/delete';

/** Path for listing instruments in a watchlist. */
const WATCHLIST_INSTRUMENTS_LIST_PATH = '/market-data/watchlists/instruments/list';

/** Path for adding instruments to a watchlist. */
const WATCHLIST_INSTRUMENTS_ADD_PATH = '/market-data/watchlists/instruments/add';

/** Path for removing instruments from a watchlist. */
const WATCHLIST_INSTRUMENTS_REMOVE_PATH = '/market-data/watchlists/instruments/remove';

/** Path for updating instruments in a watchlist. */
const WATCHLIST_INSTRUMENTS_UPDATE_PATH = '/market-data/watchlists/instruments/update';

// ─── Community API Paths ─────────────────────────────────────────────────────

/** Path for creating a community post. */
const COMMUNITY_POST_CREATE_PATH = '/market-data/communities/posts/create';

/** Path for creating a comment on a community post. */
const COMMUNITY_COMMENT_CREATE_PATH = '/market-data/communities/comments/create';

/** Path for listing stocks ranked by community activity. */
const COMMUNITY_HOT_STOCKS_PATH = '/market-data/communities/stock-rankings/list';

/** Path for listing community posts by symbol. */
const COMMUNITY_POSTS_BY_SYMBOL_PATH = '/market-data/communities/posts/symbols/list';

/** Path for getting a community post by identifier. */
const COMMUNITY_POST_GET_PATH = '/market-data/communities/posts/get';

/** Path for listing the current user's community posts. */
const COMMUNITY_MY_POSTS_PATH = '/market-data/communities/my-posts/list';

// ─── News API Paths ──────────────────────────────────────────────────────────

/** Path for stock-related news list. */
const NEWS_STOCK_NEWS_PATH = '/market-data/news/stock-news/list';

/** Path for US market news keyword search. */
const NEWS_SEARCH_PATH = '/market-data/news/search/list';

/** Path for news article detail. */
const NEWS_DETAIL_PATH = '/market-data/news/detail/get';

// ─── Screener (extra) API Paths ──────────────────────────────────────────────

/** Path for the fear and greed index. */
const SCREENER_FEAR_GREED_PATH = '/market-data/screeners/fear-greed-indexes/get';

/** Path for stock unusual activities. */
const SCREENER_UNUSUAL_ACTIVITIES_PATH = '/market-data/screeners/unusual-activities/list';

// ─── Fundamentals: Institution / Insider / Economic API Paths ────────────────

/** Path for institution search. */
const INSTITUTION_SEARCH_PATH = '/market-data/fundamentals/institutions/list';

/** Path for institution holdings. */
const INSTITUTION_HOLDINGS_PATH = '/market-data/fundamentals/institutions/holdings/list';

/** Path for institution holding changes. */
const INSTITUTION_HOLDING_CHANGES_PATH = '/market-data/fundamentals/institutions/holding-changes/list';

/** Path for insider transactions. */
const INSIDER_TRANSACTIONS_PATH = '/market-data/fundamentals/insider-transactions/list';

/** Path for insider holdings. */
const INSIDER_HOLDINGS_PATH = '/market-data/fundamentals/insider-holdings/get';

/** Path for economic calendars. */
const ECONOMIC_CALENDARS_PATH = '/market-data/fundamentals/economic-calendars/list';

/** Service type used for all data API endpoint resolution (shared with the trading API). */
const SERVICE_TYPE = 'api' as const;

// ─── Module Helpers ──────────────────────────────────────────────────────────

/**
 * Normalizes a raw v3 paginated response (`{ data, paginationKey }`) into the
 * SDK's {@link PaginatedResult} shape (`{ items, paginationKey }`).
 *
 * @param response - The raw response returned by the HTTP client.
 * @returns A normalized paginated result.
 */
function toPaginatedResult<T>(response: unknown): PaginatedResult<T> {
  const body = (response ?? {}) as { data?: T[]; paginationKey?: string };
  return {
    items: body.data ?? [],
    paginationKey: body.paginationKey,
  };
}

// ─── DataClient Class ────────────────────────────────────────────────────────

/**
 * Client for the Webull Market Data API.
 *
 * Implements the {@link IDataClient} interface, providing typed methods for
 * querying market data across stocks, options, futures, crypto, and event
 * contracts, plus fundamentals, screeners, and watchlists.
 *
 * All requests are signed and routed through the `api` service type,
 * which resolves to the trading API hostname for the configured region.
 *
 * @example
 * ```typescript
 * import { DataClient } from './data/data-client';
 *
 * const dataClient = new DataClient(httpClient);
 *
 * // Get 1-minute bars with extended session data
 * const bars = await dataClient.getBars({
 *   symbol: 'AAPL',
 *   category: 'US_STOCK',
 *   timespan: 'M1',
 *   count: 100,
 *   realTimeRequired: true,
 *   tradingSession: 'ALL',
 * });
 * ```
 */
export class DataClient implements IDataClient {
  /** The HTTP client used for making signed API requests. */
  private readonly httpClient: IHttpClient;

  /**
   * Creates a new DataClient instance.
   *
   * @param httpClient - The HTTP client for making signed requests. Must implement
   *   the {@link IHttpClient} interface (typically an instance of `HttpClient`).
   *
   * @throws {ValidationError} If httpClient is null or undefined.
   *
   * @example
   * ```typescript
   * const dataClient = new DataClient(httpClient);
   * ```
   */
  constructor(httpClient: IHttpClient) {
    if (!httpClient) {
      throw new ValidationError('httpClient is required to create a DataClient');
    }
    this.httpClient = httpClient;
  }

  // ─── Stock Market Data: Bars ─────────────────────────────────────────

  /**
   * Fetches candlestick bar data for a single symbol.
   *
   * Convenience wrapper over the batch bars endpoint. Sends a POST request to
   * `/market-data/stocks/bars/list` with a single-element symbols array.
   *
   * @param params - Request parameters including symbol, category, and timespan.
   * @returns A promise resolving to the bars response.
   * @throws {ValidationError} If required parameters (symbol, category, timespan) are missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const result = await dataClient.getBars({
   *   symbol: 'AAPL',
   *   category: 'US_STOCK',
   *   timespan: 'D',
   *   count: 30,
   * });
   * ```
   */
  async getBars(params: BarsRequest): Promise<BarsResponse> {
    this.validateRequired(params.symbol, 'symbol');
    this.validateRequired(params.category, 'category');
    this.validateRequired(params.timespan, 'timespan');

    const body: Record<string, unknown> = {
      symbols: [params.symbol],
      category: params.category,
      timespan: params.timespan,
    };
    if (params.count !== undefined) {
      body.count = params.count;
    }
    if (params.realTimeRequired !== undefined) {
      body.real_time_required = params.realTimeRequired;
    }
    if (params.tradingSession !== undefined) {
      body.trading_sessions = params.tradingSession;
    }
    if (params.startTime !== undefined) {
      body.start_time = params.startTime;
    }
    if (params.endTime !== undefined) {
      body.end_time = params.endTime;
    }
    if (params.adjustType !== undefined) {
      body.adjust_type = params.adjustType;
    }

    return this.httpClient.request<BarsResponse>({
      method: 'POST',
      path: BATCH_BARS_PATH,
      serviceType: SERVICE_TYPE,
      body,
    });
  }

  /**
   * Fetches candlestick bar data for multiple symbols in a single call.
   *
   * Sends a POST request to `/market-data/stocks/bars/list` with the parameters
   * in the request body.
   *
   * @param params - Request parameters including comma-separated symbols, category, and timespan.
   * @returns A promise resolving to the batch bars response with data keyed by symbol.
   * @throws {ValidationError} If required parameters (symbols, category, timespan) are missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const result = await dataClient.getBatchBars({
   *   symbols: 'AAPL,MSFT,GOOGL',
   *   category: 'US_STOCK',
   *   timespan: 'D',
   *   count: 10,
   * });
   * ```
   */
  async getBatchBars(params: BatchBarsRequest): Promise<BatchBarsResponse> {
    this.validateRequired(params.symbols, 'symbols');
    this.validateRequired(params.category, 'category');
    this.validateRequired(params.timespan, 'timespan');

    const body: Record<string, unknown> = {
      symbols: params.symbols.split(',').map((s) => s.trim()),
      category: params.category,
      timespan: params.timespan,
    };
    if (params.count !== undefined) {
      body.count = params.count;
    }
    if (params.realTimeRequired !== undefined) {
      body.real_time_required = params.realTimeRequired;
    }
    if (params.tradingSession !== undefined) {
      body.trading_sessions = params.tradingSession;
    }
    if (params.startTime !== undefined) {
      body.start_time = params.startTime;
    }
    if (params.endTime !== undefined) {
      body.end_time = params.endTime;
    }
    if (params.adjustType !== undefined) {
      body.adjust_type = params.adjustType;
    }

    return this.httpClient.request<BatchBarsResponse>({
      method: 'POST',
      path: BATCH_BARS_PATH,
      serviceType: SERVICE_TYPE,
      body,
    });
  }

  // ─── Stock Market Data: Quotes ───────────────────────────────────────

  /**
   * Fetches real-time quote with bid/ask depth for a single symbol.
   *
   * Calls `GET /market-data/stocks/depths/list`.
   *
   * @param params - Request parameters including symbol and category.
   * @returns A promise resolving to the quote response with bid/ask levels.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const quote = await dataClient.getQuote({
   *   symbol: 'AAPL',
   *   category: 'US_STOCK',
   *   depth: 5,
   *   overnightRequired: true,
   * });
   * ```
   */
  async getQuote(params: QuoteRequest): Promise<QuoteResponse> {
    this.validateRequired(params.symbol, 'symbol');
    this.validateRequired(params.category, 'category');

    return this.httpClient.request<QuoteResponse>({
      method: 'GET',
      path: QUOTES_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbol: params.symbol,
        category: params.category,
        depth: params.depth,
        overnight_required: this.boolToString(params.overnightRequired),
      },
    });
  }

  // ─── Stock Market Data: Snapshots ────────────────────────────────────

  /**
   * Fetches snapshot data for one or more symbols.
   *
   * Calls `GET /market-data/stocks/snapshots/list`.
   *
   * @param params - Request parameters including comma-separated symbols and category.
   * @returns A promise resolving to the snapshots response with data for each symbol.
   * @throws {ValidationError} If required parameters (symbols, category) are missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const result = await dataClient.getSnapshots({
   *   symbols: 'AAPL,MSFT',
   *   category: 'US_STOCK',
   *   extendHourRequired: true,
   * });
   * ```
   */
  async getSnapshots(params: SnapshotsRequest): Promise<Snapshot[]> {
    this.validateRequired(params.symbols, 'symbols');
    this.validateRequired(params.category, 'category');

    return this.httpClient.request<Snapshot[]>({
      method: 'GET',
      path: SNAPSHOTS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbols: params.symbols,
        category: params.category,
        extend_hour_required: this.boolToString(params.extendHourRequired),
        overnight_required: this.boolToString(params.overnightRequired),
      },
    });
  }

  // ─── Stock Market Data: Ticks ────────────────────────────────────────

  /**
   * Fetches tick-by-tick trade data for a single symbol.
   *
   * Calls `GET /market-data/stocks/ticks/list`.
   *
   * @param params - Request parameters including symbol and category.
   * @returns A promise resolving to the ticks response with trade data.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const result = await dataClient.getTicks({
   *   symbol: 'AAPL',
   *   category: 'US_STOCK',
   *   count: 50,
   *   tradingSession: 'CORE',
   * });
   * ```
   */
  async getTicks(params: TicksRequest): Promise<TicksResponse> {
    this.validateRequired(params.symbol, 'symbol');
    this.validateRequired(params.category, 'category');

    return this.httpClient.request<TicksResponse>({
      method: 'GET',
      path: TICKS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbol: params.symbol,
        category: params.category,
        count: params.count,
        trading_sessions: params.tradingSession,
      },
    });
  }

  // ─── Stock Market Data: Footprint ────────────────────────────────────

  /**
   * Fetches footprint data for one or more stock symbols.
   *
   * Calls `GET /market-data/stocks/footprints/list`. Footprint charts combine
   * price and volume information at each price level.
   *
   * @param params - Request parameters including symbols, category, timespan, and count.
   * @returns A promise resolving to an array of footprint items (one per symbol).
   * @throws {ValidationError} If required parameters (symbols, category, timespan, count) are missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const footprint = await dataClient.getFootprint({
   *   symbols: 'AAPL,MSFT',
   *   category: 'US_STOCK',
   *   timespan: 'M5',
   *   count: 20,
   * });
   * ```
   */
  async getFootprint(params: FootprintRequest): Promise<FootprintItem[]> {
    this.validateRequired(params.symbols, 'symbols');
    this.validateRequired(params.category, 'category');
    this.validateRequired(params.timespan, 'timespan');
    this.validateRequired(params.count, 'count');

    return this.httpClient.request<FootprintItem[]>({
      method: 'GET',
      path: FOOTPRINT_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbols: params.symbols,
        category: params.category,
        timespan: params.timespan,
        count: params.count,
        real_time_required: this.boolToString(params.realTimeRequired),
        trading_sessions: params.tradingSessions,
      },
    });
  }

  // ─── Stock Market Data: NOII ─────────────────────────────────────────

  /**
   * Fetches NOII (Net Order Imbalance Indicator) bar data.
   *
   * Calls `GET /market-data/stocks/noii-bars/list`.
   *
   * @param params - Request parameters including symbol, category, and imbalance action type.
   * @returns A promise resolving to an array of NOII bar data points.
   * @throws {ValidationError} If required parameters (symbol, category, imbalanceActionType) are missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const noiiBars = await dataClient.getNoiiBars({
   *   symbol: 'AAPL',
   *   category: 'US_STOCK',
   *   imbalanceActionType: 'OPEN',
   * });
   * ```
   */
  async getNoiiBars(params: NoiiBarsRequest): Promise<NoiiBar[]> {
    this.validateRequired(params.symbol, 'symbol');
    this.validateRequired(params.category, 'category');
    this.validateRequired(params.imbalanceActionType, 'imbalanceActionType');

    return this.httpClient.request<NoiiBar[]>({
      method: 'GET',
      path: NOII_BARS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbol: params.symbol,
        category: params.category,
        imbalance_action_type: params.imbalanceActionType,
      },
    });
  }

  /**
   * Fetches a NOII snapshot (current imbalance state).
   *
   * Calls `GET /market-data/stocks/noii-snapshots/list`.
   *
   * @param params - Request parameters including symbol, category, and imbalance action type.
   * @returns A promise resolving to the NOII snapshot response.
   * @throws {ValidationError} If required parameters (symbol, category, imbalanceActionType) are missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const snapshot = await dataClient.getNoiiSnapshot({
   *   symbol: 'AAPL',
   *   category: 'US_STOCK',
   *   imbalanceActionType: 'CLOSE',
   * });
   * ```
   */
  async getNoiiSnapshot(params: NoiiSnapshotRequest): Promise<NoiiSnapshotResponse> {
    this.validateRequired(params.symbol, 'symbol');
    this.validateRequired(params.category, 'category');
    this.validateRequired(params.imbalanceActionType, 'imbalanceActionType');

    return this.httpClient.request<NoiiSnapshotResponse>({
      method: 'GET',
      path: NOII_SNAPSHOT_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbol: params.symbol,
        category: params.category,
        imbalance_action_type: params.imbalanceActionType,
      },
    });
  }

  // ─── Futures ─────────────────────────────────────────────────────────

  /**
   * Fetches candlestick bar data for futures instruments.
   *
   * Calls `GET /market-data/futures/bars/list`.
   *
   * @param params - Request parameters including symbols, category, and timespan.
   * @returns A promise resolving to the bars response for futures.
   * @throws {ValidationError} If required parameters (symbols, category, timespan) are missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const result = await dataClient.getFuturesBars({
   *   symbols: 'ES,NQ',
   *   category: 'FUTURES',
   *   timespan: 'M5',
   *   count: 50,
   * });
   * ```
   */
  async getFuturesBars(params: FuturesBarsRequest): Promise<BarsResponse> {
    this.validateRequired(params.symbols, 'symbols');
    this.validateRequired(params.category, 'category');
    this.validateRequired(params.timespan, 'timespan');

    return this.httpClient.request<BarsResponse>({
      method: 'GET',
      path: FUTURES_BARS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbols: params.symbols,
        category: params.category,
        timespan: params.timespan,
        count: params.count,
        real_time_required: this.boolToString(params.realTimeRequired),
        start_time: params.startTime,
        end_time: params.endTime,
      },
    });
  }

  /**
   * Fetches snapshot data for futures instruments.
   *
   * Calls `GET /market-data/futures/snapshots/list`.
   *
   * @param params - Request parameters including symbols and category.
   * @returns A promise resolving to the snapshots response for futures.
   * @throws {ValidationError} If required parameters (symbols, category) are missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const result = await dataClient.getFuturesSnapshots({
   *   symbols: 'ES,NQ',
   *   category: 'FUTURES',
   * });
   * ```
   */
  async getFuturesSnapshots(params: FuturesSnapshotsRequest): Promise<Snapshot[]> {
    this.validateRequired(params.symbols, 'symbols');
    this.validateRequired(params.category, 'category');

    return this.httpClient.request<Snapshot[]>({
      method: 'GET',
      path: FUTURES_SNAPSHOTS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbols: params.symbols,
        category: params.category,
      },
    });
  }

  /**
   * Fetches order book depth for a futures instrument.
   *
   * Calls `GET /market-data/futures/depths/list`.
   *
   * @param params - Request parameters including symbol and category.
   * @returns A promise resolving to the depth response with bid/ask levels.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const depth = await dataClient.getFuturesDepth({
   *   symbol: 'ES',
   *   category: 'FUTURES',
   *   depth: 10,
   * });
   * ```
   */
  async getFuturesDepth(params: FuturesDepthRequest): Promise<DepthResponse> {
    this.validateRequired(params.symbol, 'symbol');
    this.validateRequired(params.category, 'category');

    return this.httpClient.request<DepthResponse>({
      method: 'GET',
      path: FUTURES_DEPTH_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbol: params.symbol,
        category: params.category,
        depth: params.depth,
      },
    });
  }

  /**
   * Fetches tick data for a futures instrument.
   *
   * Calls `GET /market-data/futures/ticks/list`.
   *
   * @param params - Request parameters including symbol and category.
   * @returns A promise resolving to the ticks response for futures.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const result = await dataClient.getFuturesTicks({
   *   symbol: 'ES',
   *   category: 'FUTURES',
   *   count: 30,
   * });
   * ```
   */
  async getFuturesTicks(params: FuturesTicksRequest): Promise<TicksResponse> {
    this.validateRequired(params.symbol, 'symbol');
    this.validateRequired(params.category, 'category');

    return this.httpClient.request<TicksResponse>({
      method: 'GET',
      path: FUTURES_TICKS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbol: params.symbol,
        category: params.category,
        count: params.count,
      },
    });
  }

  /**
   * Fetches footprint data for futures instruments.
   *
   * Calls `GET /market-data/futures/footprints/list`.
   *
   * @param params - Request parameters including symbols, category, timespan, and count.
   * @returns A promise resolving to an array of footprint items (one per symbol).
   * @throws {ValidationError} If required parameters (symbols, category, timespan, count) are missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const footprint = await dataClient.getFuturesFootprint({
   *   symbols: 'ES,NQ',
   *   category: 'FUTURES',
   *   timespan: 'M5',
   *   count: 20,
   * });
   * ```
   */
  async getFuturesFootprint(params: FuturesFootprintRequest): Promise<FootprintItem[]> {
    this.validateRequired(params.symbols, 'symbols');
    this.validateRequired(params.category, 'category');
    this.validateRequired(params.timespan, 'timespan');
    this.validateRequired(params.count, 'count');

    return this.httpClient.request<FootprintItem[]>({
      method: 'GET',
      path: FUTURES_FOOTPRINT_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbols: params.symbols,
        category: params.category,
        timespan: params.timespan,
        count: params.count,
        real_time_required: this.boolToString(params.realTimeRequired),
        trading_sessions: params.tradingSessions,
      },
    });
  }

  /**
   * Fetches futures products with an optional product class filter.
   *
   * Calls `GET /trading/instruments/futures/product-codes/list`.
   *
   * @param category - Market category (typically "FUTURES").
   * @param productClassId - Optional product class ID to filter by.
   * @returns A promise resolving to an array of futures products.
   * @throws {ValidationError} If the required parameter (category) is missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const products = await dataClient.getFuturesProducts('FUTURES', 'energy');
   * ```
   */
  async getFuturesProducts(category: string, productClassId?: string): Promise<FuturesProduct[]> {
    this.validateRequired(category, 'category');

    return this.httpClient.request<FuturesProduct[]>({
      method: 'GET',
      path: FUTURES_PRODUCTS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        category,
        product_class_id: productClassId,
      },
    });
  }

  /**
   * Fetches futures product classes.
   *
   * Calls `GET /trading/instruments/futures/product-classes/list`.
   *
   * @param category - Market category (typically "FUTURES").
   * @returns A promise resolving to an array of futures product classes.
   * @throws {ValidationError} If the required parameter (category) is missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const classes = await dataClient.getFuturesProductClasses('FUTURES');
   * ```
   */
  async getFuturesProductClasses(category: string): Promise<FuturesProductClass[]> {
    this.validateRequired(category, 'category');

    return this.httpClient.request<FuturesProductClass[]>({
      method: 'GET',
      path: FUTURES_PRODUCT_CLASSES_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        category,
      },
    });
  }

  /**
   * Fetches futures instruments (contracts) with optional filters.
   *
   * Calls `GET /trading/instruments/futures/contracts/list`.
   *
   * @param params - Request parameters including category and optional filters.
   * @returns A promise resolving to an array of futures instruments.
   * @throws {ValidationError} If the required parameter (category) is missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const instruments = await dataClient.getFuturesInstruments({
   *   category: 'FUTURES',
   *   code: 'ES',
   *   status: 'OC',
   * });
   * ```
   */
  async getFuturesInstruments(params: FuturesInstrumentsRequest): Promise<FuturesInstrument[]> {
    this.validateRequired(params.category, 'category');

    return this.httpClient.request<FuturesInstrument[]>({
      method: 'GET',
      path: FUTURES_INSTRUMENTS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbols: params.symbols,
        category: params.category,
        code: params.code,
        status: params.status,
      },
    });
  }

  // ─── Options ─────────────────────────────────────────────────────────

  /**
   * Fetches historical bars for option contracts.
   *
   * Calls `GET /market-data/options/bars/list`.
   *
   * @param params - Request parameters including symbols, category, and timespan.
   * @returns A promise resolving to an array of option bars.
   * @throws {ValidationError} If required parameters (symbols, category, timespan) are missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const bars = await dataClient.getOptionBars({
   *   symbols: 'AAPL260522C00300000',
   *   category: 'US_OPTION',
   *   timespan: 'D',
   *   count: 30,
   * });
   * ```
   */
  async getOptionBars(params: OptionBarsRequest): Promise<OptionBar[]> {
    this.validateRequired(params.symbols, 'symbols');
    this.validateRequired(params.category, 'category');
    this.validateRequired(params.timespan, 'timespan');

    return this.httpClient.request<OptionBar[]>({
      method: 'GET',
      path: OPTION_BARS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbols: params.symbols,
        category: params.category,
        timespan: params.timespan,
        count: params.count,
        real_time_required: this.boolToString(params.realTimeRequired),
      },
    });
  }

  /**
   * Fetches tick data for an option contract.
   *
   * Calls `GET /market-data/options/ticks/list`.
   *
   * @param params - Request parameters including symbol and category.
   * @returns A promise resolving to the option tick data.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const ticks = await dataClient.getOptionTicks({
   *   symbol: 'AAPL260522C00300000',
   *   category: 'US_OPTION',
   *   count: 50,
   * });
   * ```
   */
  async getOptionTicks(params: OptionTicksRequest): Promise<OptionTick> {
    this.validateRequired(params.symbol, 'symbol');
    this.validateRequired(params.category, 'category');

    return this.httpClient.request<OptionTick>({
      method: 'GET',
      path: OPTION_TICKS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbol: params.symbol,
        category: params.category,
        count: params.count,
      },
    });
  }

  /**
   * Fetches snapshot data for option contracts.
   *
   * Calls `GET /market-data/options/snapshots/list`.
   *
   * @param params - Request parameters including symbols and category.
   * @returns A promise resolving to an array of option snapshots.
   * @throws {ValidationError} If required parameters (symbols, category) are missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const snapshots = await dataClient.getOptionSnapshots({
   *   symbols: 'AAPL260522C00300000,AAPL260522P00300000',
   *   category: 'US_OPTION',
   * });
   * ```
   */
  async getOptionSnapshots(params: OptionSnapshotsRequest): Promise<OptionSnapshot[]> {
    this.validateRequired(params.symbols, 'symbols');
    this.validateRequired(params.category, 'category');

    return this.httpClient.request<OptionSnapshot[]>({
      method: 'GET',
      path: OPTION_SNAPSHOTS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbols: params.symbols,
        category: params.category,
      },
    });
  }

  /**
   * Fetches option contracts with cursor pagination.
   *
   * Calls `GET /trading/instruments/options/contracts/list`.
   *
   * @param params - Request parameters including category and optional filters.
   * @returns A page of option contracts plus the next cursor.
   * @throws {ValidationError} If the required parameter (category) is missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const page = await dataClient.getOptionContracts({
   *   category: 'US_OPTION',
   *   underlyingSymbols: 'AAPL',
   *   optionType: 'CALL',
   * });
   * ```
   */
  async getOptionContracts(params: OptionContractsRequest): Promise<PaginatedResult<OptionContract>> {
    this.validateRequired(params.category, 'category');

    const response = await this.httpClient.request<unknown>({
      method: 'GET',
      path: OPTION_CONTRACTS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        category: params.category,
        option_symbols: params.optionSymbols,
        underlying_symbols: params.underlyingSymbols,
        status: params.status,
        start_date: params.startDate,
        end_date: params.endDate,
        root_symbol: params.rootSymbol,
        option_type: params.optionType,
        style: params.style,
        strike_price_gte: params.strikePriceGte,
        strike_price_lte: params.strikePriceLte,
        ppind: params.ppind,
        show_deliverables: this.boolToString(params.showDeliverables),
        pagination_key: params.paginationKey,
      },
    });
    return toPaginatedResult<OptionContract>(response);
  }

  // ─── Crypto ──────────────────────────────────────────────────────────

  /**
   * Fetches candlestick bar data for crypto instruments.
   *
   * Calls `GET /market-data/crypto/bars/list`.
   *
   * @param params - Request parameters including symbols, category, and timespan.
   * @returns A promise resolving to the bars response for crypto.
   * @throws {ValidationError} If required parameters (symbols, category, timespan) are missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const result = await dataClient.getCryptoBars({
   *   symbols: 'BTCUSD,ETHUSD',
   *   category: 'US_CRYPTO',
   *   timespan: 'M60',
   *   count: 24,
   * });
   * ```
   */
  async getCryptoBars(params: CryptoBarsRequest): Promise<BarsResponse> {
    this.validateRequired(params.symbols, 'symbols');
    this.validateRequired(params.category, 'category');
    this.validateRequired(params.timespan, 'timespan');

    return this.httpClient.request<BarsResponse>({
      method: 'GET',
      path: CRYPTO_BARS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbols: params.symbols,
        category: params.category,
        timespan: params.timespan,
        count: params.count,
        real_time_required: this.boolToString(params.realTimeRequired),
        start_time: params.startTime,
        end_time: params.endTime,
      },
    });
  }

  /**
   * Fetches snapshot data for crypto instruments.
   *
   * Calls `GET /market-data/crypto/snapshots/list`.
   *
   * @param params - Request parameters including symbols and category.
   * @returns A promise resolving to the snapshots response for crypto.
   * @throws {ValidationError} If required parameters (symbols, category) are missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const result = await dataClient.getCryptoSnapshots({
   *   symbols: 'BTCUSD,ETHUSD',
   *   category: 'US_CRYPTO',
   * });
   * ```
   */
  async getCryptoSnapshots(params: CryptoSnapshotsRequest): Promise<Snapshot[]> {
    this.validateRequired(params.symbols, 'symbols');
    this.validateRequired(params.category, 'category');

    return this.httpClient.request<Snapshot[]>({
      method: 'GET',
      path: CRYPTO_SNAPSHOTS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbols: params.symbols,
        category: params.category,
      },
    });
  }

  /**
   * Fetches crypto instruments with cursor pagination.
   *
   * Calls `GET /trading/instruments/crypto/profiles/list`.
   *
   * @param params - Request parameters including category and optional filters.
   * @returns A page of crypto instruments plus the next cursor.
   * @throws {ValidationError} If the required parameter (category) is missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const page = await dataClient.getCryptoInstruments({
   *   category: 'US_CRYPTO',
   *   symbols: 'BTCUSD,ETHUSD',
   * });
   * ```
   */
  async getCryptoInstruments(params: CryptoInstrumentsRequest): Promise<PaginatedResult<CryptoInstrument>> {
    this.validateRequired(params.category, 'category');

    const response = await this.httpClient.request<unknown>({
      method: 'GET',
      path: CRYPTO_INSTRUMENTS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbols: params.symbols,
        category: params.category,
        status: params.status,
        pagination_key: params.paginationKey,
      },
    });
    return toPaginatedResult<CryptoInstrument>(response);
  }

  // ─── Event Contracts ─────────────────────────────────────────────────

  /**
   * Fetches the list of event categories.
   *
   * Calls `GET /trading/instruments/event-contracts/categories/list`.
   *
   * @returns A promise resolving to an array of event categories.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const categories = await dataClient.getEventCategories();
   * ```
   */
  async getEventCategories(): Promise<EventCategory[]> {
    return this.httpClient.request<EventCategory[]>({
      method: 'GET',
      path: EVENT_CATEGORIES_PATH,
      serviceType: SERVICE_TYPE,
    });
  }

  /**
   * Fetches an event series list with cursor pagination.
   *
   * Calls `GET /trading/instruments/event-contracts/series/list`.
   *
   * @param params - Request parameters including optional category, symbols, and cursor.
   * @returns A page of event series plus the next cursor.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const page = await dataClient.getEventSeriesList({ category: 'politics' });
   * ```
   */
  async getEventSeriesList(params: EventSeriesListRequest): Promise<PaginatedResult<EventSeries>> {
    const response = await this.httpClient.request<unknown>({
      method: 'GET',
      path: EVENT_SERIES_LIST_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        category: params.category,
        symbols: params.symbols,
        pagination_key: params.paginationKey,
      },
    });
    return toPaginatedResult<EventSeries>(response);
  }

  /**
   * Fetches events within a series.
   *
   * Calls `GET /trading/instruments/event-contracts/events/list`.
   *
   * @param params - Request parameters including optional series symbol and filters.
   * @returns A promise resolving to an array of events.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const events = await dataClient.getEventEvents({
   *   seriesSymbol: 'US_ELECTIONS_2024',
   *   status: 'ACTIVE',
   * });
   * ```
   */
  async getEventEvents(params: EventEventsRequest): Promise<EventEvent[]> {
    return this.httpClient.request<EventEvent[]>({
      method: 'GET',
      path: EVENT_EVENTS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        series_symbol: params.seriesSymbol,
        symbols: params.symbols,
        status: params.status,
      },
    });
  }

  /**
   * Fetches event market instruments with cursor pagination.
   *
   * Calls `GET /trading/instruments/event-contracts/markets/list`.
   *
   * @param params - Request parameters including optional filters and cursor.
   * @returns A page of event instruments plus the next cursor.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const page = await dataClient.getEventInstruments({
   *   seriesSymbol: 'US_ELECTIONS_2024',
   *   eventSymbol: 'PRES_WINNER',
   * });
   * ```
   */
  async getEventInstruments(params: EventInstrumentsRequest): Promise<PaginatedResult<EventInstrument>> {
    const response = await this.httpClient.request<unknown>({
      method: 'GET',
      path: EVENT_INSTRUMENTS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        series_symbol: params.seriesSymbol,
        event_symbol: params.eventSymbol,
        symbols: params.symbols,
        expiration_date_after: params.expirationDateAfter,
        pagination_key: params.paginationKey,
      },
    });
    return toPaginatedResult<EventInstrument>(response);
  }

  /**
   * Fetches snapshot data for event market instruments.
   *
   * Calls `GET /market-data/event-contracts/snapshots/list`.
   *
   * @param params - Request parameters including comma-separated symbols and optional category.
   * @returns A promise resolving to an array of event market snapshots.
   * @throws {ValidationError} If the required parameter (symbols) is missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const snapshots = await dataClient.getEventSnapshots({
   *   symbols: 'EVT_YES_PRES,EVT_NO_PRES',
   *   category: 'US_EVENT',
   * });
   * ```
   */
  async getEventSnapshots(params: EventSnapshotsRequest): Promise<EventSnapshot[]> {
    this.validateRequired(params.symbols, 'symbols');

    return this.httpClient.request<EventSnapshot[]>({
      method: 'GET',
      path: EVENT_SNAPSHOTS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbols: params.symbols,
        category: params.category,
      },
    });
  }

  /**
   * Fetches order book depth for an event market instrument.
   *
   * Calls `GET /market-data/event-contracts/depths/list`.
   *
   * @param params - Request parameters including symbol and optional category/depth.
   * @returns A promise resolving to the event depth response with bid/ask levels.
   * @throws {ValidationError} If the required parameter (symbol) is missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const depth = await dataClient.getEventDepth({ symbol: 'EVT_YES_PRES', depth: 5 });
   * ```
   */
  async getEventDepth(params: EventDepthRequest): Promise<EventDepthResponse> {
    this.validateRequired(params.symbol, 'symbol');

    return this.httpClient.request<EventDepthResponse>({
      method: 'GET',
      path: EVENT_DEPTH_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbol: params.symbol,
        category: params.category,
        depth: params.depth,
      },
    });
  }

  /**
   * Fetches candlestick bar data for event market instruments.
   *
   * Calls `GET /market-data/event-contracts/bars/list`.
   *
   * @param params - Request parameters including symbols, timespan, and optional filters.
   * @returns A promise resolving to an array of event bars items (per symbol).
   * @throws {ValidationError} If required parameters (symbols, timespan) are missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const barsData = await dataClient.getEventBars({
   *   symbols: 'EVT_YES_PRES,EVT_NO_PRES',
   *   timespan: 'M60',
   *   count: 24,
   * });
   * ```
   */
  async getEventBars(params: EventBarsRequest): Promise<EventBarsItem[]> {
    this.validateRequired(params.symbols, 'symbols');
    this.validateRequired(params.timespan, 'timespan');

    return this.httpClient.request<EventBarsItem[]>({
      method: 'GET',
      path: EVENT_BARS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbols: params.symbols,
        category: params.category,
        timespan: params.timespan,
        count: params.count,
        real_time_required: this.boolToString(params.realTimeRequired),
      },
    });
  }

  /**
   * Fetches tick data for an event market instrument.
   *
   * Calls `GET /market-data/event-contracts/ticks/list`.
   *
   * @param params - Request parameters including symbol and optional category/count.
   * @returns A promise resolving to the event ticks response with trade data.
   * @throws {ValidationError} If the required parameter (symbol) is missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const tickData = await dataClient.getEventTicks({ symbol: 'EVT_YES_PRES', count: 50 });
   * ```
   */
  async getEventTicks(params: EventTicksRequest): Promise<EventTicksResponse> {
    this.validateRequired(params.symbol, 'symbol');

    return this.httpClient.request<EventTicksResponse>({
      method: 'GET',
      path: EVENT_TICKS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbol: params.symbol,
        category: params.category,
        count: params.count,
      },
    });
  }

  // ─── Stock Instruments ───────────────────────────────────────────────

  /**
   * Fetches stock instrument metadata with cursor pagination.
   *
   * Calls `GET /trading/instruments/stocks/profiles/list`. Query specific
   * symbols or browse instruments by category with an opaque cursor.
   *
   * @param params - Request parameters including category and optional filters/cursor.
   * @returns A page of instrument metadata plus the next cursor.
   * @throws {ValidationError} If the required parameter (category) is missing.
   * @throws {ApiError} If the server returns a non-2xx response.
   * @throws {NetworkError} If a connection or timeout failure occurs.
   *
   * @example
   * ```typescript
   * const page = await dataClient.getInstruments({
   *   category: 'US_STOCK',
   *   symbols: 'AAPL,MSFT',
   * });
   * ```
   */
  async getInstruments(params: InstrumentsRequest): Promise<PaginatedResult<InstrumentInfo>> {
    this.validateRequired(params.category, 'category');

    const response = await this.httpClient.request<unknown>({
      method: 'GET',
      path: INSTRUMENTS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbols: params.symbols,
        category: params.category,
        status: params.status,
        sub_category: params.subCategory,
        pagination_key: params.paginationKey,
      },
    });
    return toPaginatedResult<InstrumentInfo>(response);
  }

  // ─── Fundamentals ────────────────────────────────────────────────────

  /**
   * Fetches company profile information for a symbol.
   *
   * Calls `GET /market-data/fundamentals/company-profiles/get`.
   *
   * @param symbol - Ticker symbol (e.g., "AAPL").
   * @param category - Market category (e.g., "US_STOCK").
   * @returns A promise resolving to the company profile data.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   */
  async getCompanyProfile(symbol: string, category: string): Promise<CompanyProfile> {
    this.validateRequired(symbol, 'symbol');
    this.validateRequired(category, 'category');

    return this.httpClient.request<CompanyProfile>({
      method: 'GET',
      path: COMPANY_PROFILE_PATH,
      serviceType: SERVICE_TYPE,
      query: { symbol, category },
    });
  }

  /**
   * Fetches analyst target price data for a symbol.
   *
   * Calls `GET /market-data/fundamentals/analysis/target-prices/get`.
   *
   * @param symbol - Ticker symbol.
   * @param category - Market category.
   * @returns A promise resolving to the analyst target price data.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   */
  async getAnalystTargetPrice(symbol: string, category: string): Promise<AnalystTargetPrice> {
    this.validateRequired(symbol, 'symbol');
    this.validateRequired(category, 'category');

    return this.httpClient.request<AnalystTargetPrice>({
      method: 'GET',
      path: ANALYST_TARGET_PRICE_PATH,
      serviceType: SERVICE_TYPE,
      query: { symbol, category },
    });
  }

  /**
   * Fetches analyst rating data for a symbol.
   *
   * Calls `GET /market-data/fundamentals/analysis/ratings/get`.
   *
   * @param symbol - Ticker symbol.
   * @param category - Market category.
   * @returns A promise resolving to the analyst rating data.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   */
  async getAnalystRating(symbol: string, category: string): Promise<AnalystRating> {
    this.validateRequired(symbol, 'symbol');
    this.validateRequired(category, 'category');

    return this.httpClient.request<AnalystRating>({
      method: 'GET',
      path: ANALYST_RATING_PATH,
      serviceType: SERVICE_TYPE,
      query: { symbol, category },
    });
  }

  /**
   * Fetches capital flow data for a symbol.
   *
   * Calls `GET /market-data/fundamentals/capital-flows/get`.
   *
   * @param symbol - Ticker symbol.
   * @param category - Market category.
   * @param count - Optional number of periods to return.
   * @returns A promise resolving to an array of capital flow data points.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   */
  async getCapitalFlow(symbol: string, category: string, count?: number): Promise<CapitalFlow[]> {
    this.validateRequired(symbol, 'symbol');
    this.validateRequired(category, 'category');

    return this.httpClient.request<CapitalFlow[]>({
      method: 'GET',
      path: CAPITAL_FLOW_PATH,
      serviceType: SERVICE_TYPE,
      query: { symbol, category, count },
    });
  }

  /**
   * Fetches industry comparison data for a symbol.
   *
   * Calls `GET /market-data/fundamentals/industry-comparisons/get`.
   *
   * @param symbol - Ticker symbol.
   * @param category - Market category.
   * @param sortBy - Optional sort field.
   * @returns A promise resolving to an array of industry comparison entries.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   */
  async getIndustryComparison(
    symbol: string,
    category: string,
    sortBy?: string,
  ): Promise<IndustryComparison[]> {
    this.validateRequired(symbol, 'symbol');
    this.validateRequired(category, 'category');

    return this.httpClient.request<IndustryComparison[]>({
      method: 'GET',
      path: INDUSTRY_COMPARISON_PATH,
      serviceType: SERVICE_TYPE,
      query: { symbol, category, sort_by: sortBy },
    });
  }

  /**
   * Fetches SEC filings for a symbol.
   *
   * Calls `GET /market-data/fundamentals/filings/list`.
   *
   * @param symbol - Ticker symbol.
   * @param category - Market category.
   * @returns A promise resolving to an array of SEC filings.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   */
  async getSecFilings(symbol: string, category: string): Promise<SecFiling[]> {
    this.validateRequired(symbol, 'symbol');
    this.validateRequired(category, 'category');

    return this.httpClient.request<SecFiling[]>({
      method: 'GET',
      path: SEC_FILINGS_PATH,
      serviceType: SERVICE_TYPE,
      query: { symbol, category },
    });
  }

  /**
   * Fetches the earnings calendar for a symbol.
   *
   * Calls `GET /market-data/fundamentals/earnings-calendars/list`.
   *
   * @param symbol - Ticker symbol.
   * @param category - Market category.
   * @returns A promise resolving to an array of earnings calendar entries.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   */
  async getEarningsCalendar(symbol: string, category: string): Promise<EarningsCalendar[]> {
    this.validateRequired(symbol, 'symbol');
    this.validateRequired(category, 'category');

    return this.httpClient.request<EarningsCalendar[]>({
      method: 'GET',
      path: EARNINGS_CALENDAR_PATH,
      serviceType: SERVICE_TYPE,
      query: { symbol, category },
    });
  }

  /**
   * Fetches the dividend calendar for a symbol.
   *
   * Calls `GET /market-data/fundamentals/dividend-calendars/list`.
   *
   * @param symbol - Ticker symbol.
   * @param category - Market category.
   * @returns A promise resolving to an array of dividend calendar entries.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   */
  async getDividendCalendar(symbol: string, category: string): Promise<DividendCalendar[]> {
    this.validateRequired(symbol, 'symbol');
    this.validateRequired(category, 'category');

    return this.httpClient.request<DividendCalendar[]>({
      method: 'GET',
      path: DIVIDEND_CALENDAR_PATH,
      serviceType: SERVICE_TYPE,
      query: { symbol, category },
    });
  }

  /**
   * Fetches forecast EPS data for a symbol.
   *
   * Calls `GET /market-data/fundamentals/forecast-eps/get`.
   *
   * @param symbol - Ticker symbol.
   * @param category - Market category.
   * @returns A promise resolving to an array of forecast EPS entries.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   */
  async getForecastEps(symbol: string, category: string): Promise<ForecastEps[]> {
    this.validateRequired(symbol, 'symbol');
    this.validateRequired(category, 'category');

    return this.httpClient.request<ForecastEps[]>({
      method: 'GET',
      path: FORECAST_EPS_PATH,
      serviceType: SERVICE_TYPE,
      query: { symbol, category },
    });
  }

  /**
   * Fetches fund split data for a symbol.
   *
   * Calls `GET /market-data/fundamentals/fund-splits/get`.
   *
   * @param symbol - Fund symbol.
   * @param category - Market category.
   * @returns A promise resolving to an array of fund split entries.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   */
  async getFundSplits(symbol: string, category: string): Promise<FundSplit[]> {
    this.validateRequired(symbol, 'symbol');
    this.validateRequired(category, 'category');

    return this.httpClient.request<FundSplit[]>({
      method: 'GET',
      path: FUND_SPLITS_PATH,
      serviceType: SERVICE_TYPE,
      query: { symbol, category },
    });
  }

  /**
   * Fetches fund rating data for a symbol.
   *
   * Calls `GET /market-data/fundamentals/fund-ratings/get`.
   *
   * @param symbol - Fund symbol.
   * @param category - Market category.
   * @returns A promise resolving to an array of fund rating entries.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   */
  async getFundRating(symbol: string, category: string): Promise<FundRating[]> {
    this.validateRequired(symbol, 'symbol');
    this.validateRequired(category, 'category');

    return this.httpClient.request<FundRating[]>({
      method: 'GET',
      path: FUND_RATING_PATH,
      serviceType: SERVICE_TYPE,
      query: { symbol, category },
    });
  }

  /**
   * Fetches fund performance data for a symbol.
   *
   * Calls `GET /market-data/fundamentals/fund-performances/get`.
   *
   * @param symbol - Fund symbol.
   * @param category - Market category.
   * @returns A promise resolving to an array of fund performance entries.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   */
  async getFundPerformance(symbol: string, category: string): Promise<FundPerformance[]> {
    this.validateRequired(symbol, 'symbol');
    this.validateRequired(category, 'category');

    return this.httpClient.request<FundPerformance[]>({
      method: 'GET',
      path: FUND_PERFORMANCE_PATH,
      serviceType: SERVICE_TYPE,
      query: { symbol, category },
    });
  }

  /**
   * Fetches fund net value data for a symbol.
   *
   * Calls `GET /market-data/fundamentals/fund-net-values/get`.
   *
   * @param symbol - Fund symbol.
   * @param category - Market category.
   * @param lastDate - Optional cursor date for the previous page.
   * @param count - Optional number of entries to return.
   * @returns A promise resolving to an array of fund net value entries.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   */
  async getFundNetValue(
    symbol: string,
    category: string,
    lastDate?: string,
    count?: number,
  ): Promise<FundNetValue[]> {
    this.validateRequired(symbol, 'symbol');
    this.validateRequired(category, 'category');

    return this.httpClient.request<FundNetValue[]>({
      method: 'GET',
      path: FUND_NET_VALUE_PATH,
      serviceType: SERVICE_TYPE,
      query: { symbol, category, last_date: lastDate, count },
    });
  }

  /**
   * Fetches fund holdings for a symbol.
   *
   * Calls `GET /market-data/fundamentals/fund-holdings/get`.
   *
   * @param symbol - Fund symbol.
   * @param category - Market category.
   * @returns A promise resolving to an array of fund holdings.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   */
  async getFundHoldings(symbol: string, category: string): Promise<FundHolding[]> {
    this.validateRequired(symbol, 'symbol');
    this.validateRequired(category, 'category');

    return this.httpClient.request<FundHolding[]>({
      method: 'GET',
      path: FUND_HOLDINGS_PATH,
      serviceType: SERVICE_TYPE,
      query: { symbol, category },
    });
  }

  /**
   * Fetches fund files/documents for a symbol.
   *
   * Calls `GET /market-data/fundamentals/fund-files/get`.
   *
   * @param symbol - Fund symbol.
   * @param category - Market category.
   * @returns A promise resolving to an array of fund files.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   */
  async getFundFiles(symbol: string, category: string): Promise<FundFile[]> {
    this.validateRequired(symbol, 'symbol');
    this.validateRequired(category, 'category');

    return this.httpClient.request<FundFile[]>({
      method: 'GET',
      path: FUND_FILES_PATH,
      serviceType: SERVICE_TYPE,
      query: { symbol, category },
    });
  }

  /**
   * Fetches fund dividends for a symbol with cursor pagination.
   *
   * Calls `GET /market-data/fundamentals/fund-dividends/get`.
   *
   * @param symbol - Fund symbol.
   * @param category - Market category.
   * @param paginationKey - Cursor from the previous page. Omit for the first page.
   * @returns A page of fund dividends plus the next cursor.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   */
  async getFundDividends(
    symbol: string,
    category: string,
    paginationKey?: string,
  ): Promise<PaginatedResult<FundDividend>> {
    this.validateRequired(symbol, 'symbol');
    this.validateRequired(category, 'category');

    const response = await this.httpClient.request<unknown>({
      method: 'GET',
      path: FUND_DIVIDENDS_PATH,
      serviceType: SERVICE_TYPE,
      query: { symbol, category, pagination_key: paginationKey },
    });
    return toPaginatedResult<FundDividend>(response);
  }

  /**
   * Fetches fund brief/summary for a symbol.
   *
   * Calls `GET /market-data/fundamentals/fund-brief/get`.
   *
   * @param symbol - Fund symbol.
   * @param category - Market category.
   * @returns A promise resolving to the fund brief data.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   */
  async getFundBrief(symbol: string, category: string): Promise<FundBrief> {
    this.validateRequired(symbol, 'symbol');
    this.validateRequired(category, 'category');

    return this.httpClient.request<FundBrief>({
      method: 'GET',
      path: FUND_BRIEF_PATH,
      serviceType: SERVICE_TYPE,
      query: { symbol, category },
    });
  }

  /**
   * Fetches fund allocation data for a symbol.
   *
   * Calls `GET /market-data/fundamentals/fund-allocations/get`.
   *
   * @param symbol - Fund symbol.
   * @param category - Market category.
   * @returns A promise resolving to an array of fund allocation entries.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   */
  async getFundAllocation(symbol: string, category: string): Promise<FundAllocation[]> {
    this.validateRequired(symbol, 'symbol');
    this.validateRequired(category, 'category');

    return this.httpClient.request<FundAllocation[]>({
      method: 'GET',
      path: FUND_ALLOCATION_PATH,
      serviceType: SERVICE_TYPE,
      query: { symbol, category },
    });
  }

  /**
   * Fetches financial indicators for a symbol.
   *
   * Calls `GET /market-data/fundamentals/indicators/get`.
   *
   * @param symbol - Ticker symbol.
   * @param category - Market category.
   * @param type - Optional report type filter (e.g., annual/quarterly).
   * @param count - Optional number of periods to return.
   * @returns A promise resolving to an array of financial indicator entries.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   */
  async getFinancialsIndicators(
    symbol: string,
    category: string,
    type?: string,
    count?: number,
  ): Promise<FinancialIndicators[]> {
    this.validateRequired(symbol, 'symbol');
    this.validateRequired(category, 'category');

    return this.httpClient.request<FinancialIndicators[]>({
      method: 'GET',
      path: FINANCIALS_INDICATORS_PATH,
      serviceType: SERVICE_TYPE,
      query: { symbol, category, type, count },
    });
  }

  /**
   * Fetches income statements for a symbol.
   *
   * Calls `GET /market-data/fundamentals/income-statements/get`.
   *
   * @param symbol - Ticker symbol.
   * @param category - Market category.
   * @param type - Optional report type filter.
   * @param count - Optional number of periods to return.
   * @returns A promise resolving to an array of income statement entries.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   */
  async getFinancialsIncome(
    symbol: string,
    category: string,
    type?: string,
    count?: number,
  ): Promise<FinancialIncome[]> {
    this.validateRequired(symbol, 'symbol');
    this.validateRequired(category, 'category');

    return this.httpClient.request<FinancialIncome[]>({
      method: 'GET',
      path: FINANCIALS_INCOME_PATH,
      serviceType: SERVICE_TYPE,
      query: { symbol, category, type, count },
    });
  }

  /**
   * Fetches cash flow statements for a symbol.
   *
   * Calls `GET /market-data/fundamentals/cash-flows/get`.
   *
   * @param symbol - Ticker symbol.
   * @param category - Market category.
   * @param type - Optional report type filter.
   * @param count - Optional number of periods to return.
   * @returns A promise resolving to an array of cash flow statement entries.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   */
  async getFinancialsCashflow(
    symbol: string,
    category: string,
    type?: string,
    count?: number,
  ): Promise<FinancialCashflow[]> {
    this.validateRequired(symbol, 'symbol');
    this.validateRequired(category, 'category');

    return this.httpClient.request<FinancialCashflow[]>({
      method: 'GET',
      path: FINANCIALS_CASHFLOW_PATH,
      serviceType: SERVICE_TYPE,
      query: { symbol, category, type, count },
    });
  }

  /**
   * Fetches balance sheets for a symbol.
   *
   * Calls `GET /market-data/fundamentals/balance-sheets/get`.
   *
   * @param symbol - Ticker symbol.
   * @param category - Market category.
   * @param type - Optional report type filter.
   * @param count - Optional number of periods to return.
   * @returns A promise resolving to an array of balance sheet entries.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   */
  async getFinancialsBalanceSheet(
    symbol: string,
    category: string,
    type?: string,
    count?: number,
  ): Promise<FinancialBalanceSheet[]> {
    this.validateRequired(symbol, 'symbol');
    this.validateRequired(category, 'category');

    return this.httpClient.request<FinancialBalanceSheet[]>({
      method: 'GET',
      path: FINANCIALS_BALANCE_SHEET_PATH,
      serviceType: SERVICE_TYPE,
      query: { symbol, category, type, count },
    });
  }

  /**
   * Fetches financial alerts for a symbol.
   *
   * Calls `GET /market-data/fundamentals/financial-alerts/get`.
   *
   * @param symbol - Ticker symbol.
   * @param category - Market category.
   * @returns A promise resolving to an array of financial alert entries.
   * @throws {ValidationError} If required parameters (symbol, category) are missing.
   */
  async getFinancialsAlert(symbol: string, category: string): Promise<FinancialAlert[]> {
    this.validateRequired(symbol, 'symbol');
    this.validateRequired(category, 'category');

    return this.httpClient.request<FinancialAlert[]>({
      method: 'GET',
      path: FINANCIALS_ALERT_PATH,
      serviceType: SERVICE_TYPE,
      query: { symbol, category },
    });
  }

  // ─── Screeners ───────────────────────────────────────────────────────

  /**
   * Fetches gainers and losers from the screener.
   *
   * Calls `GET /market-data/screeners/gainers-losers/list`.
   *
   * @param params - Request parameters including rank type, category, and sort options.
   * @returns A promise resolving to an array of ranked stocks.
   * @throws {ValidationError} If required parameters (rankType, category, sortBy) are missing.
   *
   * @example
   * ```typescript
   * const gainers = await dataClient.getGainersLosers({
   *   rankType: 'GAINER',
   *   category: 'US_STOCK',
   *   sortBy: 'change_ratio',
   *   direction: 'DESC',
   * });
   * ```
   */
  async getGainersLosers(params: GainersLosersRequest): Promise<ScreenerStock[]> {
    this.validateRequired(params.rankType, 'rankType');
    this.validateRequired(params.category, 'category');
    this.validateRequired(params.sortBy, 'sortBy');

    return this.httpClient.request<ScreenerStock[]>({
      method: 'GET',
      path: SCREENER_GAINERS_LOSERS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        rank_type: params.rankType,
        category: params.category,
        sort_by: params.sortBy,
        direction: params.direction,
      },
    });
  }

  /**
   * Fetches the most active instruments from the screener.
   *
   * Calls `GET /market-data/screeners/top-actives/list`.
   *
   * @param params - Request parameters including category and optional sort/filter options.
   * @returns A promise resolving to an array of ranked stocks.
   * @throws {ValidationError} If the required parameter (category) is missing.
   *
   * @example
   * ```typescript
   * const active = await dataClient.getMostActive({
   *   category: 'US_STOCK',
   *   sortBy: 'volume',
   * });
   * ```
   */
  async getMostActive(params: MostActiveRequest): Promise<ScreenerStock[]> {
    this.validateRequired(params.category, 'category');

    return this.httpClient.request<ScreenerStock[]>({
      method: 'GET',
      path: SCREENER_MOST_ACTIVE_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        category: params.category,
        rank_type: params.rankType,
        sort_by: params.sortBy,
        direction: params.direction,
      },
    });
  }

  /**
   * Fetches market sectors ranking with cursor pagination.
   *
   * Calls `GET /market-data/screeners/market-sectors/list`.
   *
   * @param params - Request parameters including category and optional filters/cursor.
   * @returns A page of market sectors plus the next cursor.
   * @throws {ValidationError} If the required parameter (category) is missing.
   *
   * @example
   * ```typescript
   * const page = await dataClient.getMarketSectors({ category: 'US_STOCK', period: '1D' });
   * ```
   */
  async getMarketSectors(params: MarketSectorsRequest): Promise<PaginatedResult<MarketSector>> {
    this.validateRequired(params.category, 'category');

    const response = await this.httpClient.request<unknown>({
      method: 'GET',
      path: SCREENER_MARKET_SECTORS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        category: params.category,
        agg_type: params.aggType,
        period: params.period,
        direction: params.direction,
        pagination_key: params.paginationKey,
      },
    });
    return toPaginatedResult<MarketSector>(response);
  }

  /**
   * Fetches the detail of a market sector with cursor pagination.
   *
   * Calls `GET /market-data/screeners/market-sectors/get`.
   *
   * @param params - Request parameters including sector ID, category, and optional filters/cursor.
   * @returns A page of market sector constituents plus the next cursor.
   * @throws {ValidationError} If required parameters (sectorId, category) are missing.
   *
   * @example
   * ```typescript
   * const page = await dataClient.getMarketSectorsDetail({
   *   sectorId: 'tech',
   *   category: 'US_STOCK',
   * });
   * ```
   */
  async getMarketSectorsDetail(
    params: MarketSectorsDetailRequest,
  ): Promise<PaginatedResult<MarketSectorDetail>> {
    this.validateRequired(params.sectorId, 'sectorId');
    this.validateRequired(params.category, 'category');

    const response = await this.httpClient.request<unknown>({
      method: 'GET',
      path: SCREENER_MARKET_SECTORS_DETAIL_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        sector_id: params.sectorId,
        category: params.category,
        period: params.period,
        sort_by: params.sortBy,
        direction: params.direction,
        pagination_key: params.paginationKey,
      },
    });
    return toPaginatedResult<MarketSectorDetail>(response);
  }

  /**
   * Fetches the high-dividend ranking.
   *
   * Calls `GET /market-data/screeners/high-dividend-ranks/list`.
   *
   * @param params - Request parameters including category and optional sort options.
   * @returns A promise resolving to an array of high-dividend stocks.
   * @throws {ValidationError} If the required parameter (category) is missing.
   *
   * @example
   * ```typescript
   * const stocks = await dataClient.getHighDividend({ category: 'US_STOCK', sortBy: 'dividend_yield' });
   * ```
   */
  async getHighDividend(params: HighDividendRequest): Promise<HighDividendStock[]> {
    this.validateRequired(params.category, 'category');

    return this.httpClient.request<HighDividendStock[]>({
      method: 'GET',
      path: SCREENER_HIGH_DIVIDEND_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        category: params.category,
        sort_by: params.sortBy,
        direction: params.direction,
      },
    });
  }

  /**
   * Fetches the 52-week high/low ranking.
   *
   * Calls `GET /market-data/screeners/week52-high-low/list`.
   *
   * @param params - Request parameters including rank type, category, and optional sort options.
   * @returns A promise resolving to an array of 52-week high/low stocks.
   * @throws {ValidationError} If required parameters (rankType, category) are missing.
   *
   * @example
   * ```typescript
   * const stocks = await dataClient.get52WeekHighLow({ rankType: 'HIGH', category: 'US_STOCK' });
   * ```
   */
  async get52WeekHighLow(params: FiftyTwoWeekRequest): Promise<FiftyTwoWeekStock[]> {
    this.validateRequired(params.rankType, 'rankType');
    this.validateRequired(params.category, 'category');

    return this.httpClient.request<FiftyTwoWeekStock[]>({
      method: 'GET',
      path: SCREENER_52_WEEK_HIGH_LOW_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        rank_type: params.rankType,
        category: params.category,
        sort_by: params.sortBy,
        direction: params.direction,
      },
    });
  }

  // ─── Watchlists ──────────────────────────────────────────────────────

  /**
   * Fetches all watchlists for the current user.
   *
   * Calls `GET /market-data/watchlists/list`.
   *
   * @returns A promise resolving to an array of watchlists.
   */
  async getWatchlists(): Promise<Watchlist[]> {
    return this.httpClient.request<Watchlist[]>({
      method: 'GET',
      path: WATCHLIST_LIST_PATH,
      serviceType: SERVICE_TYPE,
    });
  }

  /**
   * Creates a new watchlist.
   *
   * Calls `POST /market-data/watchlists/create`.
   *
   * @param name - The name for the new watchlist.
   * @param sort - Optional sort order for the watchlist.
   * @returns A promise resolving to the create response with the new watchlist ID.
   * @throws {ValidationError} If the required parameter (name) is missing.
   */
  async createWatchlist(name: string, sort?: number): Promise<CreateWatchlistResponse> {
    this.validateRequired(name, 'name');

    const body: Record<string, unknown> = { name };
    if (sort !== undefined) {
      body.sort = sort;
    }

    return this.httpClient.request<CreateWatchlistResponse>({
      method: 'POST',
      path: WATCHLIST_CREATE_PATH,
      serviceType: SERVICE_TYPE,
      body,
    });
  }

  /**
   * Updates an existing watchlist's name or sort order.
   *
   * Calls `POST /market-data/watchlists/update`.
   *
   * @param watchlistId - The ID of the watchlist to update.
   * @param name - Optional new name for the watchlist.
   * @param sort - Optional new sort order.
   * @returns A promise that resolves when the update is complete.
   * @throws {ValidationError} If the required parameter (watchlistId) is missing.
   */
  async updateWatchlist(watchlistId: string, name?: string, sort?: number): Promise<void> {
    this.validateRequired(watchlistId, 'watchlistId');

    const body: Record<string, unknown> = { watchlist_id: watchlistId };
    if (name !== undefined) {
      body.name = name;
    }
    if (sort !== undefined) {
      body.sort = sort;
    }

    await this.httpClient.request<void>({
      method: 'POST',
      path: WATCHLIST_UPDATE_PATH,
      serviceType: SERVICE_TYPE,
      body,
    });
  }

  /**
   * Deletes a watchlist by ID.
   *
   * Calls `POST /market-data/watchlists/delete`.
   *
   * @param watchlistId - The ID of the watchlist to delete.
   * @returns A promise that resolves when the deletion is complete.
   * @throws {ValidationError} If the required parameter (watchlistId) is missing.
   */
  async deleteWatchlist(watchlistId: string): Promise<void> {
    this.validateRequired(watchlistId, 'watchlistId');

    await this.httpClient.request<void>({
      method: 'POST',
      path: WATCHLIST_DELETE_PATH,
      serviceType: SERVICE_TYPE,
      body: { watchlist_id: watchlistId },
    });
  }

  /**
   * Fetches instruments in a specific watchlist.
   *
   * Calls `GET /market-data/watchlists/instruments/list`.
   *
   * @param watchlistId - The ID of the watchlist to query.
   * @returns A promise resolving to the watchlist instruments response.
   * @throws {ValidationError} If the required parameter (watchlistId) is missing.
   */
  async getWatchlistInstruments(watchlistId: string): Promise<WatchlistInstrumentsResponse> {
    this.validateRequired(watchlistId, 'watchlistId');

    return this.httpClient.request<WatchlistInstrumentsResponse>({
      method: 'GET',
      path: WATCHLIST_INSTRUMENTS_LIST_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        watchlist_id: watchlistId,
      },
    });
  }

  /**
   * Adds instruments to a watchlist.
   *
   * Calls `POST /market-data/watchlists/instruments/add`.
   *
   * @param watchlistId - The ID of the watchlist to add instruments to.
   * @param instruments - Array of instruments to add (symbol and category required).
   * @returns A promise that resolves when the instruments are added.
   * @throws {ValidationError} If required parameters (watchlistId, instruments) are missing.
   */
  async addWatchlistInstruments(
    watchlistId: string,
    instruments: WatchlistInstrumentItem[],
  ): Promise<void> {
    this.validateRequired(watchlistId, 'watchlistId');
    this.validateRequired(instruments, 'instruments');

    await this.httpClient.request<void>({
      method: 'POST',
      path: WATCHLIST_INSTRUMENTS_ADD_PATH,
      serviceType: SERVICE_TYPE,
      body: {
        watchlist_id: watchlistId,
        instruments,
      },
    });
  }

  /**
   * Removes instruments from a watchlist.
   *
   * Calls `POST /market-data/watchlists/instruments/remove`.
   *
   * @param watchlistId - The ID of the watchlist to remove instruments from.
   * @param instruments - Array of instruments to remove (symbol and category required).
   * @returns A promise that resolves when the instruments are removed.
   * @throws {ValidationError} If required parameters (watchlistId, instruments) are missing.
   */
  async removeWatchlistInstruments(
    watchlistId: string,
    instruments: WatchlistInstrumentItem[],
  ): Promise<void> {
    this.validateRequired(watchlistId, 'watchlistId');
    this.validateRequired(instruments, 'instruments');

    await this.httpClient.request<void>({
      method: 'POST',
      path: WATCHLIST_INSTRUMENTS_REMOVE_PATH,
      serviceType: SERVICE_TYPE,
      body: {
        watchlist_id: watchlistId,
        instruments,
      },
    });
  }

  /**
   * Updates (replaces) the instrument list in a watchlist.
   *
   * Calls `POST /market-data/watchlists/instruments/update`. This performs a full
   * replacement of the watchlist's instrument list.
   *
   * @param watchlistId - The ID of the watchlist to update.
   * @param instruments - New array of instruments (replaces existing list).
   * @returns A promise that resolves when the instruments are updated.
   * @throws {ValidationError} If required parameters (watchlistId, instruments) are missing.
   */
  async updateWatchlistInstruments(
    watchlistId: string,
    instruments: WatchlistInstrumentItem[],
  ): Promise<void> {
    this.validateRequired(watchlistId, 'watchlistId');
    this.validateRequired(instruments, 'instruments');

    await this.httpClient.request<void>({
      method: 'POST',
      path: WATCHLIST_INSTRUMENTS_UPDATE_PATH,
      serviceType: SERVICE_TYPE,
      body: {
        watchlist_id: watchlistId,
        instruments,
      },
    });
  }

  // ─── Community ───────────────────────────────────────────────────────

  /**
   * Creates a plain-text community post.
   *
   * Calls `POST /market-data/communities/posts/create`.
   *
   * @param params - The post content and optional symbol/category.
   * @returns A promise resolving to the created post identifier.
   * @throws {ValidationError} If `text` is missing.
   */
  async createPost(params: CreatePostRequest): Promise<CommunityCreateResponse> {
    this.validateRequired(params.text, 'text');

    const body: Record<string, unknown> = { text: params.text };
    if (params.symbol !== undefined) {
      body.symbol = params.symbol;
    }
    if (params.category !== undefined) {
      body.category = params.category;
    }

    return this.httpClient.request<CommunityCreateResponse>({
      method: 'POST',
      path: COMMUNITY_POST_CREATE_PATH,
      serviceType: SERVICE_TYPE,
      body,
    });
  }

  /**
   * Creates a plain-text comment on an existing community post.
   *
   * Calls `POST /market-data/communities/comments/create`.
   *
   * @param params - The parent post id and comment content.
   * @returns A promise resolving to the created comment identifier.
   * @throws {ValidationError} If `postId` or `text` is missing.
   */
  async createComment(params: CreateCommentRequest): Promise<CommunityCreateResponse> {
    this.validateRequired(params.postId, 'postId');
    this.validateRequired(params.text, 'text');

    return this.httpClient.request<CommunityCreateResponse>({
      method: 'POST',
      path: COMMUNITY_COMMENT_CREATE_PATH,
      serviceType: SERVICE_TYPE,
      body: {
        post_id: params.postId,
        text: params.text,
      },
    });
  }

  /**
   * Lists stocks ranked by community activity.
   *
   * Calls `GET /market-data/communities/stock-rankings/list`.
   *
   * @returns A promise resolving to the hot stock ranking entries.
   */
  async listHotStocks(): Promise<HotStock[]> {
    return this.httpClient.request<HotStock[]>({
      method: 'GET',
      path: COMMUNITY_HOT_STOCKS_PATH,
      serviceType: SERVICE_TYPE,
    });
  }

  /**
   * Lists community posts associated with a symbol.
   *
   * Calls `GET /market-data/communities/posts/symbols/list`.
   *
   * @param params - The symbol, category, and optional keyword/pagination key.
   * @returns A promise resolving to a paginated post list.
   * @throws {ValidationError} If `symbol` or `category` is missing.
   */
  async listPostsBySymbol(params: ListPostsBySymbolRequest): Promise<PaginatedResult<CommunityPost>> {
    this.validateRequired(params.symbol, 'symbol');
    this.validateRequired(params.category, 'category');

    const response = await this.httpClient.request<unknown>({
      method: 'GET',
      path: COMMUNITY_POSTS_BY_SYMBOL_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbol: params.symbol,
        category: params.category,
        keyword: params.keyword,
        pagination_key: params.paginationKey,
      },
    });
    return toPaginatedResult<CommunityPost>(response);
  }

  /**
   * Gets detailed information for a community post.
   *
   * Calls `GET /market-data/communities/posts/get`.
   *
   * @param postId - The post identifier.
   * @returns A promise resolving to the post detail.
   * @throws {ValidationError} If `postId` is missing.
   */
  async getPost(postId: string): Promise<CommunityPost> {
    this.validateRequired(postId, 'postId');

    return this.httpClient.request<CommunityPost>({
      method: 'GET',
      path: COMMUNITY_POST_GET_PATH,
      serviceType: SERVICE_TYPE,
      query: { post_id: postId },
    });
  }

  /**
   * Lists posts created by the current user.
   *
   * Calls `GET /market-data/communities/my-posts/list`.
   *
   * @param paginationKey - Optional pagination key from a previous response.
   * @returns A promise resolving to a paginated post list.
   */
  async listMyPosts(paginationKey?: string): Promise<PaginatedResult<CommunityPost>> {
    const response = await this.httpClient.request<unknown>({
      method: 'GET',
      path: COMMUNITY_MY_POSTS_PATH,
      serviceType: SERVICE_TYPE,
      query: { pagination_key: paginationKey },
    });
    return toPaginatedResult<CommunityPost>(response);
  }

  // ─── News ────────────────────────────────────────────────────────────

  /**
   * Lists stock-related news with an optional sentiment filter.
   *
   * Calls `GET /market-data/news/stock-news/list`. `category` defaults to
   * `US_STOCK` when not provided (matching the reference SDK).
   *
   * @param params - The symbol and optional category/sentiment/pagination key.
   * @returns A promise resolving to a paginated news list.
   * @throws {ValidationError} If `symbol` is missing.
   */
  async getStockNews(params: StockNewsRequest): Promise<PaginatedResult<NewsItem>> {
    this.validateRequired(params.symbol, 'symbol');

    const response = await this.httpClient.request<unknown>({
      method: 'GET',
      path: NEWS_STOCK_NEWS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbol: params.symbol,
        category: params.category ?? 'US_STOCK',
        sentiment: params.sentiment,
        pagination_key: params.paginationKey,
      },
    });
    return toPaginatedResult<NewsItem>(response);
  }

  /**
   * Searches US market news by keyword. US only.
   *
   * Calls `GET /market-data/news/search/list`. When dates are omitted the
   * server defaults to the last 7 days.
   *
   * @param params - The keyword and optional date range/pagination key.
   * @returns A promise resolving to a paginated news list.
   * @throws {ValidationError} If `keyword` is missing.
   */
  async getNewsSearch(params: NewsSearchRequest): Promise<PaginatedResult<NewsItem>> {
    this.validateRequired(params.keyword, 'keyword');

    const response = await this.httpClient.request<unknown>({
      method: 'GET',
      path: NEWS_SEARCH_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        keyword: params.keyword,
        start_date: params.startDate,
        end_date: params.endDate,
        pagination_key: params.paginationKey,
      },
    });
    return toPaginatedResult<NewsItem>(response);
  }

  /**
   * Gets the full content of a news article by id. US only.
   *
   * Calls `GET /market-data/news/detail/get`.
   *
   * @param newsId - The news unique identifier.
   * @returns A promise resolving to the news detail.
   * @throws {ValidationError} If `newsId` is missing.
   */
  async getNewsDetail(newsId: string): Promise<NewsDetail> {
    this.validateRequired(newsId, 'newsId');

    return this.httpClient.request<NewsDetail>({
      method: 'GET',
      path: NEWS_DETAIL_PATH,
      serviceType: SERVICE_TYPE,
      query: { news_id: newsId },
    });
  }

  // ─── Screener (extra) ──────────────────────────────────────────────────

  /**
   * Gets the fear and greed index.
   *
   * Calls `GET /market-data/screeners/fear-greed-indexes/get`. `category`
   * defaults to `US_STOCK` when not provided.
   *
   * @param category - Market category. Defaults to `US_STOCK`.
   * @returns A promise resolving to the fear and greed index.
   */
  async getFearAndGreedIndex(category: MarketCategory = 'US_STOCK'): Promise<FearGreedIndex> {
    return this.httpClient.request<FearGreedIndex>({
      method: 'GET',
      path: SCREENER_FEAR_GREED_PATH,
      serviceType: SERVICE_TYPE,
      query: { category },
    });
  }

  /**
   * Lists stock unusual activities.
   *
   * Calls `GET /market-data/screeners/unusual-activities/list`. `category`
   * defaults to `US_STOCK` when not provided.
   *
   * @param params - Optional filters (symbol, category, count, alert types,
   *   extended-hours flag).
   * @returns A promise resolving to the unusual activity entries.
   */
  async getStockUnusualActivities(
    params: StockUnusualActivitiesRequest = {},
  ): Promise<StockUnusualActivity[]> {
    return this.httpClient.request<StockUnusualActivity[]>({
      method: 'GET',
      path: SCREENER_UNUSUAL_ACTIVITIES_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbol: params.symbol,
        category: params.category ?? 'US_STOCK',
        count: params.count,
        alert_types: params.alertTypes,
        extended_hours_required: this.boolToString(params.extendedHoursRequired),
      },
    });
  }

  // ─── Fundamentals: Institution / Insider / Economic ──────────────────────

  /**
   * Searches institutions by keyword.
   *
   * Calls `GET /market-data/fundamentals/institutions/list`.
   *
   * @param params - The keyword and optional pagination key.
   * @returns A promise resolving to a paginated institution list.
   * @throws {ValidationError} If `keyword` is missing.
   */
  async getInstitutionSearch(params: InstitutionSearchRequest): Promise<PaginatedResult<Institution>> {
    this.validateRequired(params.keyword, 'keyword');

    const response = await this.httpClient.request<unknown>({
      method: 'GET',
      path: INSTITUTION_SEARCH_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        keyword: params.keyword,
        pagination_key: params.paginationKey,
      },
    });
    return toPaginatedResult<Institution>(response);
  }

  /**
   * Lists an institution's holdings.
   *
   * Calls `GET /market-data/fundamentals/institutions/holdings/list`.
   *
   * @param params - The institution CIK and optional pagination key.
   * @returns A promise resolving to a paginated holdings list.
   * @throws {ValidationError} If `cik` is missing.
   */
  async getInstitutionHoldings(
    params: InstitutionHoldingsRequest,
  ): Promise<PaginatedResult<InstitutionHolding>> {
    this.validateRequired(params.cik, 'cik');

    const response = await this.httpClient.request<unknown>({
      method: 'GET',
      path: INSTITUTION_HOLDINGS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        cik: params.cik,
        pagination_key: params.paginationKey,
      },
    });
    return toPaginatedResult<InstitutionHolding>(response);
  }

  /**
   * Lists an institution's holding changes.
   *
   * Calls `GET /market-data/fundamentals/institutions/holding-changes/list`.
   *
   * @param params - The institution CIK, position type, and optional
   *   count/pagination key.
   * @returns A promise resolving to a paginated holding-change list.
   * @throws {ValidationError} If `cik` or `position` is missing.
   */
  async getInstitutionHoldingChanges(
    params: InstitutionHoldingChangesRequest,
  ): Promise<PaginatedResult<InstitutionHolding>> {
    this.validateRequired(params.cik, 'cik');
    this.validateRequired(params.position, 'position');

    const response = await this.httpClient.request<unknown>({
      method: 'GET',
      path: INSTITUTION_HOLDING_CHANGES_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        cik: params.cik,
        position: params.position,
        count: params.count,
        pagination_key: params.paginationKey,
      },
    });
    return toPaginatedResult<InstitutionHolding>(response);
  }

  /**
   * Lists insider transactions for a symbol.
   *
   * Calls `GET /market-data/fundamentals/insider-transactions/list`.
   * `category` defaults to `US_STOCK` when not provided.
   *
   * @param params - The symbol and optional category/side/pagination key.
   * @returns A promise resolving to a paginated insider transaction list.
   * @throws {ValidationError} If `symbol` is missing.
   */
  async getInsiderTransactions(
    params: InsiderTransactionsRequest,
  ): Promise<PaginatedResult<InsiderTransaction>> {
    this.validateRequired(params.symbol, 'symbol');

    const response = await this.httpClient.request<unknown>({
      method: 'GET',
      path: INSIDER_TRANSACTIONS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbol: params.symbol,
        category: params.category ?? 'US_STOCK',
        side: params.side,
        pagination_key: params.paginationKey,
      },
    });
    return toPaginatedResult<InsiderTransaction>(response);
  }

  /**
   * Gets insider holdings for a symbol.
   *
   * Calls `GET /market-data/fundamentals/insider-holdings/get`. `category`
   * defaults to `US_STOCK` when not provided.
   *
   * @param params - The symbol and optional category/compare months.
   * @returns A promise resolving to the insider holdings.
   * @throws {ValidationError} If `symbol` is missing.
   */
  async getInsiderHoldings(params: InsiderHoldingsRequest): Promise<InsiderHoldings> {
    this.validateRequired(params.symbol, 'symbol');

    return this.httpClient.request<InsiderHoldings>({
      method: 'GET',
      path: INSIDER_HOLDINGS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        symbol: params.symbol,
        category: params.category ?? 'US_STOCK',
        compare_months: params.compareMonths,
      },
    });
  }

  /**
   * Lists economic calendar entries.
   *
   * Calls `GET /market-data/fundamentals/economic-calendars/list`.
   *
   * @param params - Optional region, date range, and pagination key.
   * @returns A promise resolving to a paginated economic calendar list.
   */
  async getEconomicCalendars(
    params: EconomicCalendarRequest = {},
  ): Promise<PaginatedResult<EconomicCalendarEntry>> {
    const response = await this.httpClient.request<unknown>({
      method: 'GET',
      path: ECONOMIC_CALENDARS_PATH,
      serviceType: SERVICE_TYPE,
      query: {
        region: params.region,
        start_date: params.startDate,
        end_date: params.endDate,
        pagination_key: params.paginationKey,
      },
    });
    return toPaginatedResult<EconomicCalendarEntry>(response);
  }

  // ─── Private Helpers ─────────────────────────────────────────────────

  /**
   * Validates that a required parameter is present and non-empty.
   *
   * @param value - The value to validate.
   * @param name - The parameter name (used in the error message).
   * @throws {ValidationError} If the value is null, undefined, or an empty string.
   */
  private validateRequired(value: unknown, name: string): void {
    if (value === null || value === undefined || value === '') {
      throw new ValidationError(`Parameter '${name}' is required and cannot be empty`);
    }
  }

  /**
   * Converts a boolean value to its string representation for query parameters.
   *
   * The HTTP client's query type only accepts `string | number | undefined`.
   * This helper converts boolean flags to `'true'` or `'false'` strings,
   * or returns `undefined` if the value is not provided.
   *
   * @param value - The boolean value to convert, or undefined.
   * @returns The string `'true'`, `'false'`, or `undefined`.
   */
  private boolToString(value: boolean | undefined): string | undefined {
    return value !== undefined ? String(value) : undefined;
  }
}
