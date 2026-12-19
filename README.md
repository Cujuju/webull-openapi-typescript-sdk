# Webull OpenAPI TypeScript SDK

> **Fork notice:** this fork modifies the original SDK: native `fetch` replaces Axios, the SSE channel uses native HTTP/2 with gap notifications, MQTT streaming recovers desired subscriptions, token storage is injectable, 2FA runs only through `authenticate()`, and the gRPC packages are optional peers. See [Transport and Authentication](#transport-and-authentication).

<!-- Badges placeholder -->
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE.txt)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D18-green.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue.svg)](https://www.typescriptlang.org/)
[![npm version](https://img.shields.io/npm/v/@webull/openapi-sdk.svg)](https://www.npmjs.com/package/@webull/openapi-sdk)

The official TypeScript/Node.js SDK for the [Webull OpenAPI](https://openapi.webull.com/) platform. This SDK provides typed access to Webull trading, market data, and real-time streaming services.

## Table of Contents

- [Features](#features)
- [Requirements](#requirements)
- [Installation](#installation)
- [Quick Start](#quick-start)
- [API Overview](#api-overview)
  - [Trade API](#trade-api)
  - [Data API](#data-api)
  - [Real-time Streaming (MQTT)](#real-time-streaming-mqtt)
  - [Trade Events (gRPC)](#trade-events-grpc)
- [Configuration](#configuration)
  - [Basic Configuration](#basic-configuration)
  - [Custom Endpoints](#custom-endpoints)
  - [Retry Policy](#retry-policy)
  - [Logging](#logging)
- [Supported Regions](#supported-regions)
- [Error Handling](#error-handling)
- [Examples](#examples)
- [Contributing](#contributing)
- [License](#license)

## Features

- Full TypeScript support with comprehensive type definitions
- Automatic HMAC request signing (SHA-1 and SHA-256)
- Multi-region endpoint resolution (US, HK, JP, SG, TH, AU, MY, UK)
- HTTP REST client for Trade and Data APIs
- MQTT streaming client for real-time market data
- gRPC streaming client for trade event notifications (optional peers)
- SSE trade event client over native HTTP/2
- Injectable `fetch`, token storage and SSE transport; `AbortSignal` support
- Configurable retry policy with exponential backoff
- CommonJS build that works with both `require()` and `import`
- Zero browser dependencies (Node.js native crypto)

## Requirements

- Node.js 18 or later
- A Webull OpenAPI application (app_key and app_secret)

## Installation

```bash
npm install @webull/openapi-sdk
```

Runtime dependencies are `mqtt` and `protobufjs`. The gRPC trade event client (`client.events`) also needs its optional peers:

```bash
npm install @grpc/grpc-js @grpc/proto-loader
```

Without them, `client.events.subscribe()` rejects with a `WebullSdkError` whose `code` is `GRPC_PEER_MISSING`; everything else, including `client.sseEvents`, works.

Or with yarn:

```bash
yarn add @webull/openapi-sdk
```

Or with pnpm:

```bash
pnpm add @webull/openapi-sdk
```

## Quick Start

```typescript
import { WebullClient } from '@webull/openapi-sdk';

// Create a client instance with your credentials
const client = new WebullClient({
  appKey: 'your-app-key',
  appSecret: 'your-app-secret',
  region: 'us',
});

// Fetch account list
const accounts = await client.trade.getAccountList();
console.log('Accounts:', accounts);

// Get real-time stock snapshot
const snapshot = await client.data.getSnapshots({
  symbols: 'AAPL,GOOGL',
  category: 'US_STOCK',
});
console.log('Snapshots:', snapshot);
```

## API Overview

### Trade API

The Trade API provides access to account management, order operations, and instrument queries.

```typescript
// Account management
const accounts = await client.trade.getAccountList();
const balance = await client.trade.getAccountBalance('account-id');
const positions = await client.trade.getAccountPositions('account-id');

// Place an order
const order = await client.trade.placeOrder('account-id', {
  symbol: 'AAPL',
  side: 'BUY',
  orderType: 'LIMIT',
  timeInForce: 'DAY',
  quantity: 10,
  limitPrice: 150.00,
});

// Query orders
const openOrders = await client.trade.getOpenOrders('account-id');
const orderDetail = await client.trade.getOrderDetails('account-id', order.clientOrderId);

// Cancel an order
await client.trade.cancelOrder('account-id', order.clientOrderId);
```

### Data API

The Data API provides access to market data including bars, quotes, snapshots, and ticks.

```typescript
// Get candlestick bars
const bars = await client.data.getBars({
  symbol: 'AAPL',
  category: 'US_STOCK',
  timespan: 'D',
  count: 30,
});

// Get real-time quotes
const quote = await client.data.getQuote({
  symbol: 'AAPL',
  category: 'US_STOCK',
});

// Get snapshots for multiple symbols
const snapshots = await client.data.getSnapshots({
  symbols: 'AAPL,MSFT,GOOGL',
  category: 'US_STOCK',
});

// Get instrument information
const instruments = await client.data.getInstruments({
  symbols: 'AAPL',
  category: 'US_STOCK',
});
```

### Real-time Streaming (MQTT)

Subscribe to real-time market data updates via MQTT.

```typescript
// Connect to the streaming service
await client.streaming.connect();

// Subscribe to market data
await client.streaming.addSubscription({
  symbols: ['AAPL', 'MSFT'],
  category: 'US_STOCK',
  subTypes: ['QUOTE', 'TICK'],
});

// Listen for market data updates
client.streaming.on('message', (data) => {
  console.log('Market data:', data);
});

client.streaming.on('error', (error) => {
  console.error('Streaming error:', error);
});

// Disconnect when done
await client.streaming.disconnect();
```

**Recovery (fork).** After a connection loss the client reconnects per `streaming.retry` and replays only what the new connection lacks. A subscription that fails to replay stays in `getSubscriptions()` and is retried on the next attempt; confirmed entries are not re-sent, and adding the same symbols, category and sub-types twice tracks one entry. `removeSubscription()` and `removeAllSubscriptions()` record the intent before the request: a removed entry is never replayed, and an unsubscribe that failed is retried on the next reconnect or connect. Subscribe and unsubscribe calls run one at a time. `disconnect()` cancels a pending connect or backoff. Once the retry policy gives up, `error` reports it and the desired set is kept for the next `connect()`.

### Trade Events (gRPC)

Subscribe to real-time trade event notifications via gRPC. Requires the optional peers `@grpc/grpc-js` and `@grpc/proto-loader`.

```typescript
// Subscribe to trade events for specific accounts
const subscription = await client.events.subscribe({
  accounts: ['account-id-1', 'account-id-2'],
});

// Listen for trade events (order status changes, fills, etc.)
subscription.on('data', (event) => {
  console.log('Trade event:', event.eventType, event.payload);
});

subscription.on('error', (error) => {
  console.error('Event stream error:', error);
});

// Cancel the subscription when done
subscription.cancel();
```

## Configuration

### Basic Configuration

```typescript
import { WebullClient } from '@webull/openapi-sdk';

const client = new WebullClient({
  // Required parameters
  appKey: 'your-app-key',
  appSecret: 'your-app-secret',
  region: 'us',

  // Optional: access token for authenticated endpoints
  accessToken: 'your-access-token',

  // Optional: request timeout in milliseconds (default: 15000)
  timeout: 20000,
});
```

### Custom Endpoints

Override default endpoint resolution for specific service types:

```typescript
const client = new WebullClient({
  appKey: 'your-app-key',
  appSecret: 'your-app-secret',
  region: 'us',
  endpoints: {
    'api': 'custom-api.example.com', // trading and market data HTTP API
    'quotes-api': 'custom-data.example.com', // market data MQTT streaming
    'events-api': 'custom-events.example.com',
  },
});
```

### Transport and Authentication

REST and token requests use the runtime's global `fetch` unless you inject one. Redirects are never followed (`redirect: 'manual'`), because following a 307/308 would re-send a signed write. A 3xx response surfaces as an `ApiError`. An injected `fetch` must honor `redirect: 'manual'`; a response with `redirected: true` is rejected as a `NetworkError`. A request `signal` aborts the request and any retry wait; the abort reason is rethrown unchanged and never retried.

```typescript
import { WebullClient, MemoryTokenStore } from '@webull/openapi-sdk';

const client = new WebullClient({
  appKey: 'your-app-key',
  appSecret: 'your-app-secret',
  region: 'us',
  fetch: myFetch,                                // optional; defaults to globalThis.fetch
  retry: { maxAttempts: 0 },                     // optional; disables retries
  token: { tokenStore: new MemoryTokenStore() }, // optional; defaults to <cwd>/conf/token.txt
});

// 2FA runs only here. It may wait for approval in the Webull App.
await client.authenticate({ signal: AbortSignal.timeout(120_000) });
```

- **Explicit authentication.** Business requests never start the 2FA flow. An `INVALID_TOKEN` response surfaces as an `ApiError` (401) and the request is not replayed, so a write is sent exactly once. Call `authenticate()` again, then retry the request yourself. `initialize()` remains as an alias.
- **Token storage.** Implement `TokenStore` (`load`, `save`, `clear`; sync or async) to keep tokens in your own storage. Each client owns its store. `FileTokenStore(dir)` keeps the previous `token.txt` format; `token.tokenDir` and `WEBULL_OPENAPI_TOKEN_DIR` still select its directory.
- **SSE transport.** `client.sseEvents` uses native HTTP/2 (`node:http2`): TLS for `tlsEnable: true`, cleartext h2c otherwise. Inject `sseEvents.transport` to replace it. `subscription.cancel()` and the subscribe request's `signal` abort the connect phase as well as the live stream.
- **SSE lifecycle.** One subscription per client. It ends on `cancel()`, signal abort, a fatal frame (`authError`, `subscribeExpired`), a non-429 4xx, or exhausted retries. The client then accepts a new `subscribe()` at once, including from an `end` listener. HTTP 429 and `numOfConnExceed` retry with jittered exponential backoff; the retry count and backoff restart after each established stream. Any chunk, including the server's heartbeat comments, resets `readTimeout` (default 45s).
- **SSE gaps.** The channel cannot resume, so events sent while reconnecting are lost. When a replacement stream is established, the subscription emits `gap` (`TradeEventGap`: `disconnectedAt`, `reconnectedAt`, `attempts`). Reconcile orders and positions through the REST API when it fires:

  ```typescript
  const sub = await client.sseEvents.subscribe({ accounts: [accountId] });
  sub.on('gap', async () => {
    const open = await client.trade.listOpenOrders(accountId); // reconcile local state
  });
  ```

### Retry Policy

Configure retry behavior for transient failures.

> **Only GET requests are retried.** POST requests (placing, replacing and cancelling orders, and all other writes) are never retried automatically, because the server may already have processed the first attempt and a retry could create a duplicate order. If a POST fails with a timeout or a gateway error, check the result (for example, query the order by its `clientOrderId`) before submitting again.

```typescript
const client = new WebullClient({
  appKey: 'your-app-key',
  appSecret: 'your-app-secret',
  region: 'us',
  retry: {
    // Maximum number of retry attempts (default: 3)
    maxAttempts: 5,
    // Backoff strategy: 'fixed' or 'exponential' (default: 'exponential')
    backoff: 'exponential',
    // Base delay in milliseconds (default: 1000)
    baseDelay: 500,
    // Maximum delay in milliseconds (default: 30000)
    maxDelay: 60000,
    // HTTP status codes that trigger retry (default: [429, 500, 502, 503, 504])
    retryableStatuses: [429, 500, 502, 503, 504],
  },
});
```

Set `maxAttempts: 0` to disable retries.

### Logging

By default the SDK writes only warnings and errors to the console, for example the prompt to approve 2FA in the Webull App. Credentials in log lines are masked, and request and response bodies are never logged.

```typescript
import { WebullClient, createConsoleLogger } from '@webull/openapi-sdk';

// Show every step while troubleshooting: 'debug' | 'info' | 'warn' (default) | 'error' | 'silent'
const client = new WebullClient({
  appKey: 'your-app-key',
  appSecret: 'your-app-secret',
  region: 'us',
  logger: createConsoleLogger('debug'),
});

// Or forward SDK logs to your own logger (any object with debug/info/warn/error methods, e.g. pino or winston)
const client2 = new WebullClient({
  appKey: 'your-app-key',
  appSecret: 'your-app-secret',
  region: 'us',
  logger: myLogger,
});
```

## Supported Regions

| Region Code | Description | API Host |
|-------------|-------------|----------|
| `us` | United States | api.webull.com |
| `hk` | Hong Kong | api.webull.hk |
| `jp` | Japan | api.webull.co.jp |
| `sg` | Singapore | api.webull.com.sg |
| `th` | Thailand | api.webull.co.th |
| `au` | Australia | api.webull.com.au |
| `my` | Malaysia | api.webull.com.my |
| `uk` | United Kingdom | api.webull-uk.com |

## Error Handling

The SDK provides a structured error hierarchy for different failure scenarios:

```typescript
import {
  WebullSdkError,
  ValidationError,
  NetworkError,
  ApiError,
  AuthenticationError,
} from '@webull/openapi-sdk';

try {
  const accounts = await client.trade.getAccountList();
} catch (error) {
  if (error instanceof ValidationError) {
    // Client-side validation failed (e.g., missing required parameter)
    console.error('Validation error:', error.message);
  } else if (error instanceof AuthenticationError) {
    // Signing or authentication failed
    console.error('Auth error:', error.message);
  } else if (error instanceof ApiError) {
    // Server returned a non-2xx response
    console.error('API error:', error.statusCode, error.serverMessage);
    console.error('Request ID:', error.requestId);
  } else if (error instanceof NetworkError) {
    // Network-level failure (timeout, connection refused)
    console.error('Network error:', error.message);
    console.error('Cause:', error.cause);
  }
}
```

## Examples

For more detailed examples, see the [examples/](./examples/) directory:

- `examples/account-info.ts` - Fetching account information
- `examples/place-order.ts` - Placing and managing orders
- `examples/market-data.ts` - Querying market data
- `examples/streaming.ts` - Real-time market data streaming
- `examples/trade-events.ts` - Trade event subscriptions

## Contributing

We welcome contributions from the community. Please read our [Contributing Guide](CONTRIBUTING.md) for details on:

- Development setup
- Coding standards
- Pull request process
- Code of conduct

## License

This project is licensed under the Apache License 2.0 - see the [LICENSE.txt](LICENSE.txt) file for details.

Third-party dependency licenses are listed in [NOTICE.txt](NOTICE.txt) and individual license files are available in the [licenses/](licenses/) directory.
