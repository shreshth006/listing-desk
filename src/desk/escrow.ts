/**
 * Paying a Telegraph ask from the escrow balance instead of per-request x402.
 *
 * The node offers a scheme "escrow" next to x402's "exact": the caller deposits USDC
 * once (LedgerFacet.depositUSDC on the diamond), and each ask then carries a
 * personal_sign (EIP-191) of the challenge's message template. The signature proves
 * the caller asked; it cannot move funds. The node charges delivered asks in the next
 * ledger block, so no per-request settlement can time out, and a failed ask is never
 * billed. This mirrors Telegraph's own MCP server (src/pay.ts in telegraph-mcp).
 */
import { randomBytes } from 'node:crypto';
import { privateKeyToAccount } from 'viem/accounts';
import type { PaidFetch } from './buy.js';

interface Requirement {
  scheme: string;
  network: string;
  payTo: string;
  amount?: string;
  price?: string;
  extra?: { message?: string };
}

/** The payment challenge: the base64 payment-required header, else the 402 body. */
async function requirements(res: Response): Promise<Requirement[]> {
  const header = res.headers.get('payment-required');
  if (header) {
    try {
      const parsed = JSON.parse(Buffer.from(header, 'base64').toString('utf8')) as {
        accepts?: Requirement[];
      };
      if (Array.isArray(parsed.accepts)) return parsed.accepts;
    } catch {
      // fall through to the body
    }
  }
  const body = (await res
    .clone()
    .json()
    .catch(() => ({}))) as { accepts?: Requirement[] };
  return Array.isArray(body.accepts) ? body.accepts : [];
}

function microUsdc(req: Requirement): string | null {
  if (req.amount && /^\d+$/.test(req.amount)) return req.amount;
  const usd = Number(String(req.price ?? '').replace(/[$,]/g, ''));
  return Number.isFinite(usd) && usd > 0 ? String(Math.round(usd * 1e6)) : null;
}

/** The X-PAYMENT header for the escrow scheme, signed by the agent's key. */
export async function escrowHeader(
  privateKey: `0x${string}`,
  req: Requirement,
  now = Math.floor(Date.now() / 1000),
): Promise<string> {
  const account = privateKeyToAccount(privateKey);
  const template = req.extra?.message;
  const value = microUsdc(req);
  if (!template || !value) throw new Error('the escrow challenge has no message or amount to sign');
  const authorization = {
    from: account.address,
    to: req.payTo,
    value,
    validAfter: String(now - 10),
    validBefore: String(now + 60), // the node allows at most a two-minute window
    nonce: `0x${randomBytes(32).toString('hex')}`,
  };
  // The node rebuilds the message with the wallet lowercased.
  const message = template
    .replaceAll('{from}', authorization.from.toLowerCase())
    .replaceAll('{nonce}', authorization.nonce)
    .replaceAll('{validAfter}', authorization.validAfter)
    .replaceAll('{validBefore}', authorization.validBefore);
  const signature = await account.signMessage({ message });
  const envelope = {
    x402Version: 2,
    scheme: 'escrow',
    network: req.network,
    payload: { signature, authorization },
  };
  return Buffer.from(JSON.stringify(envelope)).toString('base64');
}

/**
 * A fetch that answers a 402 by paying from escrow; with `fallback`, an escrow refusal
 * (an empty balance, an older node) is retried through that payer, such as x402.
 */
export function escrowFetch(
  privateKey: `0x${string}`,
  network: string,
  fallback?: PaidFetch,
): PaidFetch {
  return async (input, init) => {
    const first = await fetch(input, init);
    if (first.status !== 402) return first;
    const escrow = (await requirements(first)).find(
      (r) => r.scheme === 'escrow' && r.network === network,
    );
    if (escrow) {
      const header = await escrowHeader(privateKey, escrow);
      const paid = await fetch(input, {
        ...init,
        headers: { ...(init?.headers as Record<string, string>), 'X-PAYMENT': header },
      });
      if (paid.status !== 402 || !fallback) return paid;
    }
    return fallback ? fallback(input, init) : first;
  };
}
