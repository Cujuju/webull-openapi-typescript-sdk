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
 * Modified in this fork: exports for the fetch transport, token stores,
 * SSE transport and SSE gap notification types.
 */

/**
 * Webull OpenAPI TypeScript SDK
 *
 * Public entry point — re-exports all public APIs for consumers.
 * Consumers can import everything from the single package entry point:
 *
 * ```typescript
 * import {
 *   WebullClient,
 *   TradeClient,
 *   DataClient,
 *   DataStreamingClient,
 *   GrpcEventClient,
 *   ValidationError,
 *   ApiError,
 *   EventType,
 * } from '@webull/openapi-sdk';
 * ```
 *
 * @module @webull/openapi-sdk
 */

// ─── WebullClient Facade ─────────────────────────────────────────────────────

export { WebullClient } from './client';
export type { WebullClientOptions } from './client';

// ─── Configuration ───────────────────────────────────────────────────────────

export { validateConfig, resolveConfig, VALID_REGIONS } from './config';
export type { ResolvedConfig } from './config';

// ─── Core Components ─────────────────────────────────────────────────────────

export { DefaultSigner, composeSignature } from './core/signer';
export type { ComposeSignatureOptions } from './core/signer';
export { DefaultEndpointResolver, ENDPOINT_MAP } from './core/endpoint-resolver';
export { resolveSignAlgorithm } from './core/sign-algorithm-resolver';
export { HttpClient } from './core/http-client';
export { DefaultRetryPolicy } from './core/retry';
export { TokenManager, FileTokenStore, MemoryTokenStore } from './core/token-manager';
export type { TokenManagerConfig, TokenStore, StoredToken } from './core/token-manager';
export type { FetchLike } from './core/transport';
export { createConsoleLogger, DEFAULT_LOGGER, maskToken, maskKey } from './core/logger';
export type { Logger, LogLevel } from './core/logger';

// ─── Error Classes ───────────────────────────────────────────────────────────

export {
  WebullSdkError,
  ValidationError,
  NetworkError,
  ApiError,
  AuthenticationError,
  ErrorCodes,
  parseApiError,
} from './core/errors';
export type { ErrorCode, ServerErrorResponse } from './core/errors';

// ─── Sub-Clients ─────────────────────────────────────────────────────────────

export { TradeClient } from './trade/trade-client';
export { DataClient } from './data/data-client';
export { DataStreamingClient } from './data/streaming-client';
export { GrpcEventClient, GRPC_PEER_MISSING } from './trade/events/grpc-event-client';
export { SseEventClient } from './trade/events/sse-event-client';
export { http2SseTransport } from './trade/events/sse-transport';
export type { SseTransport, SseTransportRequest, SseTransportResponse } from './trade/events/sse-transport';

// ─── Trade Event Types ───────────────────────────────────────────────────────

export { EventType, BusinessEventType, SubscribeStatus } from './trade/events/types';
export type {
  GrpcEventConfig,
  SseEventConfig,
  TradeEventSubscribeRequest,
  TradeEvent,
  TradeEventSubscription,
  SseTradeEventSubscription,
  TradeEventGap,
  ITradeEventClient,
} from './trade/events/types';

// ─── Common Types ────────────────────────────────────────────────────────────

export { VALID_SERVICE_TYPES, DEFAULT_API_VERSION } from './types/common';
export type {
  Region,
  ServiceType,
  SignAlgorithm,
  SdkConfig,
  RetryConfig,
  PaginationParams,
  PaginatedResult,
  ApiVersion,
  ApiResponse,
  SignatureParams,
  SignResult,
  IEndpointResolver,
  ISigner,
  IRetryPolicy,
  HttpRequestOptions,
  IHttpClient,
} from './types/common';

// ─── Trade Types ─────────────────────────────────────────────────────────────

export type {
  OrderSide,
  OrderType,
  TimeInForce,
  TradingSession,
  OrderStatus,
  AccountType,
  PositionSide,
  CloseContract,
  NoPartyId,
  OptionOrderItemLeg,
  TradeOrderItem,
  CreateTokenResponse,
  CheckTokenResponse,
  Account,
  AccountCurrencyAsset,
  AccountBalanceInfo,
  CommonPositionInfo,
  AccountPositionsInfo,
  AccountPositionDetailsInfo,
  PreviewOrderResponse,
  TradeOrderResponse,
  BatchOrderResult,
  TradeBatchPlaceResponse,
  OrderCommissionItem,
  OrderFeeItem,
  NOrderItemLeg,
  NOrderItem,
  OrderHistory,
  OrderExecution,
  Activity,
  TransferActivitiesRequest,
  TransferActivity,
  ITradeClient,
} from './types/trade';

// ─── Data Types ──────────────────────────────────────────────────────────────

export type {
  Timespan,
  MarketCategory,
  DataTradingSession,
  DataTradingSessions,
  AdjustType,
  BarsRequest,
  BatchBarsRequest,
  Bar,
  BarsResponse,
  BatchBarsResponse,
  BatchBarsItem,
  QuoteRequest,
  QuoteLevel,
  QuoteResponse,
  SnapshotsRequest,
  Snapshot,
  TicksRequest,
  Tick,
  TicksResponse,
  InstrumentsRequest,
  InstrumentInfo,
  InstrumentsResponse,
  FuturesBarsRequest,
  FuturesSnapshotsRequest,
  FuturesDepthRequest,
  DepthLevel,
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
  EventDepthLevel,
  EventDepthResponse,
  EventBarsRequest,
  EventBarsItem,
  EventTicksRequest,
  EventTickRecord,
  EventTicksResponse,
  Watchlist,
  CreateWatchlistRequest,
  CreateWatchlistResponse,
  UpdateWatchlistRequest,
  DeleteWatchlistRequest,
  WatchlistInstrumentsListRequest,
  WatchlistInstrumentItem,
  WatchlistInstrumentsResponse,
  AddWatchlistInstrumentsRequest,
  RemoveWatchlistInstrumentsRequest,
  UpdateWatchlistInstrumentsRequest,
  FootprintRequest,
  FootprintBar,
  FootprintItem,
  NoiiBarsRequest,
  NoiiBar,
  NoiiBarsResponse,
  NoiiSnapshotRequest,
  NoiiSnapshotResponse,
  CompanyProfileRequest,
  CompanyProfile,
  AnalystTargetPriceRequest,
  AnalystTargetPrice,
  AnalystRatingRequest,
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
  ScreenerItem,
  ScreenerResponse,
  ScreenerStock,
  MarketSector,
  MarketSectorDetail,
  HighDividendStock,
  FiftyTwoWeekStock,
  FuturesProductsRequest,
  FuturesProduct,
  FuturesProductClassesRequest,
  FuturesProductClass,
  FuturesInstrumentsRequest,
  FuturesInstrument,
  FuturesFootprintRequest,
  IDataClient,
  OptionBarsRequest,
  OptionBar,
  OptionTicksRequest,
  OptionTickItem,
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
  NewsSentiment,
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
} from './types/data';

// ─── Streaming Types ─────────────────────────────────────────────────────────

export type {
  ProxyConfig,
  StreamingConfig,
  SubscriptionParams,
  MarketData,
  NoticeData,
  IDataStreamingClient,
} from './types/streaming';
