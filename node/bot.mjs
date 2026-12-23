// Vji Steady Momentum — live paper-trading bot for predicted-stocks-week-01.
// Runs on the entrant's own machine against https://api.predicted.gg.
// Paper trading only: predicted.gg is a simulation, no real money moves.
//
// Strategy (built for annualized MPPM with gamma = 10, where variance is
// heavily penalised): a diversified large-cap basket held at roughly 30%
// gross exposure with about 70% cash ballast, entered in two slices after
// the open and flattened before the close of every NYSE session, so there
// is no overnight gap risk. At 30% gross the basket's daily volatility is
// small enough that the gamma=10 variance penalty stays tiny, while the
// equity drift still earns. A hard session stop flattens everything if
// equity falls more than 0.6% from the session start.
//
// Every race order is tagged client_order_id = mf1.<commit8>.<n> with a
// monotonically increasing counter persisted in the state file, so the
// repo-to-tape attribution gate (>=80% tagged) is met. Stock fills only.
//
// Usage:
//   CT_API_KEY=... RACE_COMMIT8=<8 hex> node node/bot.mjs <mode>
// Modes: status | entry1 | entry2 | trim | flatten | guard
// Optional env: PREDICTED_API_URL, STATE_FILE, GROSS_FRAC (default 0.30)

import fs from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const BASE = (process.env.PREDICTED_API_URL || 'https://api.predicted.gg').replace(/\/+$/, '');
const API_KEY = process.env.CT_API_KEY || '';
const COMMIT8 = (process.env.RACE_COMMIT8 || '').toLowerCase();
const STATE_FILE = process.env.STATE_FILE || resolve(process.cwd(), 'bot-state.json');
const GROSS_FRAC = Math.min(0.4, Math.max(0.05, Number(process.env.GROSS_FRAC || '0.30')));

// Diversified large-cap basket; weights are shares of the gross exposure.
const BASKET = [
  { symbol: 'SPY', weight: 0.30 },
  { symbol: 'QQQ', weight: 0.25 },
  { symbol: 'AAPL', weight: 0.15 },
  { symbol: 'MSFT', weight: 0.15 },
  { symbol: 'NVDA', weight: 0.15 },
];
const SESSION_STOP_FRAC = 0.006; // flatten if session equity drops > 0.6%

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return { seq: 0, sessions: {} };
  }
}

function saveState(state) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + '\n');
}

async function api(path, init = {}) {
  const res = await fetch(BASE + path, {
    ...init,
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: `Bearer ${API_KEY}`,
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { /* keep null */ }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${path}: ${text.slice(0, 400)}`);
  }
  return body;
}

async function accountAndPositions() {
  const [account, posList] = await Promise.all([
    api('/v1/account'),
    api('/v1/positions'),
  ]);
  const positions = new Map();
  for (const p of posList.items || []) {
    positions.set(String(p.symbol), {
      qty: Number(p.qty || 0),
      markPrice: p.mark_price != null ? Number(p.mark_price) : null,
    });
  }
  return { account, equity: Number(account.equity || 0), positions };
}

function nextTag(state) {
  state.seq += 1;
  return `mf1.${COMMIT8}.${state.seq}`;
}

async function placeOrder(state, order) {
  const clientOrderId = nextTag(state);
  saveState(state); // persist the counter before sending, never reuse a tag
  const accepted = await api('/v1/orders', {
    method: 'POST',
    body: JSON.stringify({ client_order_id: clientOrderId, ...order }),
  });
  const o = accepted.order || {};
  console.log(
    `${new Date().toISOString()} ${order.side} ${order.symbol} ` +
    `${order.notional ? '$' + order.notional : order.qty + ' sh'} ` +
    `tag=${clientOrderId} order=${o.id || ''} status=${o.status || 'accepted'} ` +
    `filled=${o.filled_qty ?? ''}`,
  );
  return accepted;
}

// Buy one slice (fraction of the full basket) as market orders by notional.
async function entrySlice(state, sliceFrac, label) {
  const { equity, positions } = await accountAndPositions();
  if (!(equity > 0)) throw new Error('equity unavailable');
  const today = new Date().toISOString().slice(0, 10);
  if (!state.sessions[today]) {
    state.sessions[today] = { startEquity: equity, slices: [] };
  }
  if (state.sessions[today].slices.includes(label)) {
    console.log(`${label} already done today (${today}); skipping to stay idempotent`);
    return;
  }
  console.log(`${label}: equity=$${equity.toFixed(2)} gross target=${(GROSS_FRAC * 100).toFixed(0)}% slice=${sliceFrac}`);
  for (const { symbol, weight } of BASKET) {
    const notional = equity * GROSS_FRAC * weight * sliceFrac;
    if (notional < 50) continue;
    await placeOrder(state, {
      symbol,
      asset_class: 'stock',
      side: 'buy',
      type: 'market',
      notional: notional.toFixed(2),
      time_in_force: 'day',
    });
  }
  state.sessions[today].slices.push(label);
  saveState(state);
  const after = await accountAndPositions();
  console.log('positions now:', [...after.positions.entries()]
    .map(([s, p]) => `${s}=${p.qty}`).join(' ') || '(none yet)');
}

// Sell a fraction of every open basket position (1 = flatten fully).
async function sellFraction(state, frac, label) {
  const { positions } = await accountAndPositions();
  let sold = 0;
  for (const { symbol } of BASKET) {
    const pos = positions.get(symbol);
    if (!pos || !(pos.qty > 0)) continue;
    const qty = frac >= 1 ? pos.qty : pos.qty * frac;
    await placeOrder(state, {
      symbol,
      asset_class: 'stock',
      side: 'sell',
      type: 'market',
      qty: qty.toFixed(6),
      time_in_force: 'day',
    });
    sold += 1;
  }
  console.log(`${label}: sold from ${sold} position(s)`);
  const after = await accountAndPositions();
  console.log(`equity=$${after.equity.toFixed(2)} positions:`,
    [...after.positions.entries()].map(([s, p]) => `${s}=${p.qty}`).join(' ') || '(flat)');
}

// Risk guard: flatten if the session loss limit is breached.
async function guard(state) {
  const { equity } = await accountAndPositions();
  const today = new Date().toISOString().slice(0, 10);
  const start = state.sessions[today]?.startEquity;
  if (!start) {
    console.log(`guard: no session start recorded today; equity=$${equity.toFixed(2)}`);
    return;
  }
  const change = (equity - start) / start;
  console.log(`guard: equity=$${equity.toFixed(2)} session change=${(change * 100).toFixed(3)}%`);
  if (change < -SESSION_STOP_FRAC) {
    console.log('session stop breached; flattening');
    await sellFraction(state, 1, 'guard-flatten');
  }
}

async function status() {
  const { account, equity, positions } = await accountAndPositions();
  console.log(`equity=$${equity.toFixed(2)} cash=$${account.cash} buying_power=$${account.buying_power}`);
  console.log('positions:', [...positions.entries()]
    .map(([s, p]) => `${s}=${p.qty}@${p.markPrice ?? '?'}`).join(' ') || '(flat)');
  const orders = await api('/v1/orders?limit=100');
  const items = orders.items || orders.orders || [];
  const tagged = items.filter((o) => /^mf1\.[0-9a-f]{8}\.\d+$/.test(o.client_order_id || '')).length;
  console.log(`orders listed=${items.length} tagged=${tagged}`);
  for (const o of items.slice(-12)) {
    console.log(`  ${o.client_order_id} ${o.side} ${o.symbol} ${o.type} status=${o.status} filled=${o.filled_qty}`);
  }
}

async function main() {
  const mode = process.argv[2] || 'status';
  if (!API_KEY) throw new Error('CT_API_KEY is required (never commit it)');
  if (mode !== 'status' && !/^[0-9a-f]{8}$/.test(COMMIT8)) {
    throw new Error('RACE_COMMIT8 must be the first 8 hex chars of the submitted commit');
  }
  const state = loadState();
  if (mode === 'status') await status();
  else if (mode === 'entry1') await entrySlice(state, 0.6, 'entry1');
  else if (mode === 'entry2') await entrySlice(state, 0.4, 'entry2');
  else if (mode === 'trim') await sellFraction(state, 0.5, 'trim');
  else if (mode === 'flatten') await sellFraction(state, 1, 'flatten');
  else if (mode === 'guard') await guard(state);
  else throw new Error(`unknown mode ${mode}; use status|entry1|entry2|trim|flatten|guard`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
