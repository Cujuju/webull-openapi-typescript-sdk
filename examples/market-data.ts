/**
 * Market Data Demo
 *
 * This example demonstrates various market data queries:
 *   - Instruments, Snapshots, Quotes, Bars, Ticks
 *   - Crypto market data
 *   - Option market data
 *   - Company profile and analyst data
 *
 * Run with: npx tsx examples/market-data.ts
 */

import { WebullClient } from '../src/index';

// ─── Configuration ────────────────────────────────────────────────────────────
const your_app_key = '<your_app_key>';
const your_app_secret = '<your_app_secret>';
const region_id = '<region_id>';
const optional_api_endpoint = '<optional_api_endpoint>';

const endpoints: Record<string, string> = {};
if (!optional_api_endpoint.startsWith('<')) endpoints['api'] = optional_api_endpoint;

const client = new WebullClient({
  appKey: your_app_key,
  appSecret: your_app_secret,
  region: region_id as any,
  ...(Object.keys(endpoints).length > 0 ? { endpoints } : {}),
});

async function main() {
  // ─── Instruments ─────────────────────────────────────────────────────
  console.log('=== Instruments (AAPL, MSFT) ===');
  try {
    const instruments = await client.data.getInstruments({ symbols: 'AAPL,MSFT', category: 'US_STOCK' });
    console.log(JSON.stringify(instruments, null, 2));
  } catch (e: any) { console.error('Failed:', e.message); }

  // ─── Snapshot ────────────────────────────────────────────────────────
  console.log('\n=== Snapshot (AAPL) ===');
  try {
    const snapshot = await client.data.getSnapshots({ symbols: 'AAPL', category: 'US_STOCK' });
    console.log(JSON.stringify(snapshot, null, 2));
  } catch (e: any) { console.error('Failed:', e.message); }

  // ─── Quote ───────────────────────────────────────────────────────────
  console.log('\n=== Quote (AAPL) ===');
  try {
    const quote = await client.data.getQuote({ symbol: 'AAPL', category: 'US_STOCK' });
    console.log(JSON.stringify(quote, null, 2));
  } catch (e: any) { console.error('Failed:', e.message); }

  // ─── Daily Bars ──────────────────────────────────────────────────────
  console.log('\n=== Daily Bars (AAPL, 10 bars) ===');
  try {
    const bars = await client.data.getBars({ symbol: 'AAPL', category: 'US_STOCK', timespan: 'D', count: 10 });
    console.log(JSON.stringify(bars, null, 2));
  } catch (e: any) { console.error('Failed:', e.message); }

  // ─── Batch Bars ──────────────────────────────────────────────────────
  console.log('\n=== Batch Bars (AAPL, TSLA) ===');
  try {
    const batchBars = await client.data.getBatchBars({ symbols: 'AAPL,TSLA', category: 'US_STOCK', timespan: 'D', count: 5 });
    console.log(JSON.stringify(batchBars, null, 2));
  } catch (e: any) { console.error('Failed:', e.message); }

  // ─── Batch Bars with price adjustment ────────────────────────────────
  console.log('\n=== Batch Bars with adjustType (AAPL, TSLA) ===');
  try {
    // adjustType: 'NO_ADJ' (none), 'PRE_ADJ' (forward) or 'AFTER_ADJ' (backward)
    const adjustedBars = await client.data.getBatchBars({ symbols: 'AAPL,TSLA', category: 'US_STOCK', timespan: 'D', count: 5, adjustType: 'AFTER_ADJ' });
    console.log(JSON.stringify(adjustedBars, null, 2));
  } catch (e: any) { console.error('Failed:', e.message); }

  // ─── Ticks ───────────────────────────────────────────────────────────
  console.log('\n=== Ticks (AAPL) ===');
  try {
    const ticks = await client.data.getTicks({ symbol: 'AAPL', category: 'US_STOCK', count: 10 });
    console.log(JSON.stringify(ticks, null, 2));
  } catch (e: any) { console.error('Failed:', e.message); }

  // ─── Crypto ──────────────────────────────────────────────────────────
  console.log('\n=== Crypto Instruments ===');
  try {
    const crypto = await client.data.getCryptoInstruments({ category: 'CRYPTO' });
    console.log(JSON.stringify(crypto, null, 2));
  } catch (e: any) { console.error('Failed:', e.message); }

  console.log('\n=== Crypto Snapshot (BTCUSD) ===');
  try {
    const cryptoSnap = await client.data.getCryptoSnapshots({ symbols: 'BTCUSD', category: 'US_CRYPTO' });
    console.log(JSON.stringify(cryptoSnap, null, 2));
  } catch (e: any) { console.error('Failed:', e.message); }

  // ─── Option Market Data ──────────────────────────────────────────────
  console.log('\n=== Option Snapshot ===');
  try {
    const optSnap = await client.data.getOptionSnapshots({ symbols: 'AAPL260522C00300000', category: 'US_OPTION' });
    console.log(JSON.stringify(optSnap, null, 2));
  } catch (e: any) { console.error('Failed:', e.message); }

  // ─── Company Profile ─────────────────────────────────────────────────
  console.log('\n=== Company Profile (AAPL) ===');
  try {
    const profile = await client.data.getCompanyProfile('AAPL', 'US_STOCK');
    console.log(JSON.stringify(profile, null, 2));
  } catch (e: any) { console.error('Failed:', e.message); }

  // ─── Analyst Data ────────────────────────────────────────────────────
  console.log('\n=== Analyst Rating (AAPL) ===');
  try {
    const rating = await client.data.getAnalystRating('AAPL', 'US_STOCK');
    console.log(JSON.stringify(rating, null, 2));
  } catch (e: any) { console.error('Failed:', e.message); }

  console.log('\n=== Analyst Target Price (AAPL) ===');
  try {
    const target = await client.data.getAnalystTargetPrice('AAPL', 'US_STOCK');
    console.log(JSON.stringify(target, null, 2));
  } catch (e: any) { console.error('Failed:', e.message); }

  console.log('\nDone!');
}

main().catch((error) => {
  console.error('Error:', error.message || error);
  process.exit(1);
});
