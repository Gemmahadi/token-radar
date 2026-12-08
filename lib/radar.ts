// Token radar, model "radar-gw-1": one sealed DefiLlama snapshot in, one ranked board out.
//
// The board ranks every protocol on the snapshot's watchlist plus every other
// pre-token protocol below the watchlist floor that the radar can fairly score.
// A protocol counts as pre-token when its index entry records no token at all:
// no market cap, no CoinGecko id, no symbol. Protocols that already trade are
// kept apart and shown with their market caps, never mixed into the ranking.
//
// The early radar leaves two kinds out on purpose. Centralised exchanges are
// not DeFi launches: their TVL is custody, not protocol usage, and a CEX token
// launch is a corporate decision, not a farmable event. Names that end in a
// version marker ("V2", "v3", "1.5") are pools of another protocol, not a
// protocol of their own. The watchlist is the floor, never the ceiling: every
// watchlist slug is ranked even if it fell under one of those two rules.
//
// Implied value follows only from the snapshot's own figures:
//
//   base      = tvl_usd x 0.20
//   growth    = clamp(change_7d, -50, +100) per cent
//   growth x  = 1 + (growth / 100) x 0.80
//   tenure x  = 0.65 + min(age_days, 1460) / 1460 x 0.35   (age unknown: 365 days)
//   implied   = max(1, round(base x growth x x tenure x))
//
// Why these numbers. A launch is usually priced against the value already
// locked in the protocol, and a fifth of TVL is the round, conservative end of
// what new launches have fetched against their own TVL. Growth matters more
// than size alone, so it carries a weight of 0.80, but a single week cannot
// more than double a protocol's worth or cut it below three fifths: the clamp
// at -50/+100 tames the snapshot's wildest week (+4,448%) without pretending
// it never happened. Tenure is the quiet half of the story: a protocol that
// has run for years with no token has a longer runway of pent-up value than
// one listed last month, so the factor rises from 0.65 to 1.00 over four
// years. No protocol name is ever special-cased: the same function scores
// every row.

/** One protocol entry of the sealed snapshot: exactly its ten fields. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them. */
export interface ModelParams {
  base_multiple: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  tenure_floor: number;
  tenure_range: number;
  tenure_days: number;
  unknown_age_days: number;
}

export const MODEL: ModelParams = {
  base_multiple: 0.2,
  growth_weight: 0.8,
  growth_floor: -50,
  growth_cap: 100,
  tenure_floor: 0.65,
  tenure_range: 0.35,
  tenure_days: 1460,
  unknown_age_days: 365,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-gw-1';

/** How many live-token protocols the Live view carries, by market cap. */
export const LIVE_ROWS = 24;

/** One farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  implied_value_usd: number;
  growth_multiplier: number;
  tenure_multiplier: number;
  watchlist: boolean;
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with the farm plan included. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  implied_value_usd: number;
  growth_multiplier: number;
  tenure_multiplier: number;
  watchlist: boolean;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, and the model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelParams;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Whole days from `listed` to `asOf`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The three multipliers and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelParams,
): { implied: number; growthPct: number; growthMult: number; tenureMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const tenureMult =
    model.tenure_floor + (Math.min(Math.max(ageForModel, 0), model.tenure_days) / model.tenure_days) * model.tenure_range;
  const base = protocol.tvl_usd * model.base_multiple;
  const implied = Math.max(1, Math.round(base * growthMult * tenureMult));
  return { implied, growthPct, growthMult, tenureMult, age };
}

/** A name ending in a release marker is a pool of another protocol, not a protocol itself. */
const VERSIONED_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the early radar may rank: pre-token, not a CEX, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED_NAME.test(p.name);
}

/** The snapshot's protocols by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelParams = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug is ranked, whatever its record says.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every rankable pre-token protocol below the watchlist
  // floor, by TVL. Never a replacement for a watchlist row: a chosen slug
  // stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const { implied, growthMult, tenureMult, age } = impliedValue(p, snapshot.as_of, model);
    return { p, implied, growthMult, tenureMult, age };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    age_days: s.age,
    implied_value_usd: s.implied,
    growth_multiplier: round4(s.growthMult),
    tenure_multiplier: round4(s.tenureMult),
    watchlist: snapshot.watchlist.includes(s.p.slug),
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

/** A step as one string: its action, then its cost and time, within 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/**
 * How long to hold, from the protocol's age: a young protocol needs a longer
 * qualifying window (90 days at listing, sliding to 30 days after four
 * years); an unknown age holds 75 days.
 */
function holdDaysFor(age: number | null): number {
  const a = age ?? MODEL.unknown_age_days;
  return Math.round(90 - (Math.min(Math.max(a, 0), MODEL.tenure_days) / MODEL.tenure_days) * 60);
}

/**
 * The category's core action. Each entry is a substring of the lowercase
 * category and a template with {name}, {capital} and {chain} filled in; the
 * first match wins, most specific first. Nothing here names a protocol.
 */
const CORE_ACTIONS: Array<[string, string]> = [
  ['liquid staking', 'Stake ${capital} of the chain staking asset through {name} on {chain} and keep the liquid receipt token.'],
  ['liquid restaking', 'Restake ${capital} of the liquid staking receipt through {name} on {chain} and keep the restaking receipt.'],
  ['restaked btc', 'Deposit ${capital} of BTC through {name} on {chain} and hold the restaked receipt.'],
  ['restaking', 'Restake ${capital} of the staking receipt through {name} on {chain} and keep the restaking receipt.'],
  ['staking pool', 'Stake ${capital} of the chain staking asset in the {name} pool on {chain} and keep the receipt.'],
  ['anchor btc', 'Mint ${capital} of the BTC-backed asset through {name} on {chain} and hold it.'],
  ['decentralized btc', 'Deposit ${capital} of BTC through {name} on {chain} and hold the receipt token.'],
  ['lending', 'Supply ${capital} of USDC to {name} on {chain}, borrow a small amount against it, and keep both positions open.'],
  ['cdp manager', 'Open a collateralised debt position of ${capital} on {name} on {chain} and keep it over-collateralised.'],
  ['cdp', 'Lock ${capital} of collateral in {name} on {chain} and mint its stable asset against it.'],
  ['collateral markets', 'Supply ${capital} of collateral to {name} on {chain} and keep the position open.'],
  ['collateral management', 'Deposit ${capital} of collateral with {name} on {chain} and keep the position open.'],
  ['uncollateralized lending', 'Lend ${capital} of USDC through {name} on {chain} and keep the loan open.'],
  ['leveraged farm', 'Open a ${capital} leveraged farming position on {name} on {chain} and watch the health factor weekly.'],
  ['yield aggregator', 'Deposit ${capital} of USDC into the {name} yield vault on {chain} and keep the vault shares.'],
  ['yield', 'Deposit ${capital} of USDC into the {name} yield vault on {chain} and keep the vault shares.'],
  ['dex', 'Provide ${capital} of liquidity to the main pool of {name} on {chain} and keep the position open.'],
  ['canonical bridge', 'Bridge ${capital} of USDC to {chain} through {name} and use the bridged funds in its app.'],
  ['cross chain bridge', 'Bridge ${capital} of USDC to {chain} through {name} and use the bridged funds in its app.'],
  ['bridge', 'Bridge ${capital} of USDC to {chain} through {name} and use the bridged funds in its app.'],
  ['perpetual', 'Deposit ${capital} of USDC as margin on {name} on {chain} and open one small hedged position.'],
  ['derivative', 'Deposit ${capital} of USDC as margin on {name} on {chain} and open one small hedged position.'],
  ['options vault', 'Deposit ${capital} of USDC into the {name} options vault on {chain} and keep the shares.'],
  ['options', 'Deposit ${capital} of USDC as margin on {name} on {chain} and open one small options position.'],
  ['interest rate derivative', 'Open a ${capital} interest-rate position on {name} on {chain} and keep it open.'],
  ['synthetics', 'Mint ${capital} of the synthetic asset on {name} on {chain} and hold it.'],
  ['basis trading', 'Deposit ${capital} of USDC into the {name} basis vault on {chain} and keep the shares.'],
  ['prediction', 'Fund ${capital} and place one market position on {name} on {chain}.'],
  ['risk curator', 'Deposit ${capital} into a {name} curated vault on {chain} and keep the vault shares.'],
  ['onchain capital allocator', 'Deposit ${capital} into a {name} vault on {chain} and keep the shares.'],
  ['rwa', 'Mint ${capital} of the yield-bearing real-world asset on {name} on {chain} and hold it.'],
  ['dual-token stablecoin', 'Mint ${capital} of the stable asset through {name} on {chain} and hold both tokens.'],
  ['algo-stable', 'Mint ${capital} of the algorithmic stable asset through {name} on {chain} and hold it.'],
  ['stablecoin wrapper', 'Wrap ${capital} of the stable asset through {name} on {chain} and hold the wrapped token.'],
  ['stablecoin issuer', 'Mint ${capital} of the stable asset through {name} on {chain} and hold it.'],
  ['insurance', 'Buy ${capital} of cover from {name} on {chain} and keep the policy active.'],
  ['launchpad', 'Join the {name} launch allocation on {chain} with ${capital} and hold the allocation.'],
  ['farm', 'Deposit ${capital} of USDC into the {name} farm on {chain} and keep the position open.'],
  ['indexes', 'Buy ${capital} of the {name} index token on {chain} and hold it.'],
  ['token locker', 'Lock ${capital} of tokens in {name} on {chain} for the longest term you can accept.'],
  ['payments', 'Hold ${capital} in the {name} payments wallet on {chain} and make one real payment a week.'],
  ['privacy', 'Make one ${capital} private transaction through {name} on {chain} each week.'],
  ['ai agent', 'Use the {name} agent on {chain} with ${capital} of working capital and keep the session history.'],
  ['decentralized ai', 'Stake ${capital} to use {name} on {chain} and run one job a week.'],
  ['governance incentives', 'Lock ${capital} for governance voting on {name} on {chain} and vote on every proposal.'],
  ['nft marketplace', 'List or buy one item of about ${capital} on {name} on {chain} and keep the wallet active.'],
  ['otc marketplace', 'Request one ${capital} OTC quote on {name} on {chain} and settle it on-chain.'],
  ['reserve currency', 'Bond ${capital} into {name} on {chain} and hold the reserve token.'],
  ['crypto card', 'Top up the {name} card with ${capital} on {chain} and spend from it weekly.'],
  ['cedefi', 'Deposit ${capital} into the {name} vault on {chain} and keep the shares.'],
  ['chain', 'Bridge ${capital} of USDC to {chain} through its official bridge and make one native transaction a week.'],
];

/** The category's one action, filled in with the protocol's own figures. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  for (const [key, template] of CORE_ACTIONS) {
    if (c.includes(key)) {
      return template
        .replaceAll('{name}', p.name)
        .replaceAll('{capital}', String(capital))
        .replaceAll('{chain}', chain);
    }
  }
  return `Deposit $${capital} of USDC into ${p.name} on ${chain} and keep the position open.`;
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time.
 * Every step is derived from the protocol's own record (category, chains,
 * TVL, age), never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  return [
    {
      text: 'Open a fresh wallet that holds only the money you plan to farm, and write its seed phrase on paper kept offline.',
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: `Move $${capital} of USDC onto ${chain} through a bridge you already trust, and keep enough of the chain's gas token for a month of transactions.`,
      cost: 'about $5 in bridge and gas fees',
      time: '15 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: 'Repeat one qualifying action every week, a deposit, a swap, a vote or a borrow, so the activity shows up in more than one weekly snapshot.',
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Keep the position open for at least ${hold} days: a position that spans several snapshots counts more than one opened and closed in a week.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you touch the position again, open the protocol's own points or rewards page from its official site or docs, and claim only through the link it publishes.`,
      cost: 'free to check, and never pay anyone to claim',
      time: '10 minutes',
    },
    {
      text: 'Write the wallet, the dates and every transaction hash in a farm log, and decide in advance the price or event at which you unwind the position.',
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, with the farm plan included. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    growth_multiplier: row.growth_multiplier,
    tenure_multiplier: row.tenure_multiplier,
    watchlist: row.watchlist,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelParams = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !r.watchlist).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
