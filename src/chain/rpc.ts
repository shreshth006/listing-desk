// Public, keyless JSON-RPC endpoints. Two per chain so a single provider
// outage does not take an intent offline: a miner that fails to answer scores
// as if it never answered at all.
export interface ChainInfo {
  key: string;
  name: string;
  chainId: number;
  symbol: string;
  decimals: number;
  rpcUrls: string[];
  explorer: string;
}

export const CHAINS: Record<string, ChainInfo> = {
  ethereum: {
    key: 'ethereum',
    name: 'Ethereum',
    chainId: 1,
    symbol: 'ETH',
    decimals: 18,
    rpcUrls: [
      'https://ethereum-rpc.publicnode.com',
      'https://eth.drpc.org',
      // Keeps the full transaction index, which pruned nodes drop after a year.
      'https://cloudflare-eth.com',
      // Historical (archive) reads: publicnode now requires a token for them
      // and merkle rate-limits, so these keyless archive-capable endpoints
      // keep ONCHAIN_METRIC_VERIFY answerable at old block heights.
      'https://1rpc.io/eth',
      'https://eth-mainnet.public.blastapi.io',
      'https://gateway.tenderly.co/public/mainnet',
      'https://eth.merkle.io',
    ],
    explorer: 'https://etherscan.io',
  },
  base: {
    key: 'base',
    name: 'Base',
    chainId: 8453,
    symbol: 'ETH',
    decimals: 18,
    rpcUrls: [
      'https://mainnet.base.org',
      'https://base-rpc.publicnode.com',
      'https://base.drpc.org',
      // Archive-capable fallbacks for reads at historical block heights.
      'https://base-mainnet.public.blastapi.io',
      'https://gateway.tenderly.co/public/base',
    ],
    explorer: 'https://basescan.org',
  },
  arbitrum: {
    key: 'arbitrum',
    name: 'Arbitrum One',
    chainId: 42_161,
    symbol: 'ETH',
    decimals: 18,
    rpcUrls: [
      'https://arbitrum-one-rpc.publicnode.com',
      'https://arb1.arbitrum.io/rpc',
      'https://arbitrum.drpc.org',
      // The three above refuse historical state; these two serve it.
      'https://arbitrum-one.public.blastapi.io',
      'https://gateway.tenderly.co/public/arbitrum',
    ],
    explorer: 'https://arbiscan.io',
  },
  optimism: {
    key: 'optimism',
    name: 'OP Mainnet',
    chainId: 10,
    symbol: 'ETH',
    decimals: 18,
    rpcUrls: [
      'https://optimism-rpc.publicnode.com',
      'https://mainnet.optimism.io',
      'https://optimism.drpc.org',
    ],
    explorer: 'https://optimistic.etherscan.io',
  },
  polygon: {
    key: 'polygon',
    name: 'Polygon PoS',
    chainId: 137,
    symbol: 'POL',
    decimals: 18,
    rpcUrls: ['https://polygon-bor-rpc.publicnode.com', 'https://polygon.drpc.org'],
    explorer: 'https://polygonscan.com',
  },
  bsc: {
    key: 'bsc',
    name: 'BNB Smart Chain',
    chainId: 56,
    symbol: 'BNB',
    decimals: 18,
    rpcUrls: ['https://bsc-rpc.publicnode.com', 'https://bsc.drpc.org'],
    explorer: 'https://bscscan.com',
  },
  avalanche: {
    key: 'avalanche',
    name: 'Avalanche C-Chain',
    chainId: 43_114,
    symbol: 'AVAX',
    decimals: 18,
    rpcUrls: ['https://avalanche-c-chain-rpc.publicnode.com', 'https://avalanche.drpc.org'],
    explorer: 'https://snowtrace.io',
  },
  linea: {
    key: 'linea',
    name: 'Linea',
    chainId: 59_144,
    symbol: 'ETH',
    decimals: 18,
    rpcUrls: ['https://linea-rpc.publicnode.com', 'https://rpc.linea.build'],
    explorer: 'https://lineascan.build',
  },
  scroll: {
    key: 'scroll',
    name: 'Scroll',
    chainId: 534_352,
    symbol: 'ETH',
    decimals: 18,
    rpcUrls: ['https://scroll-rpc.publicnode.com', 'https://rpc.scroll.io'],
    explorer: 'https://scrollscan.com',
  },
  gnosis: {
    key: 'gnosis',
    name: 'Gnosis Chain',
    chainId: 100,
    symbol: 'xDAI',
    decimals: 18,
    rpcUrls: ['https://gnosis-rpc.publicnode.com', 'https://rpc.gnosischain.com'],
    explorer: 'https://gnosisscan.io',
  },
  zksync: {
    key: 'zksync',
    name: 'zkSync Era',
    chainId: 324,
    symbol: 'ETH',
    decimals: 18,
    rpcUrls: ['https://mainnet.era.zksync.io', 'https://zksync.drpc.org'],
    explorer: 'https://explorer.zksync.io',
  },
  blast: {
    key: 'blast',
    name: 'Blast',
    chainId: 81_457,
    symbol: 'ETH',
    decimals: 18,
    rpcUrls: ['https://rpc.blast.io'],
    explorer: 'https://blastscan.io',
  },
  mantle: {
    key: 'mantle',
    name: 'Mantle',
    chainId: 5_000,
    symbol: 'MNT',
    decimals: 18,
    rpcUrls: ['https://mantle-rpc.publicnode.com', 'https://rpc.mantle.xyz'],
    explorer: 'https://mantlescan.xyz',
  },
  celo: {
    key: 'celo',
    name: 'Celo',
    chainId: 42_220,
    symbol: 'CELO',
    decimals: 18,
    rpcUrls: ['https://celo-rpc.publicnode.com', 'https://forno.celo.org'],
    explorer: 'https://celoscan.io',
  },
  sonic: {
    key: 'sonic',
    name: 'Sonic',
    chainId: 146,
    symbol: 'S',
    decimals: 18,
    rpcUrls: ['https://sonic-rpc.publicnode.com', 'https://rpc.soniclabs.com'],
    explorer: 'https://sonicscan.org',
  },
  unichain: {
    key: 'unichain',
    name: 'Unichain',
    chainId: 130,
    symbol: 'ETH',
    decimals: 18,
    rpcUrls: ['https://unichain-rpc.publicnode.com', 'https://mainnet.unichain.org'],
    explorer: 'https://uniscan.xyz',
  },
  sepolia: {
    key: 'sepolia',
    name: 'Ethereum Sepolia',
    chainId: 11_155_111,
    symbol: 'ETH',
    decimals: 18,
    rpcUrls: ['https://ethereum-sepolia-rpc.publicnode.com', 'https://rpc.sepolia.org'],
    explorer: 'https://sepolia.etherscan.io',
  },
  'base-sepolia': {
    key: 'base-sepolia',
    name: 'Base Sepolia',
    chainId: 84_532,
    symbol: 'ETH',
    decimals: 18,
    rpcUrls: ['https://sepolia.base.org', 'https://base-sepolia-rpc.publicnode.com'],
    explorer: 'https://sepolia.basescan.org',
  },
};

const CHAIN_ALIASES: Record<string, string> = {
  eth: 'ethereum',
  mainnet: 'ethereum',
  'ethereum-mainnet': 'ethereum',
  erc20: 'ethereum',
  l1: 'ethereum',
  'base-mainnet': 'base',
  coinbase: 'base',
  arb: 'arbitrum',
  'arbitrum-one': 'arbitrum',
  op: 'optimism',
  'op-mainnet': 'optimism',
  matic: 'polygon',
  'polygon-pos': 'polygon',
  'ethereum-sepolia': 'sepolia',
  basesepolia: 'base-sepolia',
  'eth-mainnet': 'ethereum',
  homestead: 'ethereum',
  'optimism-mainnet': 'optimism',
  'arbitrum-mainnet': 'arbitrum',
  'polygon-mainnet': 'polygon',
  'matic-mainnet': 'polygon',
  pol: 'polygon',
  // Chain IDs, bare or as CAIP-2 (eip155:1).
  '1': 'ethereum',
  '8453': 'base',
  '42161': 'arbitrum',
  '10': 'optimism',
  '137': 'polygon',
  '11155111': 'sepolia',
  '84532': 'base-sepolia',
  bnb: 'bsc',
  'bnb-chain': 'bsc',
  'bnb-smart-chain': 'bsc',
  'binance-smart-chain': 'bsc',
  bep20: 'bsc',
  avax: 'avalanche',
  'avalanche-c-chain': 'avalanche',
  'c-chain': 'avalanche',
  xdai: 'gnosis',
  'gnosis-chain': 'gnosis',
  'zksync-era': 'zksync',
  era: 'zksync',
  '56': 'bsc',
  '43114': 'avalanche',
  '59144': 'linea',
  '534352': 'scroll',
  '100': 'gnosis',
  '324': 'zksync',
  '81457': 'blast',
  '5000': 'mantle',
  '42220': 'celo',
  '146': 'sonic',
  '130': 'unichain',
};

// Chain names that are also ordinary words count only as explicit parameters.
const TEXT_AMBIGUOUS = new Set(['scroll', 'blast', 'sonic', 'mantle', 'era']);

/** Resolves a chain name or alias, or undefined when it is not one we serve. */
export function lookupChain(value: string | undefined): ChainInfo | undefined {
  if (!value) return undefined;
  const key = value
    .trim()
    .toLowerCase()
    .replace(/^eip155:/, '')
    .replace(/\s+/g, '-');
  const direct = CHAINS[key];
  if (direct) return direct;
  const aliased = CHAIN_ALIASES[key];
  if (aliased && CHAINS[aliased]) return CHAINS[aliased];
  return undefined;
}

/**
 * Ethereum is the right default when a question names no chain at all, but
 * silently defaulting a chain we do not serve would answer a question that was
 * never asked — "gas on Avalanche" returning Ethereum's gas price. Callers
 * that need to tell those cases apart use `lookupChain`.
 */
export function resolveChain(value: string | undefined): ChainInfo {
  return lookupChain(value) ?? (CHAINS.ethereum as ChainInfo);
}

export const SUPPORTED_CHAINS = Object.values(CHAINS)
  .map((c) => c.name)
  .join(', ');

/** Finds a chain named anywhere in free text, without defaulting. */
export function chainFromText(text: string): ChainInfo | undefined {
  const lowered = text.toLowerCase();
  // Chain IDs only count as explicit parameters: "block 10" is not Optimism.
  const names = [...Object.keys(CHAINS), ...Object.keys(CHAIN_ALIASES)]
    .filter((n) => !/^\d+$/.test(n) && !TEXT_AMBIGUOUS.has(n))
    .sort((a, b) => b.length - a.length);
  for (const name of names) {
    if (new RegExp(`\\b${name.replace(/-/g, '[- ]?')}\\b`, 'i').test(lowered)) {
      return resolveChain(name);
    }
  }
  return undefined;
}

interface RpcError {
  code?: number;
  message?: string;
}

/** How long an endpoint may stay silent before the next one is asked in parallel. */
const HEDGE_MS = 1_500;

export async function rpcCall<T>(
  chain: ChainInfo,
  method: string,
  params: unknown[],
  timeoutMs = 8_000,
  /**
   * Treat a null result as "ask the next endpoint" rather than an answer, or
   * pass a test the result must meet (a receipt carrying its status, say).
   */
  requireNonNull: boolean | ((result: T) => boolean) = false,
): Promise<T> {
  const urls = chain.rpcUrls;
  const controllers: AbortController[] = [];
  // Only believed once every endpoint has answered: with hedging, a pruned node's
  // null can arrive while the endpoint that has the record is still replying.
  let sawNull = false;
  let partial: { value: T } | undefined;
  const attempt = async (url: string): Promise<T> => {
    const controller = new AbortController();
    controllers.push(controller);
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
      const payload = (await response.json()) as { result?: T; error?: RpcError };
      if (payload.error) throw new Error(payload.error.message ?? 'rpc error');
      if (payload.result === undefined) throw new Error('rpc response contained no result');
      // A null result is a well-formed answer. For lookups where null means "I do
      // not have this yet" -- a receipt on a node lagging the chain head -- it is
      // worth asking elsewhere before it is believed.
      if (requireNonNull && payload.result === null) {
        sawNull = true;
        throw new Error(`${url} returned null`);
      }
      if (typeof requireNonNull === 'function' && !requireNonNull(payload.result)) {
        partial ??= { value: payload.result };
        throw new Error(`${url} returned an incomplete result`);
      }
      return payload.result;
    } finally {
      clearTimeout(timer);
    }
  };

  // Endpoints are asked in order; one that errors hands over at once, and one
  // that stays silent for HEDGE_MS gets the next endpoint started beside it. The
  // first good answer wins and the rest are cancelled.
  return new Promise<T>((resolve, reject) => {
    let next = 0;
    let pending = 0;
    let settled = false;
    let lastError: unknown;
    let hedge: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      settled = true;
      clearTimeout(hedge);
      for (const c of controllers) c.abort();
    };
    const launch = () => {
      if (settled || next >= urls.length) return;
      const url = urls[next++]!;
      pending++;
      clearTimeout(hedge);
      hedge = setTimeout(launch, HEDGE_MS);
      attempt(url).then(
        (result) => {
          if (settled) return;
          finish();
          resolve(result);
        },
        (error: unknown) => {
          pending--;
          if (settled) return;
          lastError = error;
          if (next < urls.length) launch();
          else if (pending === 0) {
            finish();
            if (partial) resolve(partial.value);
            else if (sawNull) resolve(null as T);
            else
              reject(
                lastError instanceof Error ? lastError : new Error('all rpc endpoints failed'),
              );
          }
        },
      );
    };
    if (!urls.length) reject(new Error('no rpc endpoints configured'));
    else launch();
  });
}

export function hexToBigInt(value: string): bigint {
  return BigInt(value);
}

/** Formats a wei-denominated value with `maxFractionDigits`, trimming zeros. */
export function formatUnits(value: bigint, decimals: number, maxFractionDigits = 6): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  const fraction = abs % base;
  if (fraction === 0n) return `${negative ? '-' : ''}${whole.toString()}`;
  const digits = fraction.toString().padStart(decimals, '0').slice(0, maxFractionDigits);
  const trimmed = digits.replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole.toString()}${trimmed ? `.${trimmed}` : ''}`;
}

export function isAddress(value: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(value.trim());
}

export function isTxHash(value: string): boolean {
  return /^0x[0-9a-fA-F]{64}$/.test(value.trim());
}
