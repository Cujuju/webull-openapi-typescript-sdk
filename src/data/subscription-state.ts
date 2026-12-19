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
 * Modified in this fork: new file. Desired/confirmed MQTT subscription state.
 */

/**
 * Subscription state for {@link DataStreamingClient}.
 *
 * Separates what the caller wants (`desired`) from what the server has
 * confirmed on the current MQTT connection (`confirmed`), and keeps
 * unsubscribe requests the server has not acknowledged (`removals`,
 * `removeAllPending`). Recovery replays only the difference, so a partial
 * failure never drops intent and a retry never re-sends a confirmed entry.
 *
 * Entries are keyed by category + symbols + subTypes (order-insensitive),
 * matching how an unsubscribe identifies a subscription. Re-adding a key
 * replaces its params; a key is never tracked twice.
 *
 * @module data/subscription-state
 */

import type { SubscriptionParams } from '../types/streaming';

/** Order-insensitive identity of a subscription. */
export function subscriptionKey(params: SubscriptionParams): string {
  return JSON.stringify([params.category, [...params.symbols].sort(), [...params.subTypes].sort()]);
}

/** Work needed to bring the server in line with the desired state. */
export interface SubscriptionSyncPlan {
  removeAll: boolean;
  removals: SubscriptionParams[];
  additions: SubscriptionParams[];
}

export class SubscriptionState {
  private readonly desired = new Map<string, SubscriptionParams>();
  private readonly confirmed = new Set<string>();
  private readonly removals = new Map<string, SubscriptionParams>();
  private removeAllPending = false;

  /** A subscribe request succeeded; `live` when it ran on the current connection. */
  subscribed(params: SubscriptionParams, live: boolean): void {
    const key = subscriptionKey(params);
    this.desired.set(key, params);
    this.removals.delete(key);
    if (live) this.confirmed.add(key);
  }

  /** Records unsubscribe intent before the request, so a failure cannot resurrect it. */
  removeRequested(params: SubscriptionParams): void {
    const key = subscriptionKey(params);
    this.desired.delete(key);
    this.removals.set(key, params);
  }

  /** The server acknowledged an unsubscribe. */
  removed(params: SubscriptionParams): void {
    const key = subscriptionKey(params);
    this.removals.delete(key);
    this.confirmed.delete(key);
  }

  /** Records unsubscribe-all intent before the request. */
  removeAllRequested(): void {
    this.desired.clear();
    this.removals.clear();
    this.removeAllPending = true;
  }

  /** The server acknowledged unsubscribe-all. Later desired entries stay. */
  removedAll(): void {
    this.removeAllPending = false;
    this.confirmed.clear();
  }

  /** The MQTT connection was lost: nothing is confirmed on the next one. */
  connectionLost(): void {
    this.confirmed.clear();
  }

  /** Pending work, in the order it must be applied. */
  plan(): SubscriptionSyncPlan {
    return {
      removeAll: this.removeAllPending,
      removals: [...this.removals.values()],
      additions: [...this.desired].filter(([key]) => !this.confirmed.has(key)).map(([, p]) => p),
    };
  }

  /** Whether a desired entry still exists (it may be removed while a sync runs). */
  isDesired(params: SubscriptionParams): boolean {
    return this.desired.has(subscriptionKey(params));
  }

  /** Whether any server-side state may exist or is pending. */
  hasServerState(): boolean {
    return this.desired.size > 0 || this.confirmed.size > 0 || this.removals.size > 0 || this.removeAllPending;
  }

  /** Snapshot of the desired subscriptions. */
  list(): SubscriptionParams[] {
    return [...this.desired.values()];
  }
}
