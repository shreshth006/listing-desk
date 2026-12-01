import type { DeskConfig } from './config.js';

/**
 * Whether a live run may start from the public pages. It needs an agent key on
 * the server, a slot in this instance's hourly limit, and on a real network the
 * operator's run token as well. Nothing is bought unless all of these hold.
 */
const started: number[] = [];

export type RunGate =
  { ok: true; key: `0x${string}` } | { ok: false; status: number; error: string };

export function liveRunGate(
  cfg: DeskConfig,
  token: string | string[] | undefined,
  now = Date.now(),
  env: Record<string, string | undefined> = process.env,
): RunGate {
  const key = env.DESK_AGENT_KEY?.trim();
  if (!key)
    return {
      ok: false,
      status: 503,
      error: 'Live runs are switched off: no agent key is set here.',
    };
  if (!cfg.testnet && (!env.DESK_RUN_TOKEN || token !== env.DESK_RUN_TOKEN))
    return { ok: false, status: 403, error: 'On a real network a live run needs the run token.' };
  while (started[0] !== undefined && started[0] < now - 3_600_000) started.shift();
  if (started.length >= (cfg.maxRunsPerHour ?? 0))
    return {
      ok: false,
      status: 429,
      error: 'The hourly limit on live runs is used up. Try later.',
    };
  started.push(now);
  return { ok: true, key: key as `0x${string}` };
}
