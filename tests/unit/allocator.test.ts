import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { allocate, checksFor, revenuePerMwh, siteProblem } from '../../src/allocator/agent.js';
import { secondOpinionMiners, type Purchase } from '../../src/desk/buy.js';
import type { DeskConfig } from '../../src/desk/config.js';
import { liveRunGate } from '../../src/desk/liveRun.js';
import { applicationProblem } from '../../src/desk/review.js';
import { vi } from 'vitest';

const site = { megawatts: 10, efficiency_j_per_th: 20, opex_usd_per_mwh: 10 };

const answer = (result: Record<string, unknown>): Purchase =>
  ({ ok: true, status: 200, result, miner_id: '1', receipt: null, error: null }) as Purchase;

const cfg = { testnet: true, maxRunsPerHour: 1, node: 'https://node.test' } as DeskConfig;

describe('allocation call', () => {
  it('turns hashprice per PH/s per day into revenue per MWh', () => {
    // 1 PH/s at 20 J/TH draws 20 kW, 0.48 MWh a day.
    expect(revenuePerMwh(48, 20)).toBeCloseTo(100);
  });

  it('hashes when the margin is positive', () => {
    const r = allocate(site, 48, 40);
    expect(r.call).toBe('HASH');
    expect(r.economics.margin_hash_usd_per_mwh).toBe(50);
    expect(r.economics.breakeven_power_usd_per_mwh).toBe(90);
    expect(r.economics.best_usd_per_hour).toBe(500);
  });

  it('curtails when power costs more than hashing earns, and earns nothing', () => {
    const r = allocate(site, 48, 120);
    expect(r.call).toBe('CURTAIL');
    expect(r.economics.best_usd_per_hour).toBe(0);
  });

  it('leases only when leasing beats hashing and makes money', () => {
    expect(allocate({ ...site, lease_usd_per_mwh: 200 }, 48, 40).call).toBe('LEASE');
    expect(allocate({ ...site, lease_usd_per_mwh: 60 }, 48, 40).call).toBe('HASH');
    expect(allocate({ ...site, lease_usd_per_mwh: 60 }, 48, 120).call).toBe('CURTAIL');
  });

  it('keeps hashing through negative power prices', () => {
    expect(allocate(site, 48, -20).economics.margin_hash_usd_per_mwh).toBe(110);
  });
});

describe('what the agent accepts as a verified input', () => {
  const site2 = { name: 'x', node: 'TH_SP15_GEN-APND', ...site };
  const [hash, , power] = checksFor(site2, 100, '2026-11-06T17:00:00Z');

  it('refuses a power price from another node, currency or with no figure', () => {
    expect(
      power!.judge(answer({ lmp_usd_per_mwh: 30, node_or_zone: 'TH_SP15_GEN-APND' })).flag,
    ).toBe('ok');
    expect(power!.judge(answer({ lmp_usd_per_mwh: 30, node_or_zone: 'DE-LU' })).flag).toBe(
      'unverified',
    );
    expect(power!.judge(answer({ lmp_usd_per_mwh: 30, currency: 'Eur' })).flag).toBe('unverified');
    expect(power!.judge(answer({ lmp_usd_per_mwh: null, currency: 'Eur' })).flag).toBe(
      'unverified',
    );
  });

  it('accepts a negative power price, which markets really clear at', () => {
    expect(power!.judge(answer({ lmp_usd_per_mwh: -12.5 })).flag).toBe('ok');
  });

  it('refuses a hashprice for another block or at an impossible level', () => {
    expect(hash!.judge(answer({ hashprice_sats_per_ph_day: 43000, block_height: 100 })).flag).toBe(
      'ok',
    );
    expect(hash!.judge(answer({ hashprice_sats_per_ph_day: 43000, block_height: 99 })).flag).toBe(
      'unverified',
    );
    expect(hash!.judge(answer({ hashprice_sats_per_ph_day: 3 })).flag).toBe('unverified');
  });
});

describe('input checked before anything is paid for', () => {
  it('rejects a bad site', () => {
    expect(siteProblem({ name: 'x', node: 'TH_SP15_GEN-APND', ...site })).toBeNull();
    expect(siteProblem({ name: 'x', node: 'nope nope', ...site })).toMatch(/node/);
    expect(siteProblem({ name: 'x', node: 'TH_SP15_GEN-APND', ...site, megawatts: -1 })).toMatch(
      /megawatts/,
    );
    expect(siteProblem([])).toMatch(/object/);
  });

  it('rejects a bad listing application', () => {
    const app = {
      project: 'P',
      symbol: 'P',
      chain: 'ethereum',
      contract: `0x${'a'.repeat(40)}`,
      issuer: 'I',
      treasury: [],
    };
    expect(applicationProblem(app)).toBeNull();
    expect(applicationProblem({ ...app, contract: '0x12' })).toMatch(/contract/);
    expect(applicationProblem({ ...app, chain: 'nowhere' })).toMatch(/chain/);
    expect(applicationProblem({ ...app, treasury: ['x'] })).toMatch(/treasury/);
    expect(applicationProblem({ ...app, website: 'ftp://x' })).toMatch(/website/);
  });
});

describe('live run gate', () => {
  const key = { DESK_AGENT_KEY: `0x${'1'.repeat(64)}` };

  it('stays off without a key', () => {
    expect(liveRunGate(cfg, undefined, 0, {})).toMatchObject({ ok: false, status: 503 });
  });

  it('needs the run token on a real network', () => {
    const real = { ...cfg, testnet: false };
    expect(liveRunGate(real, undefined, 0, { ...key, DESK_RUN_TOKEN: 't' })).toMatchObject({
      status: 403,
    });
    expect(liveRunGate(real, undefined, 0, key)).toMatchObject({ status: 403 });
  });

  it('enforces the hourly limit, then recovers', () => {
    const t = 10_000_000_000;
    expect(liveRunGate(cfg, undefined, t, key).ok).toBe(true);
    expect(liveRunGate(cfg, undefined, t + 1, key)).toMatchObject({ status: 429 });
    expect(liveRunGate(cfg, undefined, t + 3_700_000, key).ok).toBe(true);
  });
});

describe('second opinions', () => {
  it('prefers miners claiming the market, skips exclusions and counts a server once', async () => {
    const listed = [
      {
        id: 'de',
        slug: 'de',
        activation_status: 'active',
        base_url: 'https://de',
        scores: [{ intent_id: 'I', epoch_id: 1, score: 0.9 }],
      },
      {
        id: 'ca1',
        slug: 'caiso-1',
        activation_status: 'active',
        base_url: 'https://ca',
        scores: [{ intent_id: 'I', epoch_id: 1, score: 0 }],
      },
      {
        id: 'ca2',
        slug: 'caiso-2',
        activation_status: 'active',
        base_url: 'https://ca',
        scores: [{ intent_id: 'I', epoch_id: 1, score: 0 }],
      },
      {
        id: 'ours',
        slug: 'ours',
        activation_status: 'active',
        base_url: 'https://ours',
        endpoints: [{ description: 'CAISO OASIS prices' }],
      },
      { id: 'look', slug: 'lookalike', activation_status: 'active', base_url: 'https://ours' },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(JSON.stringify(listed)))),
    );
    const got = await secondOpinionMiners(
      { ...cfg, excludeMiners: ['look'], relatedHosts: ['https://ours'] },
      'I',
      [],
      /caiso/i,
    );
    vi.unstubAllGlobals();
    expect(got).toEqual(['ca1', 'ours', 'de']);
  });
});

describe("the paid power price against the operator's own", () => {
  it('rejects a stale figure far from the published hour and keeps one close to it', async () => {
    const { outsidePublic } = await import('../../src/allocator/agent.js');
    // NP15 on 2026-11-22 17:00 UTC: a Provider said $41.20, CAISO published $73.29.
    const ref = { market: 'RTM', lmp: 73.29, hourAverage: 72.08, source: 'CAISO OASIS' };
    expect(outsidePublic(41.2, ref)).toContain('far from the real-time price');
    expect(outsidePublic(70, ref)).toBeNull();
    expect(outsidePublic(41.2, null)).toBeNull();
    // A negative real-time price still has a band to sit in.
    expect(outsidePublic(-2, { ...ref, lmp: -4, hourAverage: null })).toBeNull();
  });
});

describe('a far-off paid power price asks another Provider', () => {
  it("is held to CAISO's day-ahead price inside the check, so the run buys a second opinion", () => {
    // The intent scores the day-ahead LMP. NP15 2026-11-29 04:00 UTC: day-ahead $49.99,
    // which TxLens and PREFLIGHT both answered; 6164 answered $41.20 on 22 Nov 17:00 against $64.45.
    const site = JSON.parse(readFileSync('allocator/sites/np15-50mw-lease.json', 'utf8'));
    const dam = (lmp: number) => ({ market: 'DAM', lmp, hourAverage: null, source: 'CAISO OASIS PRC_LMP' });
    const power = (ref: ReturnType<typeof dam>) =>
      checksFor(site, 978015, '2026-11-29T04:00:00Z', ref).find((c) => c.check === 'Power price')!;
    const paid = (lmp: number) => answer({ lmp_usd_per_mwh: lmp, node_or_zone: site.node, currency: 'USD' });
    expect(power(dam(49.99226)).judge(paid(49.99)).flag).toBe('ok');
    const stale = power(dam(64.45)).judge(paid(41.2));
    expect(stale.flag).toBe('unverified');
    expect(stale.summary).toContain('day-ahead price');
  });
});
