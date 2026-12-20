# Contributing to Webull OpenAPI TypeScript SDK

Thank you for your interest in contributing to the Webull OpenAPI TypeScript SDK. This document provides guidelines and instructions for contributing.

## Table of Contents

- [Code of Conduct](#code-of-conduct)
- [Getting Started](#getting-started)
- [Development Setup](#development-setup)
- [Project Structure](#project-structure)
- [Coding Standards](#coding-standards)
- [Testing](#testing)
- [Pull Request Process](#pull-request-process)
- [Reporting Issues](#reporting-issues)

## Code of Conduct

By participating in this project, you agree to maintain a respectful and inclusive environment for everyone. Please be considerate in your interactions with other contributors.

## Getting Started

1. Fork the repository on GitHub
2. Clone your fork locally
3. Create a new branch for your feature or bug fix
4. Make your changes
5. Submit a pull request

## Development Setup

### Prerequisites

- Node.js 18 or later
- npm 9 or later (or yarn/pnpm)
- Git

### Installation

```bash
# Clone the repository
git clone https://github.com/webull-inc/webull-openapi-typescript-sdk.git
cd webull-openapi-typescript-sdk

# Install dependencies
npm install

# Build the project
npm run build

# Run tests
npm test

# Run linting
npm run lint
```

### Available Scripts

| Script | Description |
|--------|-------------|
| `npm run build` | Compile TypeScript to JavaScript (CommonJS) |
| `npm test` | Run the test suite with vitest |
| `npm run test:coverage` | Run tests with coverage report |
| `npm run lint` | Run ESLint on source files |
| `npm run lint:fix` | Auto-fix linting issues |
| `npm run typecheck` | Run TypeScript type checking without emitting |
| `npm run smoke:pack` | Pack the SDK, install it into a clean project and verify it works (run `npm run build` first) |
| `npm run smoke:git` | Install the committed `HEAD` through a git URL (as customers do) and verify it works |

`prepare` runs `npm run build`, so `npm ci` / `npm install` builds the SDK, and
installing from a git URL produces a usable package.

## Project Structure

```
src/
├── index.ts                    # Public entry point, re-exports
├── client.ts                   # WebullClient (facade)
├── config.ts                   # Configuration types and validation
├── core/
│   ├── signer.ts               # HMAC signature composition
│   ├── endpoint-resolver.ts    # Region to hostname mapping
│   ├── http-client.ts          # fetch-based HTTP client with signing
│   ├── transport.ts            # Native fetch transport (timeout, abort)
│   ├── token-manager.ts        # 2FA token flow and token stores
│   ├── retry.ts                # RetryPolicy, backoff strategies
│   └── errors.ts               # Error class hierarchy
├── trade/
│   ├── trade-client.ts         # Trade API methods
│   ├── types.ts                # Trade request/response types
│   └── events/
│       ├── grpc-event-client.ts # gRPC streaming client (optional peers)
│       ├── sse-event-client.ts  # SSE streaming client
│       ├── sse-transport.ts     # Native HTTP/2 SSE transport
│       ├── events.proto         # Protobuf definition
│       └── types.ts             # Event types
├── data/
│   ├── data-client.ts          # Data API methods
│   ├── streaming-client.ts     # MQTT streaming client
│   └── types.ts                # Data request/response types
└── types/
    ├── common.ts               # Shared types (Region, enums)
    ├── trade.ts                # Trade-specific types
    └── data.ts                 # Data-specific types
```

## Coding Standards

### General Guidelines

- Write all code, comments, and documentation in English only
- Use TypeScript strict mode — no `any` types unless absolutely necessary
- Prefer `const` over `let`; avoid `var`
- Use async/await over raw Promises
- Keep functions focused and small (single responsibility)

### File Headers

Every source file must include the Apache 2.0 license header:

```typescript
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
```

### Documentation

- Add JSDoc comments to all public interfaces, classes, methods, and functions
- Include `@param` and `@returns` tags for function documentation
- Include `@throws` tags when a function may throw specific error types
- Provide usage examples in JSDoc `@example` blocks for complex APIs

### Naming Conventions

| Element | Convention | Example |
|---------|-----------|---------|
| Files | kebab-case | `http-client.ts` |
| Classes | PascalCase | `HttpClient` |
| Interfaces | PascalCase with `I` prefix | `IHttpClient` |
| Functions/Methods | camelCase | `getAccountList` |
| Constants | UPPER_SNAKE_CASE | `DEFAULT_TIMEOUT` |
| Type aliases | PascalCase | `Region` |
| Enums | PascalCase | `OrderSide` |

### Error Handling

- Always use the SDK error hierarchy (`WebullSdkError`, `ValidationError`, `NetworkError`, `ApiError`, `AuthenticationError`)
- Preserve error cause chains using the `cause` parameter
- Never swallow errors silently
- Validate inputs early and throw `ValidationError` before making network calls

### Imports

- Use named imports over default imports
- Group imports: Node.js built-ins first, then external packages, then internal modules
- Use relative paths for internal imports

## Testing

### Test Framework

This project uses [vitest](https://vitest.dev/) as the test runner.

### Writing Tests

- Place test files next to the source file with a `.test.ts` suffix
- Write unit tests for core logic
- Use descriptive test names that explain the expected behavior
- Avoid mocking unless testing integration boundaries (HTTP, MQTT, gRPC)

### Test Structure

```typescript
import { describe, it, expect } from 'vitest';

describe('ModuleName', () => {
  describe('methodName', () => {
    it('should handle the normal case', () => {
      // Arrange
      // Act
      // Assert
    });

    it('should throw ValidationError for invalid input', () => {
      // ...
    });
  });
});
```

### Running Tests

```bash
# Run all tests
npm test

# Run tests in watch mode
npm run test:watch

# Run tests with coverage
npm run test:coverage

# Run a specific test file
npx vitest run src/core/signer.test.ts
```

## Pull Request Process

### Before Submitting

1. Ensure your code compiles without errors: `npm run build`
2. Ensure all tests pass: `npm test`
3. Ensure linting passes: `npm run lint`
4. Add tests for any new functionality
5. Update documentation if you changed public APIs

### PR Guidelines

- Keep PRs focused on a single change or feature
- Write a clear PR title and description
- Reference any related issues in the PR description
- Ensure the PR passes all CI checks

### PR Title Format

Use conventional commit format for PR titles:

```
feat: add support for crypto order placement
fix: correct signature computation for empty body
docs: update README with streaming examples
test: add property tests for retry policy
refactor: simplify endpoint resolution logic
```

### Review Process

1. A maintainer will review your PR within a few business days
2. Address any feedback or requested changes
3. Once approved, a maintainer will merge the PR

## Reporting Issues

### Bug Reports

When reporting a bug, please include:

- SDK version
- Node.js version
- Operating system
- Steps to reproduce
- Expected behavior
- Actual behavior
- Error messages or stack traces (if applicable)

### Feature Requests

When requesting a feature, please include:

- Use case description
- Proposed API design (if applicable)
- Any relevant examples from other SDKs

## Questions?

If you have questions about contributing, please open a GitHub issue with the "question" label.

---

Thank you for contributing to the Webull OpenAPI TypeScript SDK!

<!-- Modified in this fork: project structure lists the fetch and HTTP/2 transports. -->
