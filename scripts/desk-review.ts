// Runs the listing desk on one application and writes the signed memo:
//   npx tsx scripts/desk-review.ts desk/applications/morpho.json
// The agent key comes from DESK_AGENT_KEY or ~/.listing-desk-key, never argv.
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { paidFetch } from '../src/desk/buy.js';
import { deskConfig } from '../src/desk/config.js';
import { review, type Application } from '../src/desk/review.js';

const file = process.argv[2];
if (!file) {
  console.log('usage: desk-review.ts <application.json>');
  process.exit(2);
}
const cfg = deskConfig();
const key = (
  process.env.DESK_AGENT_KEY ?? readFileSync(join(homedir(), '.listing-desk-key'), 'utf8')
).trim() as `0x${string}`;
const app = JSON.parse(readFileSync(file, 'utf8')) as Application;
console.log(`${cfg.networkLabel}: reviewing ${app.project} (${app.symbol}) via ${cfg.node}`);
const memo = await review(app, paidFetch(key, cfg), cfg, key);
const out = join('desk/runs', `${memo.id}.json`);
writeFileSync(out, `${JSON.stringify(memo, null, 2)}\n`);
for (const f of memo.findings) {
  const r = f.purchase.receipt;
  const cost = r ? Number(r.amount_uusdc) / 1e6 : 0;
  const where = r?.tx_hash?.slice(0, 12) ?? f.purchase.error ?? '';
  console.log(
    `  [${f.flag.padEnd(10)}] ${f.check.padEnd(28)} ${f.purchase.miner_name ?? '-'} · $${cost} · ${where}`,
  );
}
console.log(`${memo.decision}: ${memo.reasons.join(' | ')}`);
console.log(
  `cost: ${memo.paid_requests} paid requests, $${memo.total_cost_usd}; memo ${memo.memo_hash}`,
);
console.log(`wrote ${out}`);
