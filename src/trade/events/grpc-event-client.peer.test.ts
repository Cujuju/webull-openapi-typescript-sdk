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
 * Modified in this fork: new file. Missing optional gRPC peer behavior.
 */

import { describe, expect, it, vi } from 'vitest';

vi.mock('@grpc/grpc-js', () => {
  throw new Error("Cannot find module '@grpc/grpc-js'");
});

import { GRPC_PEER_MISSING, GrpcEventClient } from './grpc-event-client';
import { WebullSdkError } from '../../core/errors';

describe('GrpcEventClient without the optional gRPC peers', () => {
  it('constructs without loading gRPC', () => {
    expect(() => new GrpcEventClient({ appKey: 'k', appSecret: 's', region: 'us' })).not.toThrow();
  });

  it('subscribe() rejects with GRPC_PEER_MISSING and releases the lock', async () => {
    const client = new GrpcEventClient({ appKey: 'k', appSecret: 's', region: 'us' });
    for (let i = 0; i < 2; i++) {
      const error = await client.subscribe({ accounts: ['A1'] }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(WebullSdkError);
      expect((error as WebullSdkError).code).toBe(GRPC_PEER_MISSING);
      expect((error as Error).message).toMatch(/optional peer dependencies @grpc\/grpc-js and @grpc\/proto-loader/);
    }
  });
});
