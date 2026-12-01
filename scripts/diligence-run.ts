// Runs Counterparty Check on one or more companies and writes each signed pack:
//   npx tsx scripts/diligence-run.ts diligence/subjects/coinbase.json [more.json]
// The agent key comes from DESK_AGENT_KEY or ~/.listing-desk-key, never argv.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { paidFetch } from '../src/desk/buy.js';
import { deskConfig } from '../src/desk/config.js';
import { runDiligence, subjectProblem, type Subject } from '../src/diligence/agent.js';

const files = process.argv.slice(2);
if (!files.length) {
  console.log('usage: diligence-run.ts <subject.json> [more.json]');
  process.exit(2);
}
const cfg = deskConfig();
const key = (
  process.env.DESK_AGENT_KEY ?? readFileSync(join(homedir(), '.listing-desk-key'), 'utf8')
).trim() as `0x${string}`;
mkdirSync('diligence/runs', { recursive: true });
for (const file of files) {
  const subject = JSON.parse(readFileSync(file, 'utf8')) as Subject;
  const problem = subjectProblem(subject);
  if (problem) {
    console.log(`${file}: ${problem}`);
    process.exitCode = 1;
    continue;
  }
  console.log(`${cfg.networkLabel}: ${subject.name}`);
  const pack = await runDiligence(subject, paidFetch(key, cfg), cfg, key);
  writeFileSync(join('diligence/runs', `${pack.id}.json`), `${JSON.stringify(pack, null, 2)}\n`);
  for (const f of pack.findings) {
    const r = f.purchase.receipt;
    console.log(
      `  [${f.flag.padEnd(10)}] ${f.check} · ${f.purchase.miner_name ?? '-'} (${f.purchase.miner_id ?? '-'}) · ${r?.tx_hash?.slice(0, 12) ?? (r?.receipt_hash ? `${r.rail} ${r.receipt_hash.slice(0, 12)}` : 'no receipt')}\n               ${f.summary.slice(0, 150)}`,
    );
  }
  console.log(`  ${pack.decision}: ${pack.reasons.join(' | ').slice(0, 300)}`);
  console.log(
    `  cost: ${pack.paid_requests} paid requests, $${pack.total_cost_usd}; wrote ${pack.id}`,
  );
}
