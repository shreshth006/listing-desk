/** The allocation agent's public board: each signed call with its spend panel. */
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { DeskConfig } from '../desk/config.js';
import { esc, shell, short, spendPanel, usd } from '../desk/page.js';
import type { AllocationRun } from './agent.js';

const APP = { name: 'Allocation Agent', home: '/allocator', mission: 'Mining and Power' };

async function runsDir(): Promise<string | null> {
  for (const candidate of [
    resolve(process.cwd(), 'allocator/runs'),
    new URL('../../allocator/runs', import.meta.url).pathname,
    new URL('../../../allocator/runs', import.meta.url).pathname,
  ]) {
    try {
      await readdir(candidate);
      return candidate;
    } catch {
      continue;
    }
  }
  return null;
}

export async function loadRuns(): Promise<AllocationRun[]> {
  const dir = await runsDir();
  if (!dir) return [];
  const files = (await readdir(dir))
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse();
  return Promise.all(
    files.map(async (f) => JSON.parse(await readFile(resolve(dir, f), 'utf8')) as AllocationRun),
  );
}

const sign = (n: number) => `${n < 0 ? '-' : ''}$${Math.abs(n).toFixed(2)}`;

export function runPage(r: AllocationRun, cfg: DeskConfig, raw = false): string {
  const e = r.economics;
  const sample = r.site.sample ? ' <span class="muted">(sample site)</span>' : '';
  const body = `
<h1>${esc(r.site.name)}${sample} <span class="badge ${r.call}">${r.call}</span></h1>
<div class="muted mono">${esc(r.site.node)} · ${r.site.megawatts} MW · ${r.site.efficiency_j_per_th} J/TH · block ${r.inputs.block_height} · hour ${esc(r.inputs.interval_start)}</div>
<div class="card"><b>Why</b><ul>${r.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
${
  e
    ? `<div class="card grid">
<div class="stat"><span class="muted">Hashing revenue /MWh</span><b>${sign(e.revenue_usd_per_mwh)}</b></div>
<div class="stat"><span class="muted">Power /MWh</span><b>${sign(r.inputs.lmp_usd_per_mwh ?? 0)}</b></div>
<div class="stat"><span class="muted">Hashing margin /MWh</span><b>${sign(e.margin_hash_usd_per_mwh)}</b></div>
<div class="stat"><span class="muted">Lease margin /MWh</span><b>${e.margin_lease_usd_per_mwh === null ? '–' : sign(e.margin_lease_usd_per_mwh)}</b></div>
<div class="stat"><span class="muted">Breakeven power</span><b>${sign(e.breakeven_power_usd_per_mwh)}</b></div>
<div class="stat"><span class="muted">Best use, per hour</span><b>${sign(e.best_usd_per_hour)}</b></div>
</div>`
    : ''
}
${r.site.lease_usd_per_mwh === undefined ? '' : `<p class="muted">The lease value of ${sign(r.site.lease_usd_per_mwh)}/MWh is the operator's own contract figure, not something bought through the network.</p>`}
<h2>Spend panel</h2>
${spendPanel(r.findings, cfg)}
<div class="card grid">
<div class="stat"><span class="muted">Paid requests</span><b>${r.paid_requests}</b></div>
<div class="stat"><span class="muted">Cost line</span><b>${usd(r.total_cost_usd)}</b></div>
<div class="stat"><span class="muted">Network</span><b style="font-size:16px">${esc(r.network_label)}</b></div>
<div class="stat"><span class="muted">Decided</span><b style="font-size:16px">${esc(r.created_at.replace('T', ' ').slice(0, 19))} UTC</b></div>
</div>
<h2>Signature</h2>
<div class="card mono" style="word-break:break-all">call hash ${esc(r.memo_hash)}<br>signed by agent <a href="${esc(cfg.explorer)}/address/${esc(r.agent)}">${esc(r.agent)}</a><br>signature ${esc(r.signature)}</div>
${
  raw
    ? `<details><summary>Raw signed call (this run is not stored; save it to keep it)</summary><pre class="mono" style="white-space:pre-wrap;word-break:break-all">${esc(JSON.stringify(r, null, 2))}</pre></details>`
    : `<p class="muted"><a href="/allocator/${esc(r.id)}.json">Raw signed call</a>.</p>`
}`;
  return shell(`${r.site.name} allocation call`, cfg, body, APP);
}

export function boardPage(runs: AllocationRun[], cfg: DeskConfig): string {
  const requests = runs.reduce((s, r) => s + r.paid_requests, 0);
  const spend = runs.reduce((s, r) => s + r.total_cost_usd, 0);
  const dates = new Set(runs.map((r) => r.created_at.slice(0, 10)));
  const rows = runs
    .map(
      (
        r,
      ) => `<tr><td><a href="/allocator/${esc(r.id)}"><b>${esc(r.site.name)}</b></a>${r.site.sample ? ' <span class="muted">(sample)</span>' : ''}
<div class="muted mono">${esc(r.site.node)}</div></td><td><span class="badge ${r.call}">${r.call}</span></td>
<td class="mono">${r.economics ? sign(r.economics.margin_hash_usd_per_mwh) : '–'}</td><td class="mono">${r.inputs.lmp_usd_per_mwh === null ? '–' : sign(r.inputs.lmp_usd_per_mwh)}</td>
<td class="mono">${r.paid_requests}</td><td class="mono">${usd(r.total_cost_usd)}</td><td class="muted">${esc(r.created_at.replace('T', ' ').slice(0, 16))}</td></tr>`,
    )
    .join('');
  const body = `
<h1>Allocation Agent</h1>
<p>Every megawatt at a Bitcoin mining site is a live choice: hash, lease to AI compute, or switch off. This agent buys the inputs through Telegraph, hashprice at a pinned
block, the BTC price and the day-ahead power price at the site's node, and signs a call with a receipt behind every number. If an input can't be verified it holds, and says why.</p>
<p><a href="/allocator/new">Run a call for your own site</a></p>
<div class="card grid">
<div class="stat"><span class="muted">Calls</span><b>${runs.length}</b></div>
<div class="stat"><span class="muted">Paid requests</span><b>${requests}</b></div>
<div class="stat"><span class="muted">Total spend</span><b>${usd(spend)}</b></div>
<div class="stat"><span class="muted">UTC dates</span><b>${dates.size}</b></div>
<div class="stat"><span class="muted">Agent wallet</span><b style="font-size:14px" class="mono">${runs[0] ? `<a href="${esc(cfg.explorer)}/address/${esc(runs[0].agent)}">${short(runs[0].agent)}</a>` : '–'}</b></div>
</div>
<div class="wrap"><table class="table"><thead><tr><th>Site</th><th>Call</th><th>Hash margin /MWh</th><th>Power /MWh</th><th>Requests</th><th>Cost</th><th>Decided (UTC)</th></tr></thead>
<tbody>${rows || '<tr><td colspan="7" class="muted">No calls yet.</td></tr>'}</tbody></table></div>
<p class="muted">Sites marked sample are illustrations, not real operators. Nothing here switches real hardware.</p>`;
  return shell('Allocation Agent', cfg, body, APP);
}

export function newRunPage(cfg: DeskConfig, live: boolean): string {
  const field = (name: string, label: string, value: string, hint = '') =>
    `<p><label>${esc(label)}<br><input name="${name}" value="${esc(value)}" style="width:100%;max-width:420px;padding:6px"></label>${hint ? `<br><span class="muted">${esc(hint)}</span>` : ''}</p>`;
  const body = `
<h1>Run a call for your site</h1>
${live ? "<p>This pays for real requests with the agent's test USDC and takes up to a minute.</p>" : '<div class="card"><b>Live runs are switched off on this server</b> because no agent key is configured. The steps in the README run the same agent from your own machine.</div>'}
<form id="run" class="card">
${field('name', 'Site name', 'My site')}
${field('node', 'CAISO pricing node', 'TH_SP15_GEN-APND', 'Also: TH_NP15_GEN-APND, TH_ZP26_GEN-APND, DLAP_PGAE-APND')}
${field('megawatts', 'Megawatts', '25')}
${field('efficiency_j_per_th', 'Fleet efficiency, J/TH', '17')}
${field('opex_usd_per_mwh', 'Other costs, $/MWh', '8')}
${field('lease_usd_per_mwh', 'Your AI lease value, $/MWh (optional)', '')}
<button ${live ? '' : 'disabled'} style="padding:8px 14px">Buy the inputs and decide</button> <span id="state" class="muted" role="status"></span>
</form>
<script>
document.getElementById('run').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target), state = document.getElementById('state');
  const body = { name: f.get('name'), node: f.get('node'), megawatts: Number(f.get('megawatts')),
    efficiency_j_per_th: Number(f.get('efficiency_j_per_th')), opex_usd_per_mwh: Number(f.get('opex_usd_per_mwh')) };
  if (f.get('lease_usd_per_mwh')) body.lease_usd_per_mwh = Number(f.get('lease_usd_per_mwh'));
  state.textContent = 'Buying inputs, this can take a minute…';
  const res = await fetch('/allocator/run', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'text/html' }, body: JSON.stringify(body) });
  const text = await res.text();
  if (res.ok && !text.trim().startsWith('{')) { document.open(); document.write(text); document.close(); }
  else { try { state.textContent = JSON.parse(text).error; } catch { state.textContent = 'The run failed (HTTP ' + res.status + ').'; } }
});
</script>`;
  return shell('Run a call', cfg, body, APP);
}
