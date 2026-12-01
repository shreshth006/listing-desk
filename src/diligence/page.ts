/** Counterparty Check's public pages: the board, one signed pack, and the form for a new one. */
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { DeskConfig } from '../desk/config.js';
import { esc, shell, short, spendPanel, usd } from '../desk/page.js';
import { sourceOf, type Pack } from './agent.js';

const APP = { name: 'Counterparty Check', home: '/diligence' };

const LIMITS = `<p class="muted">This is automated screening, not legal advice, and it doesn't replace a person's review.
A clean result covers only the sources shown. Registry data comes from whichever miner answered, so it may not cover
every jurisdiction, and the regulatory count covers only what that source reads.</p>`;

async function packsDir(): Promise<string | null> {
  for (const candidate of [
    resolve(process.cwd(), 'diligence/runs'),
    new URL('../../diligence/runs', import.meta.url).pathname,
    new URL('../../../diligence/runs', import.meta.url).pathname,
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

export async function loadPacks(): Promise<Pack[]> {
  const dir = await packsDir();
  if (!dir) return [];
  const files = (await readdir(dir))
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse();
  return Promise.all(
    files.map(async (f) => JSON.parse(await readFile(resolve(dir, f), 'utf8')) as Pack),
  );
}

const label = (d: Pack['decision']) => d.replace('_', ' ');

function linked(source: string): string {
  return /^https?:\/\//.test(source)
    ? `<a href="${esc(source)}">${esc(source.length > 48 ? `${source.slice(0, 48)}…` : source)}</a>`
    : esc(source);
}

/** The chain of custody: for each fact, where it came from, when, and the receipt that paid for it. */
function custodyTable(p: Pack, cfg: DeskConfig): string {
  const rows = p.findings
    .map((f) => {
      const bought = f.purchase;
      const r = bought.receipt;
      const source = sourceOf(bought);
      const when = r?.timestamp
        ? new Date(r.timestamp * (r.timestamp < 1e12 ? 1000 : 1)).toISOString().slice(0, 19)
        : null;
      return `<tr><td><b>${esc(f.check)}</b><div class="${f.flag}">${esc(f.flag)}</div></td>
<td>${esc(f.summary)}</td>
<td>${source ? linked(source) : '<span class="muted">not stated</span>'}</td>
<td class="mono">${when ? `${esc(when.replace('T', ' '))} UTC` : '–'}</td>
<td>${r?.tx_hash ? `<a class="mono" href="${esc(cfg.explorer)}/tx/${esc(r.tx_hash)}">${short(r.tx_hash)}</a>` : r?.receipt_hash ? `<span class="mono" title="escrow receipt">${esc(r.rail)} ${short(r.receipt_hash)}</span>` : '<span class="muted">none</span>'}</td></tr>`;
    })
    .join('');
  return `<div class="wrap"><table class="table"><thead><tr><th>Fact</th><th>Result</th><th>Source</th><th>Retrieved</th><th>Receipt</th></tr></thead>
<tbody>${rows}</tbody></table></div>`;
}

export function packPage(p: Pack, cfg: DeskConfig, raw = false): string {
  const s = p.subject;
  const about = [
    s.jurisdiction,
    s.ticker,
    s.officers?.length ? `officers: ${s.officers.join(', ')}` : '',
  ]
    .filter(Boolean)
    .map((x) => esc(x as string))
    .join(' · ');
  const body = `
<h1>${esc(s.name)}${s.sample ? ' <span class="muted">(sample)</span>' : ''} <span class="badge ${p.decision}">${label(p.decision)}</span></h1>
${about ? `<div class="muted mono">${about}</div>` : ''}
<div class="card"><b>Why</b><ul>${p.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
${LIMITS}
<h2>Facts and chain of custody</h2>
${custodyTable(p, cfg)}
<h2>Invoice</h2>
<p class="muted">Every request behind this pack, including answers that weren't used.</p>
${spendPanel(p.findings, cfg)}
<div class="card grid">
<div class="stat"><span class="muted">Paid requests</span><b>${p.paid_requests}</b></div>
<div class="stat"><span class="muted">Total</span><b>${usd(p.total_cost_usd)}</b></div>
<div class="stat"><span class="muted">Network</span><b style="font-size:16px">${esc(p.network_label)}</b></div>
<div class="stat"><span class="muted">Prepared</span><b style="font-size:16px">${esc(p.created_at.replace('T', ' ').slice(0, 19))} UTC</b></div>
</div>
<h2>Signature</h2>
<div class="card mono" style="word-break:break-all">pack hash ${esc(p.memo_hash)}<br>signed by agent <a href="${esc(cfg.explorer)}/address/${esc(p.agent)}">${esc(p.agent)}</a><br>signature ${esc(p.signature)}</div>
<p class="muted">The hash is keccak256 of the pack's canonical JSON (sorted keys, without memo_hash and signature); the signature is EIP-191 over the hash bytes.</p>
${
  raw
    ? `<details><summary>Raw signed pack (this run is not stored; save it to keep it)</summary><pre class="mono" style="white-space:pre-wrap;word-break:break-all">${esc(JSON.stringify(p, null, 2))}</pre></details>`
    : `<p class="muted"><a href="/diligence/${esc(p.id)}.json">Raw signed pack</a>.</p>`
}`;
  return shell(`${s.name} diligence pack`, cfg, body, APP);
}

export function boardPage(packs: Pack[], cfg: DeskConfig): string {
  const requests = packs.reduce((n, p) => n + p.paid_requests, 0);
  const spend = packs.reduce((n, p) => n + p.total_cost_usd, 0);
  const rows = packs
    .map(
      (p) =>
        `<tr><td><a href="/diligence/${esc(p.id)}"><b>${esc(p.subject.name)}</b></a>${p.subject.sample ? ' <span class="muted">(sample)</span>' : ''}</td>
<td><span class="badge ${p.decision}">${label(p.decision)}</span></td><td class="mono">${p.paid_requests}</td><td class="mono">${usd(p.total_cost_usd)}</td>
<td class="muted">${esc(p.created_at.replace('T', ' ').slice(0, 16))}</td></tr>`,
    )
    .join('');
  const body = `
<h1>Counterparty Check</h1>
<p>Client onboarding and pre-trade diligence, priced per fact. For a company you're about to work with, the agent buys the registry
record, sanctions screens, regulatory filings and adverse media through Telegraph, then signs a pack in which every fact shows its
source, retrieval time, price and settlement receipt.</p>
<p><a href="/diligence/new">Check a company</a></p>
<div class="card grid">
<div class="stat"><span class="muted">Packs</span><b>${packs.length}</b></div>
<div class="stat"><span class="muted">Paid requests</span><b>${requests}</b></div>
<div class="stat"><span class="muted">Total spend</span><b>${usd(spend)}</b></div>
<div class="stat"><span class="muted">Agent wallet</span><b style="font-size:14px" class="mono">${packs[0] ? `<a href="${esc(cfg.explorer)}/address/${esc(packs[0].agent)}">${short(packs[0].agent)}</a>` : '–'}</b></div>
</div>
<div class="wrap"><table class="table"><thead><tr><th>Company</th><th>Result</th><th>Requests</th><th>Cost</th><th>Prepared (UTC)</th></tr></thead>
<tbody>${rows || '<tr><td colspan="5" class="muted">No packs yet.</td></tr>'}</tbody></table></div>
${LIMITS}
<p class="muted">Companies marked sample are illustrations using public companies, not real engagements.</p>`;
  return shell('Counterparty Check', cfg, body, APP);
}

export function newPackPage(cfg: DeskConfig, live: boolean): string {
  const field = (name: string, label: string, value: string, hint = '') =>
    `<p><label>${esc(label)}<br><input name="${name}" value="${esc(value)}" style="width:100%;max-width:520px;padding:6px"></label>${hint ? `<br><span class="muted">${esc(hint)}</span>` : ''}</p>`;
  const body = `
<h1>Check a company</h1>
${live ? "<p>This pays for real requests with the agent's test USDC and takes up to a minute. If time runs out, a check is reported as unverified rather than guessed.</p>" : '<div class="card"><b>Live runs are switched off on this server</b> because no agent key is configured.</div>'}
<form id="run" class="card">
${field('name', 'Company legal name', 'Coinbase Global, Inc.')}
${field('jurisdiction', 'Jurisdiction (optional)', 'US', 'A country code such as US or GB.')}
${field('officers', 'Officers to screen (optional, comma separated, at most 2)', '')}
${field('claim', 'A claim to fact-check (optional)', 'Coinbase Global is listed on Nasdaq.')}
${field('ticker', 'Ticker (optional)', 'COIN')}
<button ${live ? '' : 'disabled'} style="padding:8px 14px">Buy the checks and write the pack</button> <span id="state" class="muted" role="status"></span>
</form>
${LIMITS}
<script>
document.getElementById('run').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target), state = document.getElementById('state');
  const body = { name: f.get('name') };
  for (const k of ['jurisdiction', 'claim', 'ticker']) if (f.get(k)) body[k] = f.get(k);
  const officers = String(f.get('officers') || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (officers.length) body.officers = officers;
  state.textContent = 'Buying checks, this can take a minute…';
  const res = await fetch('/diligence/run', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'text/html' }, body: JSON.stringify(body) });
  const text = await res.text();
  if (res.ok && !text.trim().startsWith('{')) { document.open(); document.write(text); document.close(); }
  else { try { state.textContent = JSON.parse(text).error; } catch { state.textContent = 'The run failed (HTTP ' + res.status + ').'; } }
});
</script>`;
  return shell('Check a company', cfg, body, APP);
}
