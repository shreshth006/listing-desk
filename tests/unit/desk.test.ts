import { describe, expect, it, vi } from 'vitest';
import { auditJudge, canonical, decide } from '../../src/desk/review.js';
import type { Purchase } from '../../src/desk/buy.js';

const answered = (result: Record<string, unknown>): Purchase => ({
  intent: 'SMART_CONTRACT_AUDIT_GENERAL',
  request: { intent: 'SMART_CONTRACT_AUDIT_GENERAL', query: 'q' },
  ok: true,
  status: 200,
  miner_id: '1',
  miner_name: 'm',
  result,
  field_status: null,
  cost_usd: 0.01,
  signal_hash: null,
  receipt: null,
  duration_ms: 1,
  error: null,
});

describe('listing desk judgement', () => {
  it('reads the audit risk grade, not words that also appear in clean reports', () => {
    const clean = auditJudge(
      answered({
        answer: 'honeypot=False, mintable=False, proxy=False. Overall risk is LOW.',
        risk: 'LOW',
      }),
    );
    expect(clean.flag).toBe('ok');
    const proxy = auditJudge(
      answered({
        answer: 'honeypot=False, proxy=True. Overall risk is MEDIUM (proxy detected).',
        risk: 'MEDIUM',
      }),
    );
    expect(proxy.flag).toBe('flag');
    expect(auditJudge(answered({ answer: 'honeypot=True', risk: 'HIGH' })).flag).toBe('block');
    expect(auditJudge(answered({ answer: 'honeypot: yes' })).flag).toBe('block');
    expect(auditJudge(answered({ answer: 'looks fine' })).flag).toBe('unverified');
    expect(auditJudge({ ...answered({}), ok: false, result: null, error: 'HTTP 502' }).flag).toBe(
      'unverified',
    );
  });

  it('rejects on any block, reviews on flags or unverified checks, approves otherwise', () => {
    const f = (flag: 'ok' | 'flag' | 'block' | 'unverified', summary: string = flag) => ({
      check: 'c',
      flag,
      summary,
    });
    expect(decide([f('ok'), f('ok')]).decision).toBe('APPROVE');
    expect(decide([f('ok'), f('unverified', 'no answer')])).toEqual({
      decision: 'REVIEW',
      reasons: ['no answer'],
    });
    expect(decide([f('flag'), f('block', 'sanctioned')])).toEqual({
      decision: 'REJECT',
      reasons: ['sanctioned'],
    });
  });

  it('hashes memos over canonical JSON with sorted keys', () => {
    expect(canonical({ b: 1, a: [2, { d: 3, c: 'x' }], skip: undefined })).toBe(
      '{"a":[2,{"c":"x","d":3}],"b":1}',
    );
  });
});

describe('social authenticity', () => {
  it('does not pass an answer that assessed nothing', async () => {
    const { plan } = await import('../../src/desk/review.js');
    const checks = await plan({
      project: 'Lido DAO',
      symbol: 'LDO',
      chain: 'ethereum',
      contract: '0x5A98FcBEA516Cf06857215779Fd812CA3beF1B32',
      issuer: 'Lido DAO',
      treasury: [],
      social: '@LidoFinance',
    });
    const social = checks.find((c) => c.check === 'Social authenticity')!;
    // TxLens on @LidoFinance, 2026-11-21: verdict null, bot_score null.
    const empty = social.judge(
      answered({ account: '@LidoFinance', verdict: null, bot_score: null, signals: null }),
    );
    expect(empty.flag).toBe('unverified');
    expect(social.judge(answered({ verdict: 'authentic', bot_score: 0.1 })).flag).toBe('ok');
    expect(social.judge(answered({ verdict: 'likely bot', bot_score: 0.9 })).flag).toBe('flag');
  });
});

describe('treasury holdings', () => {
  it("reads the treasury's balance of the project's own token", async () => {
    const { vi } = await import('vitest');
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    try {
      const { plan } = await import('../../src/desk/review.js');
      const treasury = '0x3e40D73EB977Dc6a537aF587D48316feE66E9C8c';
      const checks = await plan({
        project: 'Lido DAO',
        symbol: 'LDO',
        chain: 'ethereum',
        contract: '0x5A98FcBEA516Cf06857215779Fd812CA3beF1B32',
        issuer: 'Lido DAO',
        treasury: [treasury],
      });
      const holdings = checks.find((c) => c.check.startsWith('Treasury holdings'))!;
      expect(holdings.request.params).toMatchObject({
        address: treasury,
        token: '0x5A98FcBEA516Cf06857215779Fd812CA3beF1B32',
      });
      const ok = holdings.judge(answered({ balance: 128086165.18, token_symbol: 'LDO' }));
      expect(ok.flag).toBe('ok');
      expect(ok.summary).toContain('128,086,165.18 LDO');
      expect(holdings.judge(answered({ balance: 9.3, token_symbol: 'ETH' })).flag).toBe(
        'unverified',
      );
      expect(holdings.judge(answered({ token_symbol: 'LDO' })).flag).toBe('unverified');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('answers about another address, from the COMP review of 2026-11-27', () => {
  it('does not use a holder count or holdings answered for a different address', async () => {
    const { vi } = await import('vitest');
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    try {
      const { plan } = await import('../../src/desk/review.js');
      const comp = '0xc00e94Cb662C3520282E6f5717214004A7f26888';
      const timelock = '0x6d903f6003cca6255D85CcA4D3B5E5146dC33925';
      const checks = await plan({
        project: 'Compound',
        symbol: 'COMP',
        chain: 'ethereum',
        contract: comp,
        issuer: 'Compound DAO',
        treasury: [timelock],
      });
      const holders = checks.find((c) => c.check === 'Holder distribution')!;
      const usdc = holders.judge(
        answered({
          token: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
          holders_count: 9587018,
          token_symbol: 'USDC',
        }),
      );
      expect(usdc.flag).toBe('unverified');
      expect(usdc.summary).toContain('(USDC)');
      expect(
        holders.judge(answered({ token: comp.toLowerCase(), holders_count: 220000 })).flag,
      ).toBe('ok');
      const holdings = checks.find((c) => c.check.startsWith('Treasury holdings'))!;
      expect(holdings.judge(answered({ address: comp, balance: 0 })).flag).toBe('unverified');
      expect(holdings.judge(answered({ address: timelock, balance: 18.26 })).flag).toBe('ok');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('answers checked against public readings, from the CRV review of 2026-11-29', async () => {
  const { supplyJudge, poolJudge, plan } = await import('../../src/desk/review.js');
  const crv = {
    project: 'Curve DAO',
    symbol: 'CRV',
    chain: 'ethereum',
    contract: '0xD533a949740bb3306d119CC777fa900bA034cd52',
    issuer: 'Curve Finance',
    treasury: [],
    pool: 'CRV/WETH',
    social: '@CurveFinance',
  };
  it("does not use a total supply that is not the contract's", () => {
    const usdc = supplyJudge(answered({ total_supply: 69581657042.32402 }), crv, 2438228994.75);
    expect(usdc.flag).toBe('unverified');
    expect(usdc.summary).toContain('2,438,228,995');
    expect(supplyJudge(answered({ total_supply: 2438228994 }), crv, 2438228994.75).flag).toBe('ok');
    // No chain reading: the answer stands as before.
    expect(supplyJudge(answered({ total_supply: 69581657042 }), crv, null).flag).toBe('ok');
  });
  it('does not use a pool figure far from the deepest public pool for the pair', () => {
    expect(poolJudge(answered({ liquidity_usd: 294529149.1 }), crv, 1164033).flag).toBe('unverified');
    expect(poolJudge(answered({ liquidity_usd: 1_200_000 }), crv, 1164033).flag).toBe('ok');
  });
  it('does not use a bot verdict on another account, or a sanctions "no match" naming no list', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    try {
      const checks = await plan(crv);
      const social = checks.find((c) => c.check === 'Social authenticity')!;
      expect(social.judge(answered({ account: '@CurveFi', verdict: 'likely_bot', bot_score: 0.8 })).flag).toBe('unverified');
      expect(social.judge(answered({ account: 'curvefinance', verdict: 'authentic', bot_score: 0.1 })).flag).toBe('ok');
      const sanctions = checks.find((c) => c.check === 'Issuer sanctions screen')!;
      expect(sanctions.judge(answered({ matched: false, lists: null, match_score: 0 })).flag).toBe('unverified');
      expect(sanctions.judge(answered({ matched: false, lists: ['OFAC SDN'] })).flag).toBe('unverified');
      expect(sanctions.judge(answered({ matched: false, lists: ['OFAC SDN', 'UN', 'EU', 'UK HMT'] })).flag).toBe('ok');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
