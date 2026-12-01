/**
 * The listing desk's public board: every signed memo with its spend panel.
 * Each paid request shows its intent, the miner that answered, the amount, the
 * settlement transaction, the Telegraph receipt and the signal hash, all
 * clickable, under the network label and the testnet boundary line.
 */
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Memo, Finding } from './review.js';
import type { Purchase } from './buy.js';
import type { DeskConfig } from './config.js';

async function runsDir(): Promise<string | null> {
  for (const candidate of [
    resolve(process.cwd(), 'desk/runs'),
    new URL('../../desk/runs', import.meta.url).pathname,
    new URL('../../../desk/runs', import.meta.url).pathname,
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

export async function loadMemos(): Promise<Memo[]> {
  const dir = await runsDir();
  if (!dir) return [];
  const files = (await readdir(dir))
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse();
  return Promise.all(
    files.map(async (f) => JSON.parse(await readFile(resolve(dir, f), 'utf8')) as Memo),
  );
}

export const esc = (s: string | number | null | undefined) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  );
export const short = (h: string | null | undefined) =>
  h ? `${h.slice(0, 10)}…${h.slice(-6)}` : '–';
export const usd = (n: number) => `$${n.toFixed(2)}`;

const STYLE = `
:root{--bg:#f7f7f5;--fg:#1d1d1b;--muted:#6b6b66;--card:#fff;--line:#e3e3de;--accent:#2f5bd3;
--ok:#1f7a4d;--flag:#a86400;--block:#b42318;--unv:#6b6b66;--banner:#fff4d6;--bannerfg:#6a4b00}
@media (prefers-color-scheme: dark){:root{--bg:#141413;--fg:#ececea;--muted:#a3a39d;--card:#1d1d1b;
--line:#33332f;--accent:#7aa2ff;--ok:#4cc38a;--flag:#f0a63a;--block:#ff6b5e;--unv:#a3a39d;--banner:#3a2f12;--bannerfg:#f5d98a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);
font:15px/1.5 ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:1080px;margin:0 auto;padding:24px 16px 64px}
a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}
h1{font-size:24px;margin:8px 0 4px}h2{font-size:18px;margin:28px 0 8px}
.muted{color:var(--muted)}.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px}
.banner{background:var(--banner);color:var(--bannerfg);border-radius:8px;padding:10px 14px;margin:12px 0 20px;font-size:14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:16px;margin:12px 0}
.badge{display:inline-block;font-weight:600;font-size:12px;letter-spacing:.04em;padding:3px 9px;border-radius:999px;border:1px solid currentColor}
.APPROVE,.HASH,.NO_HITS,.ok{color:var(--ok)}.REVIEW,.LEASE,.flag{color:var(--flag)}.REJECT,.CURTAIL,.STOP,.block{color:var(--block)}.HOLD,.unverified{color:var(--unv)}
.table{width:100%;border-collapse:collapse;font-size:14px}.wrap{overflow-x:auto}
.table th,.table td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line);vertical-align:top}
.table th{font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);font-weight:600}
tr.attempt td{color:var(--muted);font-size:13px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px}
.stat b{display:block;font-size:22px}.foot{margin-top:32px;font-size:13px}
`;

interface AppLabel {
  name: string;
  home: string;
}

const DESK: AppLabel = { name: 'Listing Desk', home: '/desk' };

export function shell(title: string, cfg: DeskConfig, body: string, app: AppLabel = DESK): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>${STYLE}</style></head><body><main>
<div class="muted"><a href="${esc(app.home)}">${esc(app.name)}</a> · runs on Telegraph · ${esc(cfg.networkLabel)}</div>
<div class="banner"><b>${cfg.testnet ? 'Testnet boundary' : 'Network'}:</b> ${esc(cfg.boundary)}</div>
${body}
<p class="foot muted">Every check is a paid request through the Telegraph network (x402, ${esc(cfg.usdcSymbol)} on ${esc(cfg.networkLabel)}).
The router picks the first miner. An answer that verifies nothing, or comes from a miner that doesn't declare the intent, gets a second opinion from the best-scored other miner, asked directly.
A miner run by this app's operator competes on score like any other and is labelled related party wherever it answers; that use is never counted as independent demand.
Chain, token and node are configuration (<span class="mono">desk/config.*.json</span>).</p>
</main></body></html>`;
}

function purchaseRow(
  f: Finding,
  p: Purchase,
  cfg: DeskConfig,
  label: 'check' | 'second',
  result: string,
): string {
  const r = p.receipt;
  const tx = r?.tx_hash
    ? `<a class="mono" href="${esc(cfg.explorer)}/tx/${esc(r.tx_hash)}">${short(r.tx_hash)}</a>`
    : r?.receipt_hash
      ? // Escrow debits the deposit off-chain, so there is a signed receipt but no transaction.
        `<span class="mono" title="escrow receipt">${esc(r.rail)} ${short(r.receipt_hash)}</span>`
      : p.unconfirmed
        ? '<span class="unverified">no receipt; may have settled</span>'
      : '<span class="muted">not charged</span>';
  const signal = p.signal_hash
    ? `<a class="mono" href="${esc(cfg.node)}/engine/v1/signal/${esc(p.signal_hash)}">${short(p.signal_hash)}</a>`
    : '–';
  const miner = p.miner_name
    ? `${esc(p.miner_name)}${cfg.relatedMiners?.includes(p.miner_id ?? '') ? ' <span class="badge flag">related party</span>' : ''}<div class="muted mono">miner ${esc(p.miner_id)}${r ? ` · reg ${esc(r.miner)}` : ''}</div>`
    : `<span class="muted">${esc(p.error ?? 'no miner')}</span>`;
  const first =
    label === 'check'
      ? `<b>${esc(f.check)}</b><div class="muted mono">${esc(f.intent)}</div>`
      : '↳ second opinion';
  return `<tr class="${label === 'second' ? 'attempt' : ''}"><td>${first}</td><td>${miner}</td>
<td class="mono">${r ? usd(Number(r.amount_uusdc) / 1e6) : p.unconfirmed ? 'unknown' : '$0.00'}</td><td>${tx}</td>
<td class="mono">${r ? short(r.receipt_hash) : '–'}</td><td>${signal}</td><td>${result}</td></tr>`;
}

/** Every paid request behind a set of findings, as a table anyone can click through. */
export function spendPanel(findings: Finding[], cfg: DeskConfig): string {
  const rows = findings
    .map((f) => {
      const verdict = `<span class="${f.flag}">${esc(f.flag)}</span>`;
      const unused = '<span class="unverified">not used</span>';
      // The routed request comes first, whichever answer ended up being used.
      const all = [...(f.superseded ? [f.superseded] : []), ...(f.also_tried ?? []), f.purchase];
      return all
        .sort((a, b) => Number(Boolean(a.direct_miner)) - Number(Boolean(b.direct_miner)))
        .map((p) =>
          purchaseRow(
            f,
            p,
            cfg,
            p.direct_miner ? 'second' : 'check',
            p === f.purchase ? verdict : unused,
          ),
        )
        .join('');
    })
    .join('');
  const unconfirmed = findings
    .flatMap((f) => [...(f.superseded ? [f.superseded] : []), ...(f.also_tried ?? []), f.purchase])
    .filter((p) => p.unconfirmed).length;
  const warning = unconfirmed
    ? `<p class="unverified">${unconfirmed} request${unconfirmed === 1 ? '' : 's'} got no reply in time. A signed payment can still settle, and the cost line leaves ${unconfirmed === 1 ? 'it' : 'them'} out, so the real spend may be higher. The agent wallet's history on the explorer has the full record.</p>`
    : '';
  return `${warning}<div class="wrap"><table class="table"><thead><tr><th>Check</th><th>Miner</th><th>Amount</th><th>Settlement tx</th><th>Receipt</th><th>Signal</th><th>Result</th></tr></thead>
<tbody>${rows}</tbody></table></div>`;
}

export function memoPage(m: Memo, cfg: DeskConfig, raw = false): string {
  const findings = m.findings
    .map((f) => `<li><span class="${f.flag}">●</span> ${esc(f.summary)}</li>`)
    .join('');
  const body = `
<h1>${esc(m.application.project)} <span class="muted">(${esc(m.application.symbol)})</span> <span class="badge ${m.decision}">${m.decision}</span></h1>
<div class="muted mono">${esc(m.application.contract)} · ${esc(m.application.chain)} · issuer ${esc(m.application.issuer)}</div>
<div class="card"><b>Why</b><ul>${m.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></div>
<h2>Findings</h2><ul>${findings}</ul>
<h2>Spend panel</h2>
${spendPanel(m.findings, cfg)}
<div class="card grid">
<div class="stat"><span class="muted">Paid requests</span><b>${m.paid_requests}</b></div>
<div class="stat"><span class="muted">Cost line</span><b>${usd(m.total_cost_usd)}</b></div>
<div class="stat"><span class="muted">Network</span><b style="font-size:16px">${esc(m.network_label)}</b></div>
<div class="stat"><span class="muted">Reviewed</span><b style="font-size:16px">${esc(m.created_at.replace('T', ' ').slice(0, 19))} UTC</b></div>
</div>
<h2>Signature</h2>
<div class="card mono" style="word-break:break-all">memo hash ${esc(m.memo_hash)}<br>signed by agent <a href="${esc(cfg.explorer)}/address/${esc(m.agent)}">${esc(m.agent)}</a><br>signature ${esc(m.signature)}</div>
<p class="muted">The hash is keccak256 of the memo's canonical JSON (sorted keys, without memo_hash and signature); the signature is EIP-191 over the hash bytes. ${
    raw
      ? `This run is not stored, so save the memo to keep it.</p><details><summary>Raw signed memo</summary><pre class="mono" style="white-space:pre-wrap;word-break:break-all">${esc(JSON.stringify(m, null, 2))}</pre></details>`
      : `<a href="/desk/${esc(m.id)}.json">Raw memo</a>.</p>`
  }`;
  return shell(`${m.application.symbol} listing memo`, cfg, body);
}

export function boardPage(memos: Memo[], cfg: DeskConfig): string {
  const requests = memos.reduce((s, m) => s + m.paid_requests, 0);
  const spend = memos.reduce((s, m) => s + m.total_cost_usd, 0);
  const rows = memos
    .map(
      (
        m,
      ) => `<tr><td><a href="/desk/${esc(m.id)}"><b>${esc(m.application.project)}</b> (${esc(m.application.symbol)})</a>
<div class="muted mono">${esc(m.application.contract)}</div></td><td><span class="badge ${m.decision}">${m.decision}</span></td>
<td class="mono">${m.paid_requests}</td><td class="mono">${usd(m.total_cost_usd)}</td><td class="muted">${esc(m.created_at.replace('T', ' ').slice(0, 16))}</td></tr>`,
    )
    .join('');
  const body = `
<h1>Autonomous Listing Desk</h1>
<p>A token listing application goes in. The agent buys every check through Telegraph: contract audit, supply, holder distribution, pool liquidity,
sanctions screens and social authenticity. Each check is paid per request and routed by the network.
What comes out is a signed listing risk memo where every finding cites its receipt, with a cost line at the bottom.</p>
<p><a href="/desk/new">Review a token yourself</a></p>
<div class="card grid">
<div class="stat"><span class="muted">Memos</span><b>${memos.length}</b></div>
<div class="stat"><span class="muted">Paid requests</span><b>${requests}</b></div>
<div class="stat"><span class="muted">Total spend</span><b>${usd(spend)}</b></div>
<div class="stat"><span class="muted">Agent wallet</span><b style="font-size:14px" class="mono">${memos[0] ? `<a href="${esc(cfg.explorer)}/address/${esc(memos[0].agent)}">${short(memos[0].agent)}</a>` : '–'}</b></div>
</div>
<div class="wrap"><table class="table"><thead><tr><th>Application</th><th>Decision</th><th>Requests</th><th>Cost</th><th>Reviewed (UTC)</th></tr></thead>
<tbody>${rows || '<tr><td colspan="5" class="muted">No memos yet.</td></tr>'}</tbody></table></div>`;
  return shell('Listing Desk', cfg, body);
}

export function newReviewPage(cfg: DeskConfig, live: boolean): string {
  const field = (name: string, label: string, value: string, hint = '') =>
    `<p><label>${esc(label)}<br><input name="${name}" value="${esc(value)}" style="width:100%;max-width:520px;padding:6px"></label>${hint ? `<br><span class="muted">${esc(hint)}</span>` : ''}</p>`;
  const body = `
<h1>Review a token</h1>
${live ? "<p>This pays for real requests with the agent's test USDC and takes up to a minute. If time runs out, a check is reported as unverified rather than guessed.</p>" : '<div class="card"><b>Live runs are switched off on this server</b> because no agent key is configured. The steps in the README run the same agent from your own machine.</div>'}
<form id="run" class="card">
${field('project', 'Project', 'Lido')}
${field('symbol', 'Symbol', 'LDO')}
${field('chain', 'Chain', 'ethereum')}
${field('contract', 'Token contract', '0x5A98FcBEA516Cf06857215779Fd812CA3beF1B32')}
${field('issuer', 'Issuer', 'Lido DAO')}
${field('treasury', 'Treasury addresses (optional, comma separated, at most 2)', '')}
${field('pool', 'DEX pool address (optional)', '')}
${field('website', 'Project website (optional)', 'https://lido.fi')}
<button ${live ? '' : 'disabled'} style="padding:8px 14px">Buy the checks and write the memo</button> <span id="state" class="muted" role="status"></span>
</form>
<script>
document.getElementById('run').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target), state = document.getElementById('state');
  const body = {};
  for (const k of ['project', 'symbol', 'chain', 'contract', 'issuer', 'pool', 'website']) if (f.get(k)) body[k] = f.get(k);
  body.treasury = String(f.get('treasury') || '').split(',').map((s) => s.trim()).filter(Boolean);
  state.textContent = 'Buying checks, this can take a minute…';
  const res = await fetch('/desk/run', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'text/html' }, body: JSON.stringify(body) });
  const text = await res.text();
  if (res.ok && !text.trim().startsWith('{')) { document.open(); document.write(text); document.close(); }
  else { try { state.textContent = JSON.parse(text).error; } catch { state.textContent = 'The run failed (HTTP ' + res.status + ').'; } }
});
</script>`;
  return shell('Review a token', cfg, body);
}
