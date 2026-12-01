/** Listing desk network config, loaded from JSON so the chain, token, node and caps are config, not code. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface DeskConfig {
  network: `${string}:${string}`;
  chainId: number;
  networkLabel: string;
  testnet: boolean;
  boundary: string;
  usdc: `0x${string}`;
  /** Other tokens the desk may pay in when the node's offer names one of them instead. */
  usdcAlternates?: `0x${string}`[];
  /** How asks are paid: x402 per request (the default), escrow from the deposited
   * balance, or auto (escrow, then x402 when escrow refuses). */
  payment?: 'x402' | 'escrow' | 'auto';
  usdcSymbol: string;
  node: string;
  rpc: string;
  explorer: string;
  maxPerCallUusdc: string;
  budgetPerReviewUusdc: number;
  excludeMiners?: string[];
  /** Miners run by this app's operator: shown as related party wherever they answer. */
  relatedMiners?: string[];
  /** Servers kept as second opinions even when a lookalike registration on them is excluded. */
  relatedHosts?: string[];
  /** Live runs one server instance will start per hour, from the public page. */
  maxRunsPerHour?: number;
}

export function deskConfig(
  path = process.env.DESK_CONFIG ?? 'desk/config.sepolia.json',
): DeskConfig {
  for (const candidate of [
    resolve(process.cwd(), path),
    new URL(`../../${path}`, import.meta.url).pathname,
  ]) {
    try {
      return JSON.parse(readFileSync(candidate, 'utf8')) as DeskConfig;
    } catch {
      continue;
    }
  }
  throw new Error(`desk config not found: ${path}`);
}
