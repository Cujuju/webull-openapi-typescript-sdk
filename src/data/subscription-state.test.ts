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
 * Modified in this fork: new file. Tests for MQTT subscription state.
 */
import { describe, it, expect } from 'vitest';
import { SubscriptionState, subscriptionKey } from './subscription-state';

const A = { symbols: ['AAPL', 'MSFT'], category: 'US_STOCK', subTypes: ['QUOTE', 'TICK'] };
const B = { symbols: ['TSLA'], category: 'US_STOCK', subTypes: ['SNAPSHOT'] };

describe('SubscriptionState', () => {
  it('keys ignore symbol and subType order', () => {
    expect(subscriptionKey(A)).toBe(subscriptionKey({ ...A, symbols: ['MSFT', 'AAPL'], subTypes: ['TICK', 'QUOTE'] }));
    expect(subscriptionKey(A)).not.toBe(subscriptionKey({ ...A, category: 'US_ETF' }));
  });

  it('tracks a re-added key once, latest params winning', () => {
    const s = new SubscriptionState();
    s.subscribed(A, true);
    s.subscribed({ ...A, depth: '5' }, true);
    expect(s.list()).toEqual([{ ...A, depth: '5' }]);
  });

  it('plans only unconfirmed entries after a connection loss', () => {
    const s = new SubscriptionState();
    s.subscribed(A, true);
    s.subscribed(B, false);
    expect(s.plan().additions).toEqual([B]);
    s.connectionLost();
    expect(s.plan().additions).toEqual([A, B]);
  });

  it('keeps unsubscribe intent until acknowledged', () => {
    const s = new SubscriptionState();
    s.subscribed(A, true);
    s.removeRequested(A);
    expect(s.list()).toEqual([]);
    expect(s.plan()).toEqual({ removeAll: false, removals: [A], additions: [] });
    s.removed(A);
    expect(s.plan().removals).toEqual([]);
  });

  it('re-subscribing cancels a pending removal', () => {
    const s = new SubscriptionState();
    s.removeRequested(A);
    s.subscribed(A, true);
    expect(s.plan().removals).toEqual([]);
  });

  it('remove-all keeps later desired entries and unconfirms on ack', () => {
    const s = new SubscriptionState();
    s.subscribed(A, true);
    s.removeAllRequested();
    s.subscribed(B, true);
    expect(s.plan()).toEqual({ removeAll: true, removals: [], additions: [] });
    s.removedAll();
    expect(s.plan()).toEqual({ removeAll: false, removals: [], additions: [B] });
  });

  it('reports server state', () => {
    const s = new SubscriptionState();
    expect(s.hasServerState()).toBe(false);
    s.removeRequested(A);
    expect(s.hasServerState()).toBe(true);
    s.removed(A);
    expect(s.hasServerState()).toBe(false);
    s.removeAllRequested();
    expect(s.hasServerState()).toBe(true);
  });
});
