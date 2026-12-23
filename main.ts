// Sandbox entrypoint for predicted-stocks-week-01 (Node 22, stdlib only).
// Validates PREDICTED.json from the repository root (/bot), then copies it
// byte-for-byte to /output/PREDICTED.json so two sandbox runs produce
// identical output. The live paper-trading bot is node/bot.mjs and runs on
// the entrant's own machine; this sandbox runs offline with no secrets.
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const BOT_DIR = process.env.MAKEFUN_BOT_DIR ?? '/bot';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const SOURCE = join(BOT_DIR, 'PREDICTED.json');
const TARGET = join(OUTPUT_DIR, 'PREDICTED.json');

function fail(message: string): never {
  console.error(`PREDICTED.json invalid: ${message}`);
  process.exit(1);
}

let raw: string;
try {
  raw = readFileSync(SOURCE, 'utf8');
} catch (err) {
  fail(`could not be read from ${BOT_DIR}: ${(err as Error).message}`);
}

let parsed: unknown;
try {
  parsed = JSON.parse(raw);
} catch (err) {
  fail(`not valid JSON: ${(err as Error).message}`);
}

// The bind_file hard gate caps PREDICTED.json at 16,384 bytes; fail here
// with a clear message instead of letting the grader reject it silently.
if (Buffer.byteLength(raw, 'utf8') > 16384) {
  fail(`exceeds the 16384-byte bind_file limit (${Buffer.byteLength(raw, 'utf8')} bytes)`);
}

const bind = parsed as {
  handle?: unknown;
  order?: { client_order_id?: unknown } | null;
  receipt?: unknown;
};
if (typeof bind.handle !== 'string' || bind.handle.length === 0) {
  fail('missing non-empty "handle"');
}
if (typeof bind.order !== 'object' || bind.order === null) {
  fail('missing "order" object');
}
// The bind order must carry the deterministic mf1:<40-char base32> nonce.
const nonce = bind.order.client_order_id;
if (typeof nonce !== 'string' || !/^mf1:[a-z2-7]{40}$/.test(nonce)) {
  fail('order.client_order_id is not an mf1:<40-char base32> bind nonce');
}
if (typeof bind.receipt !== 'object' || bind.receipt === null) {
  fail('missing "receipt" object');
}

mkdirSync(OUTPUT_DIR, { recursive: true });
copyFileSync(SOURCE, TARGET);
console.log(`PREDICTED.json copied for @${bind.handle} (${raw.length} bytes)`);
