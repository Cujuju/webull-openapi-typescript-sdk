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
 * Data API type definitions for the Webull OpenAPI TypeScript SDK.
 *
 * This module defines request and response interfaces for market data endpoints
 * including bars (candlesticks), quotes, snapshots, ticks, instruments,
 * futures, and crypto data.
 */

import type { PaginatedResult } from './common';

// ─── Common Data Enums ───────────────────────────────────────────────────────

/**
 * Timespan for candlestick bar data.
 *
 * Values match the official API reference. Not every endpoint accepts every
 * value: footprints accept S5, S15, M1, M5 and M30; event-contract bars stop
 * at D; the other bar endpoints accept M1 through Y.
 *
 * - `'S5'` / `'S15'` — 5- / 15-second footprints
 * - `'M1'` / `'M5'` / `'M15'` / `'M30'` — 1- / 5- / 15- / 30-minute bars
 * - `'M60'` / `'M120'` / `'M240'` — 60- / 120- / 240-minute bars
 * - `'D'` — Daily bars
 * - `'W'` — Weekly bars
 * - `'M'` — Monthly bars
 * - `'Y'` — Yearly bars
 */
export type Timespan =
  | 'S5' | 'S15'
  | 'M1' | 'M5' | 'M15' | 'M30' | 'M60' | 'M120' | 'M240'
  | 'D' | 'W' | 'M' | 'Y';

/**
 * Market category for instrument classification.
 *
 * - `'US_STOCK'` — US equities
 * - `'US_ETF'` — US exchange-traded funds
 * - `'HK_STOCK'` — Hong Kong equities
 * - `'CN_STOCK'` — China A-shares (via Stock Connect)
 * - `'FUTURES'` — Futures contracts
 * - `'CRYPTO'` — Cryptocurrency
 * - `'OPTIONS'` — Options contracts
 */
export type MarketCategory =
  | 'US_STOCK'
  | 'US_ETF'
  | 'HK_STOCK'
  | 'CN_STOCK'
  | 'FUTURES'
  | 'US_FUTURES'
  | 'CRYPTO'
  | 'US_CRYPTO'
  | 'OPTIONS'
  | 'US_OPTION'
  | 'US_EVENT'
  | 'HK_ETF'
  | string;

/**
 * Trading session for market data queries (values from the official API reference).
 *
 * - `'PRE'` — Pre-market session.
 * - `'RTH'` — Regular trading hours.
 * - `'ATH'` — After-hours session.
 * - `'OVN'` — Overnight session.
 */
export type DataTradingSession = 'PRE' | 'RTH' | 'ATH' | 'OVN';

/**
 * One trading session or several joined by commas, e.g. `'RTH'` or `'PRE,RTH'`.
 */
export type DataTradingSessions = DataTradingSession | `${DataTradingSession},${string}`;

// ─── Bars (Candlestick) ──────────────────────────────────────────────────────

/**
 * Price adjustment type for bar data.
 *
 * - `'NO_ADJ'` — No adjustment
 * - `'PRE_ADJ'` — Forward adjustment
 * - `'AFTER_ADJ'` — Backward adjustment
 */
export type AdjustType = 'NO_ADJ' | 'PRE_ADJ' | 'AFTER_ADJ';

/**
 * Request parameters for fetching candlestick bar data for a single symbol.
 */
export interface BarsRequest {
  /** Ticker symbol (e.g., "AAPL"). */
  symbol: string;

  /** Market category of the instrument. */
  category: MarketCategory;

  /** Time interval for each bar. */
  timespan: Timespan;

  /** Number of bars to return. Defaults to 200. */
  count?: number;

  /** Start time as Unix timestamp in seconds (optional). */
  startTime?: number;

  /** End time as Unix timestamp in seconds (optional). */
  endTime?: number;

  /** Whether to include real-time (non-consolidated) data. */
  realTimeRequired?: boolean;

  /** Trading session filter. */
  tradingSession?: DataTradingSessions;

  /** Price adjustment type (optional): NO_ADJ (no adjustment), PRE_ADJ (forward adjustment), AFTER_ADJ (backward adjustment). */
  adjustType?: AdjustType;
}

/**
 * Request parameters for fetching bar data for multiple symbols in a single call.
 */
export interface BatchBarsRequest {
  /** Comma-separated list of ticker symbols (e.g., "AAPL,MSFT,GOOGL"). */
  symbols: string;

  /** Market category of the instruments. */
  category: MarketCategory;

  /** Time interval for each bar. */
  timespan: Timespan;

  /** Number of bars to return per symbol. Defaults to 200. */
  count?: number;

  /** Start time as Unix timestamp in seconds (optional). */
  startTime?: number;

  /** End time as Unix timestamp in seconds (optional). */
  endTime?: number;

  /** Whether to include real-time (non-consolidated) data. */
  realTimeRequired?: boolean;

  /** Trading session filter. */
  tradingSession?: DataTradingSessions;

  /** Price adjustment type (optional): NO_ADJ (no adjustment), PRE_ADJ (forward adjustment), AFTER_ADJ (backward adjustment). */
  adjustType?: AdjustType;
}

/**
 * A single candlestick bar data point.
 */
export interface Bar {
  /** Unix timestamp in seconds for the bar's open time. */
  time: number;

  /** Opening price. */
  open: number;

  /** Highest price during the bar period. */
  high: number;

  /** Lowest price during the bar period. */
  low: number;

  /** Closing price. */
  close: number;

  /** Trading volume during the bar period. */
  volume: number;
}

/**
 * Response from the get bars endpoint for a single symbol.
 */
export interface BarsResponse {
  /** Symbol the bars belong to. */
  symbol: string;

  /** List of candlestick bars. */
  bars: Bar[];
}

/**
 * Bar data for a single symbol within a batch bars response.
 */
export interface BatchBarsItem {
  /** Symbol the bars belong to. */
  symbol: string;

  /** Instrument identifier of the symbol. */
  instrumentId?: string;

  /** List of candlestick bars for this symbol. */
  result: Bar[];
}

/**
 * Response from the batch bars endpoint containing data for multiple symbols.
 */
export interface BatchBarsResponse {
  /** Per-symbol bar data entries. */
  result: BatchBarsItem[];
}

// ─── Quotes ──────────────────────────────────────────────────────────────────

/**
 * Request parameters for fetching a real-time quote.
 */
export interface QuoteRequest {
  /** Ticker symbol. */
  symbol: string;

  /** Market category of the instrument. */
  category: MarketCategory;

  /** Depth of the order book (number of bid/ask levels). */
  depth?: number;

  /** Whether to include overnight session data. */
  overnightRequired?: boolean;
}

/**
 * A single bid or ask level in the order book.
 */
export interface QuoteLevel {
  /** Price at this level. */
  price: number;

  /** Size (number of shares/contracts) at this level. */
  size: number;
}

/**
 * Response from the get quote endpoint.
 */
export interface QuoteResponse {
  /** Ticker symbol. */
  symbol: string;

  /** Instrument identifier. */
  instrumentId: string;

  /** Bid levels (best bid first). */
  bids: QuoteLevel[];

  /** Ask levels (best ask first). */
  asks: QuoteLevel[];

  /** Last traded price. */
  lastPrice?: number;

  /** Last traded size. */
  lastSize?: number;

  /** Timestamp of the quote (Unix milliseconds). */
  timestamp?: number;
}

// ─── Snapshots ───────────────────────────────────────────────────────────────

/**
 * Request parameters for fetching snapshot data for one or more symbols.
 */
export interface SnapshotsRequest {
  /** Comma-separated list of ticker symbols. */
  symbols: string;

  /** Market category of the instruments. */
  category: MarketCategory;

  /** Whether to include extended hours data. */
  extendHourRequired?: boolean;

  /** Whether to include overnight session data. */
  overnightRequired?: boolean;
}

/**
 * A market data snapshot for a single instrument.
 *
 * The server returns all numeric values as strings; only the time fields
 * (`lastTradeTime`, `quoteTime`, and the session variants) are numbers
 * (Unix milliseconds). Futures- and option-specific fields are only present
 * for the corresponding instrument types.
 */
export interface Snapshot {
  /** Ticker symbol. */
  symbol: string;

  /** Instrument identifier. */
  instrumentId: string;

  /** Current/last price. */
  price: string;

  /** Previous close price. */
  preClose: string;

  /** Opening price for the current session. */
  open: string;

  /** Session high price. */
  high: string;

  /** Session low price. */
  low: string;

  /** Closing price (if market closed). */
  close?: string;

  /** Trading volume. */
  volume: string;

  /** Price change from previous close. */
  change: string;

  /** Price change ratio (percentage as decimal, e.g., 0.05 = 5%). */
  changeRatio: string;

  /** Last trade time as a string, as returned by the server. */
  tradeTime?: string;

  /** Last trade time (Unix milliseconds). */
  lastTradeTime?: number;

  /** Quote time (Unix milliseconds). */
  quoteTime?: number;

  /** Current trading session (e.g., "RTH", "PRE", "POST", "OVN"). */
  tradingSession?: string;

  /** Best bid price. */
  bid?: string;

  /** Best bid size. */
  bidSize?: string;

  /** Best ask price. */
  ask?: string;

  /** Best ask size. */
  askSize?: string;

  /** Overnight session last trade time (Unix milliseconds). */
  ovnLastTradeTime?: number;

  /** Overnight session last price. */
  ovnPrice?: string;

  /** Overnight session high price. */
  ovnHigh?: string;

  /** Overnight session low price. */
  ovnLow?: string;

  /** Overnight session volume. */
  ovnVolume?: string;

  /** Overnight session price change. */
  ovnChange?: string;

  /** Overnight session price change ratio. */
  ovnChangeRatio?: string;

  /** Overnight session best bid price. */
  ovnBid?: string;

  /** Overnight session best ask price. */
  ovnAsk?: string;

  /** Overnight session best bid size. */
  ovnBidSize?: string;

  /** Overnight session best ask size. */
  ovnAskSize?: string;

  /** Extended hours last trade time (Unix milliseconds). */
  extendHourLastTradeTime?: number;

  /** Extended hours last price. */
  extendHourLastPrice?: string;

  /** Extended hours high price. */
  extendHourHigh?: string;

  /** Extended hours low price. */
  extendHourLow?: string;

  /** Extended hours volume. */
  extendHourVolume?: string;

  /** Extended hours price change. */
  extendHourChange?: string;

  /** Extended hours price change ratio. */
  extendHourChangeRatio?: string;

  /** Open interest (futures/options). */
  openInterest?: string;

  /** Settlement date (futures). */
  settleDate?: string;

  /** Settlement price (futures). */
  settlePrice?: string;

  /** Strike price (options). */
  strikePrice?: string;

  /** Option delta. */
  delta?: string;

  /** Option gamma. */
  gamma?: string;

  /** Option rho. */
  rho?: string;

  /** Option theta. */
  theta?: string;

  /** Option vega. */
  vega?: string;

  /** Option implied volatility. */
  impVol?: string;

  /** Deal amount. */
  dealAmount?: string;

  /** Turnover. */
  turnover?: string;

  /** Earnings per share. */
  eps?: string;

  /** Earnings per share (trailing twelve months). */
  epsTtm?: string;

  /** Lot size. */
  lotSize?: string;

  /** Book value per share. */
  bps?: string;
}

// ─── Ticks ───────────────────────────────────────────────────────────────────

/**
 * Request parameters for fetching tick-by-tick trade data.
 */
export interface TicksRequest {
  /** Ticker symbol. */
  symbol: string;

  /** Market category of the instrument. */
  category: MarketCategory;

  /** Number of ticks to return. Defaults to 30. */
  count?: number;

  /** Trading session filter. */
  tradingSession?: DataTradingSessions;
}

/**
 * A single tick (trade) data point.
 *
 * All numeric values are returned by the server as strings.
 */
export interface Tick {
  /** Timestamp when the trade occurred (string, as returned by the server). */
  time: string;

  /** Trade price (string, as returned by the server). */
  price: string;

  /** Trade volume as a string (number of shares/contracts). */
  volume: string;

  /** Trade side indicator (e.g., "BUY", "SELL", or "NEUTRAL"). */
  side?: string;

  /** Trading session during which the trade occurred. */
  tradingSession?: string;
}

/**
 * Response from the get ticks endpoint.
 */
export interface TicksResponse {
  /** Ticker symbol. */
  symbol: string;

  /** List of tick data points. */
  result: Tick[];
}

// ─── Instruments ─────────────────────────────────────────────────────────────

/**
 * Request parameters for querying instrument metadata.
 */
export interface InstrumentsRequest {
  /**
   * Comma-separated list of symbols to query.
   * If omitted, queries by category with cursor pagination.
   */
  symbols?: string;

  /** Market category to filter instruments. */
  category: MarketCategory;

  /**
   * Instrument status filter.
   * - `'OC'` — Tradable
   * - `'CO'` — Liquidate only
   * - `'NT'` — Non-tradable
   */
  status?: 'OC' | 'CO' | 'NT';

  /** Sub-category filter. */
  subCategory?: string;

  /** Cursor from the previous page. Omit for the first page. */
  paginationKey?: string;
}

/**
 * Metadata for a single instrument.
 */
export interface InstrumentInfo {
  /** Unique instrument identifier. */
  instrumentId: string;

  /** Ticker symbol. */
  symbol: string;

  /** Full instrument name. */
  name: string;

  /** Instrument type (e.g., "STOCK", "ETF", "FUTURES", "CRYPTO"). */
  instrumentType: string;

  /** Exchange code where the instrument is listed. */
  exchangeCode: string;

  /** Currency the instrument is traded in. */
  currency?: string;
}

/**
 * Response from the get instruments endpoint.
 */
export interface InstrumentsResponse {
  /** List of instrument metadata. */
  instruments: InstrumentInfo[];

  /** Whether there are more instruments to fetch. */
  hasNext?: boolean;

  /** Last instrument ID for pagination cursor. */
  lastInstrumentId?: string;
}

// ─── Futures ─────────────────────────────────────────────────────────────────

/**
 * Request parameters for fetching futures candlestick bar data.
 */
export interface FuturesBarsRequest {
  /** Comma-separated list of futures symbols. */
  symbols: string;

  /** Market category (should be 'FUTURES'). */
  category: MarketCategory;

  /** Time interval for each bar. */
  timespan: Timespan;

  /** Number of bars to return per symbol. Defaults to 200. */
  count?: number;

  /** Start time as Unix timestamp in seconds (optional). */
  startTime?: number;

  /** End time as Unix timestamp in seconds (optional). */
  endTime?: number;

  /** Whether to include real-time data. */
  realTimeRequired?: boolean;
}

/**
 * Request parameters for fetching futures snapshot data.
 */
export interface FuturesSnapshotsRequest {
  /** Comma-separated list of futures symbols. */
  symbols: string;

  /** Market category (should be 'FUTURES'). */
  category: MarketCategory;
}

/**
 * Request parameters for fetching futures order book depth.
 */
export interface FuturesDepthRequest {
  /** Futures symbol. */
  symbol: string;

  /** Market category (should be 'FUTURES'). */
  category: MarketCategory;

  /** Number of depth levels to return. */
  depth?: number;
}

/**
 * A single level in the order book depth.
 */
export interface DepthLevel {
  /** Price at this depth level. */
  price: number;

  /** Size (number of contracts) at this level. */
  size: number;

  /** Number of orders at this level. */
  orderCount?: number;
}

/**
 * Response from the get depth endpoint (futures or other instruments).
 */
export interface DepthResponse {
  /** Ticker symbol. */
  symbol: string;

  /** Bid levels (best bid first). */
  bids: DepthLevel[];

  /** Ask levels (best ask first). */
  asks: DepthLevel[];

  /** Timestamp of the depth data (Unix milliseconds). */
  timestamp?: number;
}

/**
 * Request parameters for fetching futures tick data.
 */
export interface FuturesTicksRequest {
  /** Futures symbol. */
  symbol: string;

  /** Market category (should be 'FUTURES'). */
  category: MarketCategory;

  /** Number of ticks to return. Defaults to 30. */
  count?: number;
}

// ─── Crypto ──────────────────────────────────────────────────────────────────

/**
 * Request parameters for fetching crypto snapshot data.
 */
export interface CryptoSnapshotsRequest {
  /** Comma-separated list of crypto symbols (e.g., "BTC,ETH"). */
  symbols: string;

  /** Market category (should be 'CRYPTO'). */
  category: MarketCategory;
}

/**
 * Request parameters for fetching crypto candlestick bar data.
 */
export interface CryptoBarsRequest {
  /** Comma-separated list of crypto symbols. */
  symbols: string;

  /** Market category (should be 'CRYPTO'). */
  category: MarketCategory;

  /** Time interval for each bar. */
  timespan: Timespan;

  /** Number of bars to return per symbol. Defaults to 200. */
  count?: number;

  /** Start time as Unix timestamp in seconds (optional). */
  startTime?: number;

  /** End time as Unix timestamp in seconds (optional). */
  endTime?: number;

  /** Whether to include real-time data. */
  realTimeRequired?: boolean;
}

// ─── Stock Footprint ─────────────────────────────────────────────────────────

/**
 * Request parameters for fetching stock footprint data.
 */
export interface FootprintRequest {
  /** Comma-separated list of ticker symbols. */
  symbols: string;

  /** Market category of the instruments. */
  category: MarketCategory;

  /** Time interval for each footprint bar. */
  timespan: Timespan;

  /** Number of footprint bars to return. */
  count: number;

  /** Whether to include real-time (non-consolidated) data. */
  realTimeRequired?: boolean;

  /** Trading sessions filter, comma-separated: PRE, RTH, ATH, OVN (e.g., "PRE,RTH"). */
  tradingSessions?: string;
}

/**
 * A single footprint bar entry (buy/sell volume distribution by price).
 *
 * All numeric values are returned by the server as strings. `buyDetail` and
 * `sellDetail` map a price (string) to the traded volume at that price (string).
 */
export interface FootprintBar {
  /** Bar time as an ISO 8601 string (e.g., "2026-11-02T20:55:00.000+0000"). */
  time: string;

  /** Trading session (e.g., "RTH", "ETH"). */
  tradingSession?: string;

  /** Total traded volume in the bar (string). */
  total?: string;

  /** Net buy/sell delta (string). */
  delta?: string;

  /** Total buy-side volume (string). */
  buyTotal?: string;

  /** Total sell-side volume (string). */
  sellTotal?: string;

  /** Buy-side volume by price: price (string) to volume (string). */
  buyDetail?: Record<string, string>;

  /** Sell-side volume by price: price (string) to volume (string). */
  sellDetail?: Record<string, string>;
}

/**
 * Response for a single symbol's footprint data.
 */
export interface FootprintItem {
  /** Ticker symbol. */
  symbol: string;

  /** List of footprint bar data. */
  result: FootprintBar[];
}

// ─── NOII (Net Order Imbalance Indicator) ────────────────────────────────────

/**
 * Request parameters for fetching NOII bar data.
 */
export interface NoiiBarsRequest {
  /** Ticker symbol. */
  symbol: string;

  /** Market category of the instrument. */
  category: MarketCategory;

  /** Imbalance action type: PRE_OPEN or PRE_CLOSE. */
  imbalanceActionType: string;
}

/**
 * A single NOII bar data point.
 */
export interface NoiiBar {
  /** Timestamp of the NOII data. */
  time: number;

  /** Current reference price. */
  currentReferencePrice?: number;

  /** Near indicative clearing price. */
  nearIndicativeClearingPrice?: number;

  /** Far indicative clearing price. */
  farIndicativeClearingPrice?: number;

  /** Paired shares quantity. */
  pairedShares?: number;

  /** Imbalance shares quantity. */
  imbalanceShares?: number;

  /** Imbalance side direction. */
  imbalanceSide?: string;
}

/**
 * Response from the NOII bars endpoint.
 */
export interface NoiiBarsResponse {
  /** List of NOII bar data points. */
  bars: NoiiBar[];
}

/**
 * Request parameters for fetching a NOII snapshot.
 */
export interface NoiiSnapshotRequest {
  /** Ticker symbol. */
  symbol: string;

  /** Market category of the instrument. */
  category: MarketCategory;

  /** Imbalance action type: PRE_OPEN or PRE_CLOSE. */
  imbalanceActionType: string;
}

/**
 * Response from the NOII snapshot endpoint.
 */
export interface NoiiSnapshotResponse {
  /** Ticker symbol. */
  symbol?: string;

  /** Current reference price. */
  currentReferencePrice?: number;

  /** Near indicative clearing price. */
  nearIndicativeClearingPrice?: number;

  /** Far indicative clearing price. */
  farIndicativeClearingPrice?: number;

  /** Paired shares quantity. */
  pairedShares?: number;

  /** Imbalance shares quantity. */
  imbalanceShares?: number;

  /** Imbalance side direction. */
  imbalanceSide?: string;

  /** Timestamp of the snapshot. */
  time?: number;
}

// ─── Event Market Data ───────────────────────────────────────────────────────

/**
 * An event category (e.g., prediction market category).
 */
export interface EventCategory {
  /** Category identifier. */
  categoryId?: string;

  /** Category name. */
  name?: string;

  /** Category description. */
  description?: string;
}

/**
 * Request parameters for fetching event series list.
 */
export interface EventSeriesListRequest {
  /** Category filter. */
  category?: string;

  /** Comma-separated list of symbols to filter. */
  symbols?: string;

  /** Cursor from the previous page. Omit for the first page. */
  paginationKey?: string;
}

/**
 * An event series item.
 */
export interface EventSeries {
  /** Series symbol identifier. */
  seriesSymbol?: string;

  /** Series title/name. */
  title?: string;

  /** Series description. */
  description?: string;

  /** Category this series belongs to. */
  category?: string;

  /** Status of the series. */
  status?: string;
}

/**
 * Request parameters for fetching events within a series.
 */
export interface EventEventsRequest {
  /** Series symbol to query events for. */
  seriesSymbol: string;

  /** Comma-separated list of symbols to filter. */
  symbols?: string;

  /** Event status filter. */
  status?: string;
}

/**
 * An event within a series.
 */
export interface EventEvent {
  /** Event symbol identifier. */
  eventSymbol?: string;

  /** Event title. */
  title?: string;

  /** Event description. */
  description?: string;

  /** Event status. */
  status?: string;

  /** Event outcome (if resolved). */
  outcome?: string;
}

/**
 * Request parameters for fetching event instruments (markets).
 */
export interface EventInstrumentsRequest {
  /** Series symbol filter. */
  seriesSymbol?: string;

  /** Event symbol filter. */
  eventSymbol?: string;

  /** Comma-separated symbols filter. */
  symbols?: string;

  /** Filter for instruments expiring after this date (ISO format). */
  expirationDateAfter?: string;

  /** Cursor from the previous page. Omit for the first page. */
  paginationKey?: string;
}

/**
 * An event market instrument.
 */
export interface EventInstrument {
  /** Instrument symbol. */
  symbol?: string;

  /** Instrument identifier. */
  instrumentId?: string;

  /** Instrument name/title. */
  name?: string;

  /** Expiration date (ISO format). */
  expirationDate?: string;

  /** Status of the instrument. */
  status?: string;

  /** Last trade price. */
  lastPrice?: number;
}

/**
 * Request parameters for fetching event market snapshots.
 */
export interface EventSnapshotsRequest {
  /** Comma-separated list of event market symbols. */
  symbols: string;

  /** Category filter. */
  category?: string;
}

/**
 * A single event market snapshot.
 */
export interface EventSnapshot {
  /** Event market symbol. */
  symbol?: string;

  /** Last trade price. */
  lastPrice?: number;

  /** Price change. */
  change?: number;

  /** Price change ratio. */
  changeRatio?: number;

  /** Trading volume. */
  volume?: number;

  /** Best bid price. */
  bidPrice?: number;

  /** Best ask price. */
  askPrice?: number;

  /** Timestamp of the snapshot. */
  timestamp?: number;
}

/**
 * Request parameters for fetching event market depth.
 */
export interface EventDepthRequest {
  /** Event market symbol. */
  symbol: string;

  /** Category filter. */
  category?: string;

  /** Number of depth levels to return. */
  depth?: number;
}

/**
 * A single price level in an event contract order book.
 *
 * Both values are returned by the server as strings.
 */
export interface EventDepthLevel {
  /** Price at this level. */
  price: string;

  /** Size at this level. */
  size: string;
}

/**
 * Response from the event depth endpoint.
 *
 * An event contract has two sides: `yesBids` and `noBids`.
 */
export interface EventDepthResponse {
  /** Event market symbol. */
  symbol?: string;

  /** Instrument identifier of the event contract. */
  instrumentId?: string;

  /** Bid levels on the "yes" side. */
  yesBids: EventDepthLevel[];

  /** Bid levels on the "no" side. */
  noBids: EventDepthLevel[];

  /** Quote time (Unix milliseconds). */
  quoteTime?: number;
}

/**
 * Request parameters for fetching event market bars.
 */
export interface EventBarsRequest {
  /** Comma-separated list of event market symbols. */
  symbols: string;

  /** Time interval for each bar. */
  timespan: Timespan;

  /** Category filter. */
  category?: string;

  /** Number of bars to return. */
  count?: number;

  /** Whether to include real-time data. */
  realTimeRequired?: boolean;
}

/**
 * Response item for event bars (per symbol).
 */
export interface EventBarsItem {
  /** Event market symbol. */
  symbol?: string;

  /** Instrument identifier of the event contract. */
  instrumentId?: string;

  /** List of bar data. */
  result: Bar[];
}

/**
 * Request parameters for fetching event market tick data.
 */
export interface EventTicksRequest {
  /** Event market symbol. */
  symbol: string;

  /** Category filter. */
  category?: string;

  /** Number of ticks to return. */
  count?: number;
}

/**
 * A single event contract tick (trade).
 *
 * All values are returned by the server as strings. An event contract trades
 * on a yes/no basis, so each tick carries both a yes price and a no price.
 */
export interface EventTickRecord {
  /** Timestamp when the trade occurred (string, as returned by the server). */
  time: string;

  /** Trade volume. */
  volume: string;

  /** Trade side indicator. */
  side?: string;

  /** Price of the "yes" side. */
  yesPrice?: string;

  /** Price of the "no" side. */
  noPrice?: string;

  /** Trade identifier. */
  tradeId?: string;
}

/**
 * Response from the event ticks endpoint.
 */
export interface EventTicksResponse {
  /** Event market symbol. */
  symbol?: string;

  /** Instrument identifier of the event contract. */
  instrumentId?: string;

  /** List of tick data points. */
  result: EventTickRecord[];
}

// ─── Company Profile ─────────────────────────────────────────────────────────

/**
 * Request parameters for fetching a company profile.
 */
export interface CompanyProfileRequest {
  /** Ticker symbol. */
  symbol: string;

  /** Market category. */
  category: MarketCategory;
}

/**
 * Company profile information.
 */
export interface CompanyProfile {
  /** Ticker symbol. */
  symbol?: string;

  /** Company name. */
  name?: string;

  /** Company description/about. */
  description?: string;

  /** Industry sector. */
  sector?: string;

  /** Industry name. */
  industry?: string;

  /** Country of headquarters. */
  country?: string;

  /** Number of employees. */
  employees?: number;

  /** Market capitalization. */
  marketCap?: number;

  /** Company website URL. */
  website?: string;

  /** CEO name. */
  ceo?: string;
}

// ─── Analyst ─────────────────────────────────────────────────────────────────

/**
 * Request parameters for fetching analyst target price.
 */
export interface AnalystTargetPriceRequest {
  /** Ticker symbol. */
  symbol: string;

  /** Market category. */
  category: MarketCategory;
}

/**
 * Analyst target price data.
 */
export interface AnalystTargetPrice {
  /** Ticker symbol. */
  symbol?: string;

  /** Highest target price among analysts. */
  high?: number;

  /** Lowest target price among analysts. */
  low?: number;

  /** Mean/average target price. */
  mean?: number;

  /** Median target price. */
  median?: number;

  /** Number of analysts providing targets. */
  numberOfAnalysts?: number;
}

/**
 * Request parameters for fetching analyst rating.
 */
export interface AnalystRatingRequest {
  /** Ticker symbol. */
  symbol: string;

  /** Market category. */
  category: MarketCategory;
}

/**
 * Analyst rating data.
 */
export interface AnalystRating {
  /** Ticker symbol. */
  symbol?: string;

  /** Number of "Strong Buy" ratings. */
  strongBuy?: number;

  /** Number of "Buy" ratings. */
  buy?: number;

  /** Number of "Hold" ratings. */
  hold?: number;

  /** Number of "Sell" ratings. */
  sell?: number;

  /** Number of "Strong Sell" ratings. */
  strongSell?: number;

  /** Consensus rating (e.g., "BUY", "HOLD", "SELL"). */
  rating?: string;
}

// ─── Screener ────────────────────────────────────────────────────────────────

/**
 * Request parameters for fetching gainers and losers.
 */
export interface GainersLosersRequest {
  /** Ranking period: PRE_MARKET, AFTER_MARKET, MIN_3, MIN_5, DAY_1, DAY_5, MONTH_1, MONTH_3, WEEK_52. */
  rankType: string;

  /** Market category. */
  category: MarketCategory;

  /** Sort field (e.g., "CHANGE_RATIO", "VOLUME", "MARKET_VALUE"). */
  sortBy: string;

  /** Sort direction (e.g., "ASC", "DESC"). */
  direction?: string;
}

/**
 * Request parameters for fetching most active instruments.
 */
export interface MostActiveRequest {
  /** Market category. */
  category: MarketCategory;

  /** Rank type filter. */
  rankType?: string;

  /** Sort field. */
  sortBy?: string;

  /** Sort direction (e.g., "ASC", "DESC"). */
  direction?: string;
}

/**
 * Request parameters for fetching market sectors ranking.
 */
export interface MarketSectorsRequest {
  /** Market category. */
  category: MarketCategory;

  /** Aggregation type. */
  aggType?: string;

  /** Ranking period. */
  period?: string;

  /** Sort direction (e.g., "ASC", "DESC"). */
  direction?: string;

  /** Cursor from the previous page. Omit for the first page. */
  paginationKey?: string;
}

/**
 * Request parameters for fetching the detail of a market sector.
 */
export interface MarketSectorsDetailRequest {
  /** Sector identifier. */
  sectorId: string;

  /** Market category. */
  category: MarketCategory;

  /** Ranking period. */
  period?: string;

  /** Sort field. */
  sortBy?: string;

  /** Sort direction (e.g., "ASC", "DESC"). */
  direction?: string;

  /** Cursor from the previous page. Omit for the first page. */
  paginationKey?: string;
}

/**
 * Request parameters for fetching high-dividend ranking.
 */
export interface HighDividendRequest {
  /** Market category. */
  category: MarketCategory;

  /** Sort field. */
  sortBy?: string;

  /** Sort direction (e.g., "ASC", "DESC"). */
  direction?: string;
}

/**
 * Request parameters for fetching 52-week high/low ranking.
 */
export interface FiftyTwoWeekRequest {
  /** Rank type: NEW_HIGH, NEAR_HIGH, NEW_LOW, NEAR_LOW. */
  rankType: string;

  /** Market category. */
  category: MarketCategory;

  /** Sort field. */
  sortBy?: string;

  /** Sort direction (e.g., "ASC", "DESC"). */
  direction?: string;
}

/**
 * A screener result item (used by gainers/losers and most active).
 */
export interface ScreenerItem {
  /** Ticker symbol. */
  symbol?: string;

  /** Instrument identifier. */
  instrumentId?: string;

  /** Instrument name. */
  name?: string;

  /** Current price. */
  price?: number;

  /** Price change. */
  change?: number;

  /** Price change ratio. */
  changeRatio?: number;

  /** Trading volume. */
  volume?: number;

  /** Turnover (trading value). */
  turnover?: number;

  /** Market capitalization. */
  marketCap?: number;
}

/**
 * A ranked stock returned by screener list endpoints.
 */
export interface ScreenerStock {
  /** Ticker symbol. */
  symbol?: string;

  /** Instrument identifier. */
  instrumentId?: string;

  /** Instrument name. */
  name?: string;

  /** Market category. */
  category?: string;

  /** Current/last price. */
  price?: number;

  /** Price change. */
  change?: number;

  /** Price change ratio. */
  changeRatio?: number;

  /** Trading volume. */
  volume?: number;

  /** Turnover (trading value). */
  turnover?: number;

  /** Market capitalization. */
  marketCap?: number;
}

/**
 * A market sector ranking entry.
 */
export interface MarketSector {
  /**
   * Sector identifier. Pass this value as `sectorId` to
   * `getMarketSectorsDetail`.
   */
  id?: string;

  /** Sector name. */
  name?: string;

  /** Price change ratio for the sector. */
  changeRatio?: number;

  /** Number of advancing instruments. */
  advanced?: number;

  /** Number of declining instruments. */
  declined?: number;

  /** Trading volume. */
  volume?: number;

  /** Turnover (trading value). */
  turnover?: number;
}

/**
 * A constituent instrument within a market sector.
 */
export interface MarketSectorDetail {
  /** Ticker symbol. */
  symbol?: string;

  /** Instrument identifier. */
  instrumentId?: string;

  /** Instrument name. */
  name?: string;

  /** Current/last price. */
  price?: number;

  /** Price change. */
  change?: number;

  /** Price change ratio. */
  changeRatio?: number;

  /** Trading volume. */
  volume?: number;
}

/**
 * A high-dividend ranked stock.
 */
export interface HighDividendStock {
  /** Ticker symbol. */
  symbol?: string;

  /** Instrument identifier. */
  instrumentId?: string;

  /** Instrument name. */
  name?: string;

  /** Current/last price. */
  price?: number;

  /** Dividend yield (as a decimal, e.g., 0.05 = 5%). */
  dividendYield?: number;

  /** Dividend amount per share. */
  dividend?: number;
}

/**
 * A stock ranked by 52-week high/low.
 */
export interface FiftyTwoWeekStock {
  /** Ticker symbol. */
  symbol?: string;

  /** Instrument identifier. */
  instrumentId?: string;

  /** Instrument name. */
  name?: string;

  /** Current/last price. */
  price?: number;

  /** 52-week high price. */
  high52Week?: number;

  /** 52-week low price. */
  low52Week?: number;

  /** Price change ratio. */
  changeRatio?: number;
}

/**
 * Response from screener endpoints (gainers/losers, most active).
 */
export interface ScreenerResponse {
  /** List of screener result items. */
  items: ScreenerItem[];

  /** Total number of results. */
  total?: number;

  /** Whether there are more pages. */
  hasNext?: boolean;
}

// ─── Watchlist ───────────────────────────────────────────────────────────────

/**
 * A watchlist item.
 */
export interface Watchlist {
  /** Unique watchlist identifier. */
  watchlistId: string;

  /** Watchlist name. */
  name: string;

  /** Sort order. */
  sort?: number;

  /** Number of instruments in the watchlist. */
  instrumentCount?: number;
}

/**
 * Request parameters for creating a watchlist.
 */
export interface CreateWatchlistRequest {
  /** Watchlist name. */
  name: string;

  /** Sort order. */
  sort?: number;
}

/**
 * Response from the create watchlist endpoint.
 */
export interface CreateWatchlistResponse {
  /** The newly created watchlist ID. */
  watchlistId: string;
}

/**
 * Request parameters for updating a watchlist.
 */
export interface UpdateWatchlistRequest {
  /** Watchlist ID to update. */
  watchlistId: string;

  /** New name for the watchlist. */
  name?: string;

  /** New sort order. */
  sort?: number;
}

/**
 * Request parameters for deleting a watchlist.
 */
export interface DeleteWatchlistRequest {
  /** Watchlist ID to delete. */
  watchlistId: string;
}

/**
 * Request parameters for fetching instruments in a watchlist.
 */
export interface WatchlistInstrumentsListRequest {
  /** Watchlist ID. */
  watchlistId: string;
}

/**
 * An instrument in a watchlist.
 */
export interface WatchlistInstrumentItem {
  /** Instrument symbol. */
  symbol: string;

  /** Market category. */
  category: string;

  /** Instrument identifier. */
  instrumentId?: string;
}

/**
 * Response from the get watchlist instruments endpoint.
 */
export interface WatchlistInstrumentsResponse {
  /** List of instruments in the watchlist. */
  instruments: WatchlistInstrumentItem[];
}

/**
 * Request parameters for adding instruments to a watchlist.
 */
export interface AddWatchlistInstrumentsRequest {
  /** Watchlist ID. */
  watchlistId: string;

  /** Instruments to add. */
  instruments: WatchlistInstrumentItem[];
}

/**
 * Request parameters for removing instruments from a watchlist.
 */
export interface RemoveWatchlistInstrumentsRequest {
  /** Watchlist ID. */
  watchlistId: string;

  /** Instruments to remove. */
  instruments: WatchlistInstrumentItem[];
}

/**
 * Request parameters for updating instruments in a watchlist (full replace).
 */
export interface UpdateWatchlistInstrumentsRequest {
  /** Watchlist ID. */
  watchlistId: string;

  /** New instrument list (replaces existing). */
  instruments: WatchlistInstrumentItem[];
}

// ─── Futures: Products and Product Classes ───────────────────────────────────

/**
 * Request parameters for fetching futures products.
 */
export interface FuturesProductsRequest {
  /** Market category (should be 'FUTURES'). */
  category: MarketCategory;

  /** Optional product class ID to filter by. */
  productClassId?: string;
}

/**
 * A futures product.
 */
export interface FuturesProduct {
  /** Product identifier. */
  productId?: string;

  /** Product name. */
  name?: string;

  /** Product symbol/code. */
  code?: string;

  /** Exchange the product is listed on. */
  exchange?: string;

  /** Product class ID this product belongs to. */
  productClassId?: string;
}

/**
 * Request parameters for fetching futures product classes.
 */
export interface FuturesProductClassesRequest {
  /** Market category (should be 'FUTURES'). */
  category: MarketCategory;
}

/**
 * A futures product class.
 */
export interface FuturesProductClass {
  /** Product class identifier. */
  productClassId?: string;

  /** Product class name. */
  name?: string;

  /** Description of the product class. */
  description?: string;
}

/**
 * Request parameters for fetching futures instruments.
 */
export interface FuturesInstrumentsRequest {
  /** Market category (should be 'FUTURES'). */
  category: MarketCategory;

  /** Comma-separated list of symbols to filter. */
  symbols?: string;

  /** Product code filter. */
  code?: string;

  /** Status filter. */
  status?: string;
}

/**
 * A futures instrument.
 */
export interface FuturesInstrument {
  /** Instrument identifier. */
  instrumentId?: string;

  /** Ticker symbol. */
  symbol?: string;

  /** Instrument name. */
  name?: string;

  /** Product code. */
  code?: string;

  /** Exchange code. */
  exchangeCode?: string;

  /** Expiration date (ISO format). */
  expirationDate?: string;

  /** Status of the instrument. */
  status?: string;
}

// ─── Futures Footprint ───────────────────────────────────────────────────────

/**
 * Request parameters for fetching futures footprint data.
 */
export interface FuturesFootprintRequest {
  /** Comma-separated list of futures symbols. */
  symbols: string;

  /** Market category (should be 'FUTURES'). */
  category: MarketCategory;

  /** Time interval for each footprint bar. */
  timespan: Timespan;

  /** Number of footprint bars to return. */
  count: number;

  /** Whether to include real-time (non-consolidated) data. */
  realTimeRequired?: boolean;

  /** Trading sessions filter. */
  tradingSessions?: string;
}

// ─── Option Market Data ──────────────────────────────────────────────────────

/** Request parameters for fetching option tick data. */
export interface OptionTicksRequest {
  /** Option symbol (e.g., "AAPL260522C00300000"). */
  symbol: string;
  /** Category, currently only US_OPTION. */
  category: string;
  /** Number of ticks, max 1200. Defaults to 30. */
  count?: number;
}

/** Request parameters for fetching option snapshot data. */
export interface OptionSnapshotsRequest {
  /** Comma-separated option symbols. */
  symbols: string;
  /** Category, currently only US_OPTION. */
  category: string;
}

/** Request parameters for fetching option historical bars. */
export interface OptionBarsRequest {
  /** Comma-separated option symbols. */
  symbols: string;
  /** Category, currently only US_OPTION. */
  category: string;
  /** Time interval for each bar. */
  timespan: Timespan;
  /** Number of bars to return. */
  count?: number;
  /** Whether to include real-time (non-consolidated) data. */
  realTimeRequired?: boolean;
}

/** A single option candlestick bar (per symbol). */
export interface OptionBar {
  /** Option symbol. */
  symbol?: string;

  /** Unix timestamp for the bar. */
  time?: number;

  /** Opening price. */
  open?: number;

  /** Highest price. */
  high?: number;

  /** Lowest price. */
  low?: number;

  /** Closing price. */
  close?: number;

  /** Trading volume. */
  volume?: number;

  /** Open interest. */
  openInterest?: number;
}

/**
 * A single option trade tick.
 *
 * All values are returned by the server as strings.
 */
export interface OptionTickItem {
  /** Timestamp when the trade occurred (string, as returned by the server). */
  time?: string;

  /** Trade price. */
  price?: string;

  /** Trade volume. */
  volume?: string;

  /** Trade side indicator. */
  side?: string;
}

/** Option tick data for a single contract. */
export interface OptionTick {
  /** Option symbol. */
  symbol?: string;

  /** Instrument identifier of the option contract. */
  instrumentId?: string;

  /** List of tick data points. */
  result?: OptionTickItem[];

  /** Data delay in minutes (non-zero for delayed quotes). */
  delayMinutes?: number;
}

/** A market data snapshot for a single option contract. */
export interface OptionSnapshot {
  /** Option symbol. */
  symbol?: string;

  /** Instrument identifier. */
  instrumentId?: string;

  /** Current/last price. */
  price?: number;

  /** Price change. */
  change?: number;

  /** Price change ratio. */
  changeRatio?: number;

  /** Trading volume. */
  volume?: number;

  /** Open interest. */
  openInterest?: number;

  /** Best bid price. */
  bidPrice?: number;

  /** Best ask price. */
  askPrice?: number;

  /** Implied volatility. */
  impliedVolatility?: number;

  /** Delta greek. */
  delta?: number;

  /** Gamma greek. */
  gamma?: number;

  /** Theta greek. */
  theta?: number;

  /** Vega greek. */
  vega?: number;

  /** Rho greek. */
  rho?: number;

  /** Timestamp of the snapshot. */
  timestamp?: number;
}

// ─── Option Contracts ──────────────────────────────────────────────────────

/** Request parameters for querying option contracts. */
export interface OptionContractsRequest {
  /** Market category (e.g., "US_OPTION"). */
  category: string;

  /** Comma-separated option symbols. */
  optionSymbols?: string;

  /** Comma-separated underlying symbols. */
  underlyingSymbols?: string;

  /** Status filter. */
  status?: string;

  /** Start of the expiration date range (ISO format). */
  startDate?: string;

  /** End of the expiration date range (ISO format). */
  endDate?: string;

  /** Root symbol filter. */
  rootSymbol?: string;

  /** Option type filter (e.g., "CALL", "PUT"). */
  optionType?: string;

  /** Option style filter (e.g., "AMERICAN", "EUROPEAN"). */
  style?: string;

  /** Lower bound (inclusive) for strike price. */
  strikePriceGte?: number;

  /** Upper bound (inclusive) for strike price. */
  strikePriceLte?: number;

  /** Price adjustment indicator. */
  ppind?: string;

  /** Whether to include deliverables. */
  showDeliverables?: boolean;

  /** Cursor from the previous page. Omit for the first page. */
  paginationKey?: string;
}

/** An option contract. */
export interface OptionContract {
  /** Option symbol. */
  symbol?: string;

  /** Instrument identifier. */
  instrumentId?: string;

  /** Underlying symbol. */
  underlyingSymbol?: string;

  /** Root symbol. */
  rootSymbol?: string;

  /** Option type (e.g., "CALL", "PUT"). */
  optionType?: string;

  /** Option style (e.g., "AMERICAN", "EUROPEAN"). */
  style?: string;

  /** Strike price. */
  strikePrice?: number;

  /** Expiration date (ISO format). */
  expirationDate?: string;

  /** Contract multiplier. */
  multiplier?: number;

  /** Contract status. */
  status?: string;
}

// ─── Crypto Instrument ───────────────────────────────────────────────────────

/** Request parameters for fetching crypto instruments. */
export interface CryptoInstrumentsRequest {
  /** Category, currently only US_CRYPTO. */
  category: string;
  /** Comma-separated crypto symbols (e.g., "BTCUSD,ALTUSD"). */
  symbols?: string;
  /** Status filter: OC (Tradable), CO (Liquidate only), NT (Non-Tradable). */
  status?: string;
  /** Cursor from the previous page. Omit for the first page. */
  paginationKey?: string;
}

/** Crypto instrument info. */
export interface CryptoInstrument {
  name?: string;
  instrumentId?: string;
  exchangeCode?: string;
  category?: string;
  symbol?: string;
  status?: string;
  minTradeAmt?: string;
  maxTradeAmt?: string;
  minTradeQty?: string;
  maxTradeQty?: string;
  priceStep?: string;
  lotSize?: string;
  currency?: string;
}

// ─── Fundamentals ────────────────────────────────────────────────────────────

/** A capital flow data point. */
export interface CapitalFlow {
  /** Ticker symbol. */
  symbol?: string;

  /** Date the flow was recorded (ISO format). */
  date?: string;

  /** Net inflow amount across all order sizes. */
  netInflow?: number;

  /** Super-large order net inflow. */
  superLargeInflow?: number;

  /** Large order net inflow. */
  largeInflow?: number;

  /** Medium order net inflow. */
  mediumInflow?: number;

  /** Small order net inflow. */
  smallInflow?: number;
}

/** An industry comparison metric entry. */
export interface IndustryComparison {
  /** Ticker symbol. */
  symbol?: string;

  /** Instrument name. */
  name?: string;

  /** Industry name. */
  industry?: string;

  /** Metric value used for comparison. */
  value?: number;

  /** Rank within the industry. */
  rank?: number;
}

/** A SEC filing record. */
export interface SecFiling {
  /** Filing form type (e.g., "10-K", "10-Q"). */
  formType?: string;

  /** Filing title. */
  title?: string;

  /** Filing date (ISO format). */
  filedDate?: string;

  /** URL to the filing document. */
  url?: string;
}

/** An earnings calendar entry. */
export interface EarningsCalendar {
  /** Ticker symbol. */
  symbol?: string;

  /** Reporting date (ISO format). */
  date?: string;

  /** Fiscal period (e.g., "Q1 2024"). */
  period?: string;

  /** Estimated earnings per share. */
  epsEstimate?: number;

  /** Actual earnings per share. */
  epsActual?: number;
}

/** A dividend calendar entry. */
export interface DividendCalendar {
  /** Ticker symbol. */
  symbol?: string;

  /** Ex-dividend date (ISO format). */
  exDate?: string;

  /** Record date (ISO format). */
  recordDate?: string;

  /** Payment date (ISO format). */
  payDate?: string;

  /** Dividend amount per share. */
  amount?: number;
}

/** A forecast EPS entry. */
export interface ForecastEps {
  /** Fiscal period (e.g., "FY2024"). */
  period?: string;

  /** Mean estimated earnings per share. */
  mean?: number;

  /** Highest estimated earnings per share. */
  high?: number;

  /** Lowest estimated earnings per share. */
  low?: number;

  /** Number of contributing analysts. */
  numberOfAnalysts?: number;
}

/** A fund split entry. */
export interface FundSplit {
  /** Split date (ISO format). */
  date?: string;

  /** Split ratio (e.g., "2:1"). */
  ratio?: string;
}

/** A fund rating entry. */
export interface FundRating {
  /** Rating agency. */
  agency?: string;

  /** Rating value. */
  rating?: string;

  /** Rating date (ISO format). */
  date?: string;
}

/** A fund performance entry. */
export interface FundPerformance {
  /** Performance period (e.g., "1Y", "3Y"). */
  period?: string;

  /** Return over the period (as a decimal). */
  return?: number;

  /** Benchmark return over the period (as a decimal). */
  benchmarkReturn?: number;
}

/** A fund net value entry. */
export interface FundNetValue {
  /** Net value date (ISO format). */
  date?: string;

  /** Net asset value per share. */
  netValue?: number;

  /** Accumulated net asset value per share. */
  accumulatedNetValue?: number;
}

/** A fund holding entry. */
export interface FundHolding {
  /** Held instrument symbol. */
  symbol?: string;

  /** Held instrument name. */
  name?: string;

  /** Weight of the holding (as a decimal). */
  weight?: number;

  /** Number of shares held. */
  shares?: number;
}

/** A fund file/document entry. */
export interface FundFile {
  /** File title. */
  title?: string;

  /** File type. */
  type?: string;

  /** File date (ISO format). */
  date?: string;

  /** URL to the file. */
  url?: string;
}

/** A fund dividend entry. */
export interface FundDividend {
  /** Ex-dividend date (ISO format). */
  exDate?: string;

  /** Payment date (ISO format). */
  payDate?: string;

  /** Dividend amount per share. */
  amount?: number;
}

/** Fund brief/summary information. */
export interface FundBrief {
  /** Fund symbol. */
  symbol?: string;

  /** Fund name. */
  name?: string;

  /** Fund manager. */
  manager?: string;

  /** Inception date (ISO format). */
  inceptionDate?: string;

  /** Total net assets. */
  totalNetAssets?: number;

  /** Expense ratio (as a decimal). */
  expenseRatio?: number;
}

/** A fund allocation entry. */
export interface FundAllocation {
  /** Allocation category (e.g., "Equity", "Bond", "Cash"). */
  category?: string;

  /** Allocation weight (as a decimal). */
  weight?: number;
}

/** A financial indicators entry. */
export interface FinancialIndicators {
  /** Fiscal period (e.g., "Q1 2024"). */
  period?: string;

  /** Report date (ISO format). */
  date?: string;

  /** Return on equity (as a decimal). */
  roe?: number;

  /** Return on assets (as a decimal). */
  roa?: number;

  /** Gross margin (as a decimal). */
  grossMargin?: number;

  /** Net margin (as a decimal). */
  netMargin?: number;
}

/** A financial income statement entry. */
export interface FinancialIncome {
  /** Fiscal period. */
  period?: string;

  /** Report date (ISO format). */
  date?: string;

  /** Total revenue. */
  totalRevenue?: number;

  /** Gross profit. */
  grossProfit?: number;

  /** Operating income. */
  operatingIncome?: number;

  /** Net income. */
  netIncome?: number;
}

/** A financial cash flow statement entry. */
export interface FinancialCashflow {
  /** Fiscal period. */
  period?: string;

  /** Report date (ISO format). */
  date?: string;

  /** Operating cash flow. */
  operatingCashFlow?: number;

  /** Investing cash flow. */
  investingCashFlow?: number;

  /** Financing cash flow. */
  financingCashFlow?: number;

  /** Free cash flow. */
  freeCashFlow?: number;
}

/** A financial balance sheet entry. */
export interface FinancialBalanceSheet {
  /** Fiscal period. */
  period?: string;

  /** Report date (ISO format). */
  date?: string;

  /** Total assets. */
  totalAssets?: number;

  /** Total liabilities. */
  totalLiabilities?: number;

  /** Total shareholders' equity. */
  totalEquity?: number;
}

/** A financial alert entry. */
export interface FinancialAlert {
  /** Alert type. */
  type?: string;

  /** Alert level (e.g., "HIGH", "MEDIUM", "LOW"). */
  level?: string;

  /** Alert message. */
  message?: string;

  /** Alert date (ISO format). */
  date?: string;
}

// ─── Community ───────────────────────────────────────────────────────────────

/**
 * Parameters for creating a plain-text community post.
 */
export interface CreatePostRequest {
  /** Post content. */
  text: string;
  /** Optional ticker symbol. Provide it together with {@link category}. */
  symbol?: string;
  /** Optional ticker market category. Provide it together with {@link symbol}. */
  category?: MarketCategory;
}

/**
 * Parameters for creating a plain-text comment on a community post.
 */
export interface CreateCommentRequest {
  /** Parent post identifier. */
  postId: string;
  /** Comment content. */
  text: string;
}

/**
 * Parameters for listing community posts associated with a symbol.
 */
export interface ListPostsBySymbolRequest {
  /** Stock symbol. */
  symbol: string;
  /** Market category. */
  category: MarketCategory;
  /** Optional search keyword. */
  keyword?: string;
  /** Optional pagination key returned by a previous response. */
  paginationKey?: string;
}

/**
 * Response of creating a community post or comment, containing the new identifier.
 *
 * The server returns the created resource id; additional fields are passed
 * through untouched.
 */
export interface CommunityCreateResponse {
  /** Identifier of the created post or comment. */
  id?: string;
  [key: string]: unknown;
}

/**
 * A single hot-stock ranking entry from the community activity ranking.
 *
 * Field shape is passed through from the server; common fields are typed and
 * any extra fields remain accessible.
 */
export interface HotStock {
  /** Stock symbol. */
  symbol?: string;
  /** Market category. */
  category?: string;
  /** Ranking position. */
  rank?: number;
  [key: string]: unknown;
}

/**
 * A single community post entry.
 *
 * Field shape is passed through from the server; the post identifier is
 * typed and any extra fields remain accessible.
 */
export interface CommunityPost {
  /** Post identifier. */
  postId?: string;
  [key: string]: unknown;
}

// ─── News ──────────────────────────────────────────────────────────────────

/** News sentiment filter. */
export type NewsSentiment = 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL';

/**
 * Parameters for listing stock-related news.
 */
export interface StockNewsRequest {
  /** Stock symbol, e.g. `TSLA`. */
  symbol: string;
  /** Market category. Supported: `US_STOCK` (default), `HK_STOCK`. */
  category?: MarketCategory;
  /** Optional sentiment filter; omit to return all. */
  sentiment?: NewsSentiment;
  /** Optional pagination key returned by a previous response. */
  paginationKey?: string;
}

/**
 * Parameters for searching US market news by keyword. US only.
 */
export interface NewsSearchRequest {
  /** Search keyword, max 100 characters. */
  keyword: string;
  /** Optional start date in `yyyy-MM-dd`; defaults to 7 days ago on the server. */
  startDate?: string;
  /** Optional end date in `yyyy-MM-dd`; defaults to today on the server. */
  endDate?: string;
  /** Optional pagination key returned by a previous response. */
  paginationKey?: string;
}

/**
 * A single news article entry.
 *
 * Field shape is passed through from the server; the news identifier is
 * typed and any extra fields remain accessible.
 */
export interface NewsItem {
  /** News unique identifier. */
  newsId?: string;
  [key: string]: unknown;
}

/**
 * Full content of a news article.
 *
 * Field shape is passed through from the server; common fields are typed and
 * any extra fields remain accessible.
 */
export interface NewsDetail {
  /** News unique identifier. */
  newsId?: string;
  [key: string]: unknown;
}

// ─── Screener (extra) ────────────────────────────────────────────────────────

/**
 * The fear and greed index value.
 *
 * Field shape is passed through from the server; any fields remain accessible.
 */
export interface FearGreedIndex {
  [key: string]: unknown;
}

/**
 * Parameters for listing stock unusual activities.
 */
export interface StockUnusualActivitiesRequest {
  /** Stock symbol. Optional. */
  symbol?: string;
  /** Market category. Defaults to `US_STOCK`. */
  category?: MarketCategory;
  /** Maximum number of entries to return. */
  count?: number;
  /** Optional alert type filter. */
  alertTypes?: string;
  /** Whether extended-hours activities are required. */
  extendedHoursRequired?: boolean;
}

/**
 * A single stock unusual activity entry.
 *
 * Field shape is passed through from the server; any fields remain accessible.
 */
export interface StockUnusualActivity {
  [key: string]: unknown;
}

// ─── Fundamentals: Institution / Insider / Economic ──────────────────────────

/**
 * Parameters for searching institutions by keyword.
 */
export interface InstitutionSearchRequest {
  /** Search keyword. */
  keyword: string;
  /** Optional pagination key returned by a previous response. */
  paginationKey?: string;
}

/**
 * Parameters for listing an institution's holdings.
 */
export interface InstitutionHoldingsRequest {
  /** Institution CIK identifier. */
  cik: string;
  /** Optional pagination key returned by a previous response. */
  paginationKey?: string;
}

/**
 * Parameters for listing an institution's holding changes.
 */
export interface InstitutionHoldingChangesRequest {
  /** Institution CIK identifier. */
  cik: string;
  /** Position type (e.g. new/added/reduced/sold-out). */
  position: string;
  /** Maximum number of entries to return. */
  count?: number;
  /** Optional pagination key returned by a previous response. */
  paginationKey?: string;
}

/**
 * Parameters for listing insider transactions.
 */
export interface InsiderTransactionsRequest {
  /** Stock symbol. */
  symbol: string;
  /** Market category. Defaults to `US_STOCK`. */
  category?: MarketCategory;
  /** Optional transaction side filter. */
  side?: string;
  /** Optional pagination key returned by a previous response. */
  paginationKey?: string;
}

/**
 * Parameters for getting insider holdings.
 */
export interface InsiderHoldingsRequest {
  /** Stock symbol. */
  symbol: string;
  /** Market category. Defaults to `US_STOCK`. */
  category?: MarketCategory;
  /** Optional number of months to compare. */
  compareMonths?: number;
}

/**
 * Parameters for listing economic calendar entries.
 */
export interface EconomicCalendarRequest {
  /** Optional region filter. */
  region?: string;
  /** Optional start date in `yyyy-MM-dd`. */
  startDate?: string;
  /** Optional end date in `yyyy-MM-dd`. */
  endDate?: string;
  /** Optional pagination key returned by a previous response. */
  paginationKey?: string;
}

/**
 * A single institution entry (search result or holder).
 *
 * Field shape is passed through from the server; any fields remain accessible.
 */
export interface Institution {
  [key: string]: unknown;
}

/**
 * A single institution holding or holding-change entry.
 *
 * Field shape is passed through from the server; any fields remain accessible.
 */
export interface InstitutionHolding {
  [key: string]: unknown;
}

/**
 * A single insider transaction entry.
 *
 * Field shape is passed through from the server; any fields remain accessible.
 */
export interface InsiderTransaction {
  [key: string]: unknown;
}

/**
 * Insider holdings result.
 *
 * Field shape is passed through from the server; any fields remain accessible.
 */
export interface InsiderHoldings {
  [key: string]: unknown;
}

/**
 * A single economic calendar entry.
 *
 * Field shape is passed through from the server; any fields remain accessible.
 */
export interface EconomicCalendarEntry {
  [key: string]: unknown;
}

// ─── Data Client Interface ───────────────────────────────────────────────────

/**
 * Interface for the Data API client.
 *
 * Provides methods for querying market data including bars, quotes,
 * snapshots, ticks, and instrument metadata across stocks, futures, and crypto.
 */
export interface IDataClient {
  // ─── Stock Market Data ───────────────────────────────────────────────

  /** Fetches candlestick bar data for a single symbol. */
  getBars(params: BarsRequest): Promise<BarsResponse>;

  /** Fetches candlestick bar data for multiple symbols in a single call. */
  getBatchBars(params: BatchBarsRequest): Promise<BatchBarsResponse>;

  /** Fetches real-time quote with bid/ask depth for a single symbol. */
  getQuote(params: QuoteRequest): Promise<QuoteResponse>;

  /** Fetches snapshot data for one or more symbols. */
  getSnapshots(params: SnapshotsRequest): Promise<Snapshot[]>;

  /** Fetches tick-by-tick trade data for a single symbol. */
  getTicks(params: TicksRequest): Promise<TicksResponse>;

  /** Fetches footprint data for one or more stock symbols. */
  getFootprint(params: FootprintRequest): Promise<FootprintItem[]>;

  /** Fetches NOII (Net Order Imbalance Indicator) bar data. */
  getNoiiBars(params: NoiiBarsRequest): Promise<NoiiBar[]>;

  /** Fetches a NOII snapshot. */
  getNoiiSnapshot(params: NoiiSnapshotRequest): Promise<NoiiSnapshotResponse>;

  // ─── Futures ─────────────────────────────────────────────────────────

  /** Fetches candlestick bar data for futures instruments. */
  getFuturesBars(params: FuturesBarsRequest): Promise<BarsResponse>;

  /** Fetches snapshot data for futures instruments. */
  getFuturesSnapshots(params: FuturesSnapshotsRequest): Promise<Snapshot[]>;

  /** Fetches order book depth for a futures instrument. */
  getFuturesDepth(params: FuturesDepthRequest): Promise<DepthResponse>;

  /** Fetches tick data for a futures instrument. */
  getFuturesTicks(params: FuturesTicksRequest): Promise<TicksResponse>;

  /** Fetches footprint data for futures instruments. */
  getFuturesFootprint(params: FuturesFootprintRequest): Promise<FootprintItem[]>;

  /** Fetches futures products with optional product class filter. */
  getFuturesProducts(category: string, productClassId?: string): Promise<FuturesProduct[]>;

  /** Fetches futures product classes. */
  getFuturesProductClasses(category: string): Promise<FuturesProductClass[]>;

  /** Fetches futures instruments with optional code/status filters. */
  getFuturesInstruments(params: FuturesInstrumentsRequest): Promise<FuturesInstrument[]>;

  // ─── Options ─────────────────────────────────────────────────────────

  /** Fetches historical bars for option contracts. */
  getOptionBars(params: OptionBarsRequest): Promise<OptionBar[]>;

  /** Fetches tick data for an option contract. */
  getOptionTicks(params: OptionTicksRequest): Promise<OptionTick>;

  /** Fetches snapshot data for option contracts. */
  getOptionSnapshots(params: OptionSnapshotsRequest): Promise<OptionSnapshot[]>;

  /** Fetches option contracts with cursor pagination. */
  getOptionContracts(params: OptionContractsRequest): Promise<PaginatedResult<OptionContract>>;

  // ─── Crypto ──────────────────────────────────────────────────────────

  /** Fetches candlestick bar data for crypto instruments. */
  getCryptoBars(params: CryptoBarsRequest): Promise<BarsResponse>;

  /** Fetches snapshot data for crypto instruments. */
  getCryptoSnapshots(params: CryptoSnapshotsRequest): Promise<Snapshot[]>;

  /** Fetches crypto instruments with cursor pagination. */
  getCryptoInstruments(params: CryptoInstrumentsRequest): Promise<PaginatedResult<CryptoInstrument>>;

  // ─── Event Contracts ─────────────────────────────────────────────────

  /** Fetches the list of event categories. */
  getEventCategories(): Promise<EventCategory[]>;

  /** Fetches event series list with cursor pagination. */
  getEventSeriesList(params: EventSeriesListRequest): Promise<PaginatedResult<EventSeries>>;

  /** Fetches events within a series. */
  getEventEvents(params: EventEventsRequest): Promise<EventEvent[]>;

  /** Fetches event market instruments with cursor pagination. */
  getEventInstruments(params: EventInstrumentsRequest): Promise<PaginatedResult<EventInstrument>>;

  /** Fetches snapshot data for event market instruments. */
  getEventSnapshots(params: EventSnapshotsRequest): Promise<EventSnapshot[]>;

  /** Fetches order book depth for an event market instrument. */
  getEventDepth(params: EventDepthRequest): Promise<EventDepthResponse>;

  /** Fetches candlestick bar data for event market instruments. */
  getEventBars(params: EventBarsRequest): Promise<EventBarsItem[]>;

  /** Fetches tick data for an event market instrument. */
  getEventTicks(params: EventTicksRequest): Promise<EventTicksResponse>;

  // ─── Stock Instruments ───────────────────────────────────────────────

  /** Fetches stock instrument metadata with cursor pagination. */
  getInstruments(params: InstrumentsRequest): Promise<PaginatedResult<InstrumentInfo>>;

  // ─── Fundamentals ────────────────────────────────────────────────────

  /** Fetches company profile information for a symbol. */
  getCompanyProfile(symbol: string, category: string): Promise<CompanyProfile>;

  /** Fetches analyst target price data for a symbol. */
  getAnalystTargetPrice(symbol: string, category: string): Promise<AnalystTargetPrice>;

  /** Fetches analyst rating data for a symbol. */
  getAnalystRating(symbol: string, category: string): Promise<AnalystRating>;

  /** Fetches capital flow data for a symbol. */
  getCapitalFlow(symbol: string, category: string, count?: number): Promise<CapitalFlow[]>;

  /** Fetches industry comparison data for a symbol. */
  getIndustryComparison(symbol: string, category: string, sortBy?: string): Promise<IndustryComparison[]>;

  /** Fetches SEC filings for a symbol. */
  getSecFilings(symbol: string, category: string): Promise<SecFiling[]>;

  /** Fetches the earnings calendar for a symbol. */
  getEarningsCalendar(symbol: string, category: string): Promise<EarningsCalendar[]>;

  /** Fetches the dividend calendar for a symbol. */
  getDividendCalendar(symbol: string, category: string): Promise<DividendCalendar[]>;

  /** Fetches forecast EPS data for a symbol. */
  getForecastEps(symbol: string, category: string): Promise<ForecastEps[]>;

  /** Fetches fund split data for a symbol. */
  getFundSplits(symbol: string, category: string): Promise<FundSplit[]>;

  /** Fetches fund rating data for a symbol. */
  getFundRating(symbol: string, category: string): Promise<FundRating[]>;

  /** Fetches fund performance data for a symbol. */
  getFundPerformance(symbol: string, category: string): Promise<FundPerformance[]>;

  /** Fetches fund net value data for a symbol. */
  getFundNetValue(
    symbol: string,
    category: string,
    lastDate?: string,
    count?: number,
  ): Promise<FundNetValue[]>;

  /** Fetches fund holdings for a symbol. */
  getFundHoldings(symbol: string, category: string): Promise<FundHolding[]>;

  /** Fetches fund files/documents for a symbol. */
  getFundFiles(symbol: string, category: string): Promise<FundFile[]>;

  /** Fetches fund dividends for a symbol with cursor pagination. */
  getFundDividends(symbol: string, category: string, paginationKey?: string): Promise<PaginatedResult<FundDividend>>;

  /** Fetches fund brief/summary for a symbol. */
  getFundBrief(symbol: string, category: string): Promise<FundBrief>;

  /** Fetches fund allocation data for a symbol. */
  getFundAllocation(symbol: string, category: string): Promise<FundAllocation[]>;

  /** Fetches financial indicators for a symbol. */
  getFinancialsIndicators(
    symbol: string,
    category: string,
    type?: string,
    count?: number,
  ): Promise<FinancialIndicators[]>;

  /** Fetches income statements for a symbol. */
  getFinancialsIncome(
    symbol: string,
    category: string,
    type?: string,
    count?: number,
  ): Promise<FinancialIncome[]>;

  /** Fetches cash flow statements for a symbol. */
  getFinancialsCashflow(
    symbol: string,
    category: string,
    type?: string,
    count?: number,
  ): Promise<FinancialCashflow[]>;

  /** Fetches balance sheets for a symbol. */
  getFinancialsBalanceSheet(
    symbol: string,
    category: string,
    type?: string,
    count?: number,
  ): Promise<FinancialBalanceSheet[]>;

  /** Fetches financial alerts for a symbol. */
  getFinancialsAlert(symbol: string, category: string): Promise<FinancialAlert[]>;

  // ─── Screeners ───────────────────────────────────────────────────────

  /** Fetches gainers and losers from the screener. */
  getGainersLosers(params: GainersLosersRequest): Promise<ScreenerStock[]>;

  /** Fetches the most active instruments from the screener. */
  getMostActive(params: MostActiveRequest): Promise<ScreenerStock[]>;

  /** Fetches market sectors ranking with cursor pagination. */
  getMarketSectors(params: MarketSectorsRequest): Promise<PaginatedResult<MarketSector>>;

  /** Fetches the detail of a market sector with cursor pagination. */
  getMarketSectorsDetail(params: MarketSectorsDetailRequest): Promise<PaginatedResult<MarketSectorDetail>>;

  /** Fetches the high-dividend ranking. */
  getHighDividend(params: HighDividendRequest): Promise<HighDividendStock[]>;

  /** Fetches the 52-week high/low ranking. */
  get52WeekHighLow(params: FiftyTwoWeekRequest): Promise<FiftyTwoWeekStock[]>;

  // ─── Watchlists ──────────────────────────────────────────────────────

  /** Fetches all watchlists for the current user. */
  getWatchlists(): Promise<Watchlist[]>;

  /** Creates a new watchlist. */
  createWatchlist(name: string, sort?: number): Promise<CreateWatchlistResponse>;

  /** Updates an existing watchlist's name or sort order. */
  updateWatchlist(watchlistId: string, name?: string, sort?: number): Promise<void>;

  /** Deletes a watchlist by ID. */
  deleteWatchlist(watchlistId: string): Promise<void>;

  /** Fetches instruments in a specific watchlist. */
  getWatchlistInstruments(watchlistId: string): Promise<WatchlistInstrumentsResponse>;

  /** Adds instruments to a watchlist. */
  addWatchlistInstruments(watchlistId: string, instruments: WatchlistInstrumentItem[]): Promise<void>;

  /** Removes instruments from a watchlist. */
  removeWatchlistInstruments(watchlistId: string, instruments: WatchlistInstrumentItem[]): Promise<void>;

  /** Updates (replaces) the instrument list in a watchlist. */
  updateWatchlistInstruments(watchlistId: string, instruments: WatchlistInstrumentItem[]): Promise<void>;

  // ─── Community ─────────────────────────────────────────────────────────

  /** Creates a plain-text community post. */
  createPost(params: CreatePostRequest): Promise<CommunityCreateResponse>;

  /** Creates a plain-text comment on an existing community post. */
  createComment(params: CreateCommentRequest): Promise<CommunityCreateResponse>;

  /** Lists stocks ranked by community activity. */
  listHotStocks(): Promise<HotStock[]>;

  /** Lists community posts associated with a symbol. */
  listPostsBySymbol(params: ListPostsBySymbolRequest): Promise<PaginatedResult<CommunityPost>>;

  /** Gets detailed information for a community post. */
  getPost(postId: string): Promise<CommunityPost>;

  /** Lists posts created by the current user. */
  listMyPosts(paginationKey?: string): Promise<PaginatedResult<CommunityPost>>;

  // ─── News ──────────────────────────────────────────────────────────────

  /** Lists stock-related news with an optional sentiment filter. */
  getStockNews(params: StockNewsRequest): Promise<PaginatedResult<NewsItem>>;

  /** Searches US market news by keyword (US only). */
  getNewsSearch(params: NewsSearchRequest): Promise<PaginatedResult<NewsItem>>;

  /** Gets the full content of a news article by id (US only). */
  getNewsDetail(newsId: string): Promise<NewsDetail>;

  // ─── Screener (extra) ───────────────────────────────────────────────────

  /** Gets the fear and greed index. */
  getFearAndGreedIndex(category?: MarketCategory): Promise<FearGreedIndex>;

  /** Lists stock unusual activities. */
  getStockUnusualActivities(params?: StockUnusualActivitiesRequest): Promise<StockUnusualActivity[]>;

  // ─── Fundamentals: Institution / Insider / Economic ──────────────────────

  /** Searches institutions by keyword. */
  getInstitutionSearch(params: InstitutionSearchRequest): Promise<PaginatedResult<Institution>>;

  /** Lists an institution's holdings. */
  getInstitutionHoldings(params: InstitutionHoldingsRequest): Promise<PaginatedResult<InstitutionHolding>>;

  /** Lists an institution's holding changes. */
  getInstitutionHoldingChanges(
    params: InstitutionHoldingChangesRequest,
  ): Promise<PaginatedResult<InstitutionHolding>>;

  /** Lists insider transactions for a symbol. */
  getInsiderTransactions(params: InsiderTransactionsRequest): Promise<PaginatedResult<InsiderTransaction>>;

  /** Gets insider holdings for a symbol. */
  getInsiderHoldings(params: InsiderHoldingsRequest): Promise<InsiderHoldings>;

  /** Lists economic calendar entries. */
  getEconomicCalendars(params?: EconomicCalendarRequest): Promise<PaginatedResult<EconomicCalendarEntry>>;
}
