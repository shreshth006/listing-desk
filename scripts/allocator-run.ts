// Runs the allocation agent on one or more sites and writes each signed call:
//   npx tsx scripts/allocator-run.ts allocator/sites/sp15-25mw.json [more.json]
// The agent key comes from DESK_AGENT_KEY or ~/.listing-desk-key, never argv.
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { runAllocation, siteProblem, type Site } from '../src/allocator/agent.js';
import { paidFetch } from '../src/desk/buy.js';
import { deskConfig } from '../src/desk/config.js';

const files = process.argv.slice(2);
if (!files.length) {
  console.log('usage: allocator-run.ts <site.json> [more.json]');
  process.exit(2);
}
const cfg = deskConfig();
const key = (
  process.env.DESK_AGENT_KEY ?? readFileSync(join(homedir(), '.listing-desk-key'), 'utf8')
).trim() as `0x${string}`;
// mempool.space has been unreachable from some networks (connect timeouts on every
// address since 2026-11-16), so Blockstream's Esplora answers when it does not.
async function tipHeight(): Promise<number> {
  for (const url of [
    'https://mempool.space/api/blocks/tip/height',
    'https://blockstream.info/api/blocks/tip/height',
    'https://blockchain.info/q/getblockcount',
  ]) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      const n = Number(await res.text());
      if (res.ok && Number.isInteger(n) && n > 0) return n;
    } catch {
      // try the next explorer
    }
  }
  throw new Error('no Bitcoin explorer gave the tip height');
}
const tip = await tipHeight();
// A few blocks back, so every miner has seen the block being priced.
const block = tip - 6;
for (const file of files) {
  const site = JSON.parse(readFileSync(file, 'utf8')) as Site;
  const problem = siteProblem(site);
  if (problem) {
    console.log(`${file}: ${problem}`);
    process.exitCode = 1;
    continue;
  }
  console.log(`${cfg.networkLabel}: ${site.name} at block ${block}`);
  const run = await runAllocation(site, block, paidFetch(key, cfg), cfg, key);
  writeFileSync(join('allocator/runs', `${run.id}.json`), `${JSON.stringify(run, null, 2)}\n`);
  for (const f of run.findings) {
    const r = f.purchase.receipt;
    console.log(
      `  [${f.flag.padEnd(10)}] ${f.check.padEnd(12)} ${f.purchase.miner_name ?? '-'} (${f.purchase.miner_id ?? '-'}) · $${r ? Number(r.amount_uusdc) / 1e6 : 0} · ${r?.tx_hash?.slice(0, 12) ?? f.purchase.error ?? ''} · ${f.summary}`,
    );
  }
  console.log(`  ${run.call}: ${run.reasons.join(' | ')}`);
  console.log(
    `  cost: ${run.paid_requests} paid requests, $${run.total_cost_usd}; wrote ${run.id}`,
  );
}
