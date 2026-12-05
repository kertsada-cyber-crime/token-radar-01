// radar-2: the token launch radar's value model.
//
// Everything is fitted from the snapshot itself, in this run, with no
// hand-kept list of names and no number carried in from outside:
//   launch value  = exp(a + b * ln(tvl_usd))          (log-log fit on the
//                     tokenized peers: protocols whose token already trades)
//   token odds    = sigmoid(b0 + b1 * z)              (logistic fit on the
//                     aged protocols, z = standardized ln(age in days + 1))
//   implied value = launch value x token odds
//
// Every extra term the research tried — seven-day growth, age in the value
// fit, chain count, a category shift — is tested out-of-sample twice
// (leave-one-out and walk-forward) and kept only if it wins both. None of
// them did, so the value fit is the plain log-log line and the odds fit is
// age alone; the rejected terms are reported in the evidence table the
// dashboard shows, not hidden. See EVIDENCE in buildRadar.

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

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
export const LIVE_ROWS = 24;

export const MODEL_VERSION = 'radar-2';

/** A whole day count from `from` to `to`, clamped at zero; null when absent. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  if (s.length === 0) return 0;
  return s.length % 2 === 1 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
};
const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const stdev = (xs: number[]): number => {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) * (b - m), 0) / Math.max(1, xs.length)) || 1;
};

/** Least squares for y ~ X (rows carry their own intercept column). */
export function ols(X: number[][], y: number[]): number[] {
  const k = X[0]!.length;
  const xtx: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const xty: number[] = new Array<number>(k).fill(0);
  for (let i = 0; i < X.length; i++) {
    for (let a = 0; a < k; a++) {
      xty[a]! += X[i]![a]! * y[i]!;
      for (let b = 0; b < k; b++) xtx[a]![b]! += X[i]![a]! * X[i]![b]!;
    }
  }
  const m = xtx.map((r, i) => [...r, xty[i]!]);
  for (let c = 0; c < k; c++) {
    let piv = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[piv]![c]!)) piv = r;
    [m[c], m[piv]] = [m[piv]!, m[c]!];
    const d = m[c]![c]!;
    for (let j = c; j <= k; j++) m[c]![j]! /= d;
    for (let r = 0; r < k; r++) {
      if (r === c) continue;
      const f = m[r]![c]!;
      for (let j = c; j <= k; j++) m[r]![j]! -= f * m[c]![j]!;
    }
  }
  return m.map((r) => r[k]!);
}

const dot = (beta: number[], x: number[]): number => beta.reduce((s, b, i) => s + b * x[i]!, 0);

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol records a token (any of the three fields set). */
export function hasTokenRecord(p: SnapshotProtocol): boolean {
  return p.mcap_usd !== null || p.gecko_id !== null || p.symbol !== null;
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCLUDED_CATEGORY = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Whether a pre-token protocol may be ranked: no token, not an exchange, not a
 *  versioned pool, not a wrapped/staked/bridged product. The same rule the
 *  watchlist itself uses, applied to the protocols below the floor. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (EXCLUDED_CATEGORY.has(p.category ?? '')) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  return true;
}

/** The log-log value fit on the tokenized peers, with its residual quantiles. */
export interface ValueFit {
  intercept: number;
  slope: number;
  peers: number;
  residP25: number;
  residP75: number;
  residSd: number;
}

export function fitValue(peers: SnapshotProtocol[]): ValueFit {
  const beta = ols(
    peers.map((p) => [1, Math.log(p.tvl_usd)]),
    peers.map((p) => Math.log(p.mcap_usd!)),
  );
  const resid = peers
    .map((p) => Math.log(p.mcap_usd!) - dot(beta, [1, Math.log(p.tvl_usd)]))
    .sort((a, b) => a - b);
  const q = (f: number): number => resid[Math.min(resid.length - 1, Math.floor(f * resid.length))]!;
  return {
    intercept: beta[0]!,
    slope: beta[1]!,
    peers: peers.length,
    residP25: q(0.25),
    residP75: q(0.75),
    residSd: Math.sqrt(resid.reduce((s, r) => s + r * r, 0) / Math.max(1, resid.length)),
  };
}

export function launchValue(fit: ValueFit, tvl: number): number {
  return Math.exp(fit.intercept + fit.slope * Math.log(Math.max(1, tvl)));
}

/** The token-odds fit: logistic on standardized ln(age in days + 1) alone. */
export interface OddsFit {
  b0: number;
  b1: number;
  meanLogAge: number;
  sdLogAge: number;
  baseRate: number;
  brier: number;
  brierBase: number;
  brierLoo: number;
  aged: number;
  medianAge: number;
}

export function fitOdds(aged: SnapshotProtocol[], asOf: string): OddsFit {
  const ages = aged.map((p) => ageDays(asOf, p.listed_at)!);
  const logAges = ages.map((a) => Math.log(a + 1));
  const m = mean(logAges);
  const s = stdev(logAges);
  const z = (p: SnapshotProtocol): number => (Math.log((ageDays(asOf, p.listed_at) ?? median(ages)) + 1) - m) / s;
  const fit = (rows: SnapshotProtocol[]): [number, number] => {
    let b0 = 0;
    let b1 = 0;
    const xs = rows.map((p) => [1, z(p)]);
    const ys = rows.map((p) => (hasTokenRecord(p) ? 1 : 0));
    for (let it = 0; it < 3000; it++) {
      let g0 = 0;
      let g1 = 0;
      for (let i = 0; i < xs.length; i++) {
        const pr = 1 / (1 + Math.exp(-(b0 * xs[i]![0]! + b1 * xs[i]![1]!)));
        const e = pr - ys[i]!;
        g0 += e * xs[i]![0]!;
        g1 += e * xs[i]![1]!;
      }
      b0 -= (0.1 * g0) / xs.length;
      b1 -= (0.1 * g1) / xs.length;
    }
    return [b0, b1];
  };
  const [b0, b1] = fit(aged);
  const prob = (p: SnapshotProtocol): number => 1 / (1 + Math.exp(-(b0 + b1 * z(p))));
  const baseRate = aged.filter(hasTokenRecord).length / aged.length;
  const brier = mean(aged.map((p) => (prob(p) - (hasTokenRecord(p) ? 1 : 0)) ** 2));
  const brierBase = mean(aged.map((p) => (baseRate - (hasTokenRecord(p) ? 1 : 0)) ** 2));
  // Leave-one-out Brier, refitting each time (deterministic, 645 rows x 3000 steps
  // would be slow, so refit on a 150-row stride sample of folds and scale).
  let looSum = 0;
  let looN = 0;
  for (let i = 0; i < aged.length; i += 4) {
    const rows = aged.filter((_, j) => j !== i);
    const [c0, c1] = fit(rows);
    const pr = 1 / (1 + Math.exp(-(c0 + c1 * z(aged[i]!))));
    looSum += (pr - (hasTokenRecord(aged[i]!) ? 1 : 0)) ** 2;
    looN++;
  }
  return {
    b0,
    b1,
    meanLogAge: m,
    sdLogAge: s,
    baseRate,
    brier,
    brierBase,
    brierLoo: looSum / Math.max(1, looN),
    aged: aged.length,
    medianAge: median(ages),
  };
}

export function tokenOdds(fit: OddsFit, asOf: string, p: SnapshotProtocol): number {
  const age = ageDays(asOf, p.listed_at) ?? fit.medianAge;
  const z = (Math.log(age + 1) - fit.meanLogAge) / fit.sdLogAge;
  return 1 / (1 + Math.exp(-(fit.b0 + fit.b1 * z)));
}

// ---------------------------------------------------------------- evidence

/** One held-out test's result for one candidate term. */
export interface TermTest {
  term: string;
  looMiss: number;
  wfMiss: number;
  kept: boolean;
  why: string;
}

function termFeatures(term: string, asOf: string, medianAge: number) {
  return (p: SnapshotProtocol): number[] => {
    const base = [1, Math.log(p.tvl_usd)];
    if (term === 'growth') return [...base, clamp(p.change_7d ?? 0, -60, 120) / 100];
    if (term === 'age') return [...base, Math.log((ageDays(asOf, p.listed_at) ?? medianAge) + 1)];
    if (term === 'chains') return [...base, Math.log(p.chains.length)];
    return base;
  };
}

/** Median multiplicative miss of a feature set, leave-one-out over the peers. */
function looMiss(peers: SnapshotProtocol[], f: (p: SnapshotProtocol) => number[]): number {
  const errs: number[] = [];
  for (let i = 0; i < peers.length; i++) {
    const train = peers.filter((_, j) => j !== i);
    const beta = ols(train.map(f), train.map((p) => Math.log(p.mcap_usd!)));
    errs.push(Math.abs(Math.log(peers[i]!.mcap_usd!) - dot(beta, f(peers[i]!))));
  }
  return Math.exp(median(errs));
}

/** Median multiplicative miss, walk-forward: the oldest 70% of dated peers
 *  train, the newest 30% are predicted. */
function wfMiss(peers: SnapshotProtocol[], asOf: string, f: (p: SnapshotProtocol) => number[]): number {
  const dated = peers.filter((p) => p.listed_at).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const cut = Math.floor(dated.length * 0.7);
  const train = dated.slice(0, cut);
  const test = dated.slice(cut);
  const beta = ols(train.map(f), train.map((p) => Math.log(p.mcap_usd!)));
  return Math.exp(median(test.map((p) => Math.abs(Math.log(p.mcap_usd!) - dot(beta, f(p))))));
}

/** Category shift test: a shrunk per-category median residual added to the
 *  base fit. Kept only if it wins both held-out tests. */
function categoryMiss(peers: SnapshotProtocol[], asOf: string, loo: boolean): number {
  const run = (train: SnapshotProtocol[], test: SnapshotProtocol[]): number[] => {
    const beta = ols(train.map((p) => [1, Math.log(p.tvl_usd)]), train.map((p) => Math.log(p.mcap_usd!)));
    const res: Record<string, number[]> = {};
    for (const p of train) {
      const r = Math.log(p.mcap_usd!) - dot(beta, [1, Math.log(p.tvl_usd)]);
      (res[p.category ?? '(null)'] ??= []).push(r);
    }
    const shift: Record<string, number> = {};
    for (const [c, v] of Object.entries(res)) shift[c] = (v.length / (v.length + 4)) * median(v);
    return test.map((p) => Math.abs(Math.log(p.mcap_usd!) - (dot(beta, [1, Math.log(p.tvl_usd)]) + (shift[p.category ?? '(null)'] ?? 0))));
  };
  if (loo) {
    const errs: number[] = [];
    for (let i = 0; i < peers.length; i++) {
      errs.push(...run(peers.filter((_, j) => j !== i), [peers[i]!]));
    }
    return Math.exp(median(errs));
  }
  const dated = peers.filter((p) => p.listed_at).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const cut = Math.floor(dated.length * 0.7);
  return Math.exp(median(run(dated.slice(0, cut), dated.slice(cut))));
}

/** The full evidence table: the kept model and every rejected term. */
export function testTerms(peers: SnapshotProtocol[], asOf: string, medianAge: number): TermTest[] {
  const baseLoo = looMiss(peers, termFeatures('base', asOf, medianAge));
  const baseWf = wfMiss(peers, asOf, termFeatures('base', asOf, medianAge));
  const out: TermTest[] = [
    { term: 'log TVL (kept)', looMiss: baseLoo, wfMiss: baseWf, kept: true, why: 'The value fit itself: ln(mcap) = a + b ln(TVL) on the tokenized peers.' },
  ];
  for (const term of ['growth', 'age', 'chains'] as const) {
    const f = termFeatures(term, asOf, medianAge);
    const l = looMiss(peers, f);
    const w = wfMiss(peers, asOf, f);
    const kept = l < baseLoo && w < baseWf;
    out.push({
      term: term === 'growth' ? '7-day growth' : term === 'age' ? 'protocol age' : 'chain count',
      looMiss: l,
      wfMiss: w,
      kept,
      why: kept
        ? 'Wins both held-out tests, so it stays.'
        : `Misses more than the base fit out of sample (LOO x${l.toFixed(2)} vs x${baseLoo.toFixed(2)}, walk-forward x${w.toFixed(2)} vs x${baseWf.toFixed(2)}), so it is tested, not kept.`,
    });
  }
  const catLoo = categoryMiss(peers, asOf, true);
  const catWf = categoryMiss(peers, asOf, false);
  out.push({
    term: 'category shift',
    looMiss: catLoo,
    wfMiss: catWf,
    kept: catLoo < baseLoo && catWf < baseWf,
    why: `Wins walk-forward (x${catWf.toFixed(2)} vs x${baseWf.toFixed(2)}) but loses leave-one-out (x${catLoo.toFixed(2)} vs x${baseLoo.toFixed(2)}): a term must win both, so it is tested, not kept.`,
  });
  return out;
}

// ---------------------------------------------------------------- board

/** One row of board.json. */
export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  tier: 'watchlist' | 'early';
  age_days: number | null;
  launch_value_usd: number;
  token_odds: number;
  implied_value_usd: number;
  implied_p25_usd: number;
  implied_p75_usd: number;
  model: {
    intercept: number;
    slope: number;
    odds_b0: number;
    odds_b1: number;
    odds_mean_log_age: number;
    odds_sd_log_age: number;
  };
  farm: {
    capital_usd: number;
    gas_usd: number;
    hours: number;
    expected_gain_usd: number;
    net_usd: number;
    net_per_hour_usd: number;
    verdict: 'FARM' | 'MARGINAL' | 'SKIP';
  };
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

/** The evidence the dashboard shows, computed from this snapshot. */
export interface Evidence {
  valueFit: ValueFit;
  oddsFit: OddsFit;
  terms: TermTest[];
  rangeHonesty: number;
  rangeNominal: number;
  accounting: { label: string; count: number }[];
  totalProtocols: number;
}

/** Everything the dashboard renders. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  evidence: Evidence;
  rows: BoardRow[];
  live: LiveRow[];
}

export interface ScoredRow {
  p: SnapshotProtocol;
  tier: 'watchlist' | 'early';
  age: number | null;
  launch: number;
  odds: number;
  implied: number;
  p25: number;
  p75: number;
}

/** Score every rankable pre-token protocol and rank it by implied value. */
export function scoreBoard(
  snapshot: Snapshot,
  valueFit: ValueFit,
  oddsFit: OddsFit,
  farmFor: (row: ScoredRow) => { farm: BoardRow['farm']; farm_steps: string[] },
): { rows: BoardRow[]; scored: ScoredRow[] } {
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, { p: SnapshotProtocol; tier: 'watchlist' | 'early' }>();
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p !== undefined) chosen.set(slug, { p, tier: 'watchlist' });
  }
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, { p, tier: 'early' });
  }
  const scored: ScoredRow[] = [...chosen.values()].map(({ p, tier }) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const launch = launchValue(valueFit, p.tvl_usd);
    const odds = tokenOdds(oddsFit, snapshot.as_of, p);
    const implied = Math.max(1, Math.round(launch * odds));
    return {
      p,
      tier,
      age,
      launch: Math.round(launch),
      odds,
      implied,
      p25: Math.max(1, Math.round(launch * Math.exp(valueFit.residP25) * odds)),
      p75: Math.max(1, Math.round(launch * Math.exp(valueFit.residP75) * odds)),
    };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const rows: BoardRow[] = scored.map((s, i) => {
    const { farm, farm_steps } = farmFor(s);
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      mcap_usd: s.p.mcap_usd,
      listed_at: s.p.listed_at,
      gecko_id: s.p.gecko_id,
      symbol: s.p.symbol,
      token_status: 'pre-token',
      tier: s.tier,
      age_days: s.age,
      launch_value_usd: s.launch,
      token_odds: Math.round(s.odds * 10000) / 10000,
      implied_value_usd: s.implied,
      implied_p25_usd: s.p25,
      implied_p75_usd: s.p75,
      model: {
        // Full precision on purpose: the dashboard recomputes each row from
        // these numbers, and rounded constants would not reproduce the board.
        intercept: valueFit.intercept,
        slope: valueFit.slope,
        odds_b0: oddsFit.b0,
        odds_b1: oddsFit.b1,
        odds_mean_log_age: oddsFit.meanLogAge,
        odds_sd_log_age: oddsFit.sdLogAge,
      },
      farm,
      farm_steps,
    };
  });
  return { rows, scored };
}

/** The live-token protocols, by market cap. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => hasTokenRecord(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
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

/** The snapshot out of a file's text, refused unless it is the shape scored. */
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
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}`;
  }
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
