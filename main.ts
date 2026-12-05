// radar-2: the token launch radar's entry point (Node 22, standard library only).
//
// Reads the sealed snapshot from /input/snapshot.json (or --input <file|dir>),
// fits the value model and the token odds from the snapshot itself, scores
// every rankable pre-token protocol, writes the ranked board to
// /output/board.json, writes the dashboard's data beside the page, copies
// dashboard/ and screenshots/ to /output, and writes /output/dossier.json
// with the vendored make.fun library.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MODEL_VERSION,
  ageDays,
  boardIssue,
  dataScript,
  fitOdds,
  fitValue,
  hasTokenRecord,
  isPreToken,
  isRankable,
  liveRows,
  parseSnapshot,
  scoreBoard,
  testTerms,
  type BoardRow,
  type Evidence,
  type RadarData,
  type Snapshot,
} from './lib/model.ts';
import { farmForRow } from './lib/farm.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's own caps (reference/gate.json): the text cap shapes the bytes, the rest refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** --name <value> out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));

/** The evidence the dashboard shows, all computed from this snapshot. */
function buildEvidence(snapshot: Snapshot): Evidence {
  const peers = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const valueFit = fitValue(peers);
  const aged = snapshot.protocols.filter((p) => p.listed_at !== null && p.tvl_usd > 0);
  const oddsFit = fitOdds(aged, snapshot.as_of);
  const terms = testTerms(peers, snapshot.as_of, oddsFit.medianAge);
  // Range honesty: how many tokenized peers fall inside the fit's own P25-P75 band.
  const inside = peers.filter((p) => {
    const launch = Math.exp(valueFit.intercept + valueFit.slope * Math.log(p.tvl_usd));
    const lo = launch * Math.exp(valueFit.residP25);
    const hi = launch * Math.exp(valueFit.residP75);
    return p.mcap_usd! >= lo && p.mcap_usd! <= hi;
  }).length;
  const board = scoreBoard(snapshot, valueFit, oddsFit, farmForRow).rows;
  const ranked = new Set(board.map((r) => r.slug));
  const live = liveRows(snapshot);
  const liveSlugs = new Set(live.map((r) => r.slug));
  const tokenizedRest = snapshot.protocols.filter((p) => hasTokenRecord(p) && !liveSlugs.has(p.slug)).length;
  const excludedPreToken = snapshot.protocols.filter((p) => isPreToken(p) && !ranked.has(p.slug)).length;
  const accounting = [
    { label: 'Ranked watchlist', count: board.filter((r) => r.tier === 'watchlist').length },
    { label: 'Ranked early (below floor)', count: board.filter((r) => r.tier === 'early').length },
    { label: 'Live token view', count: live.length },
    { label: 'Token recorded, not in live view', count: tokenizedRest },
    { label: 'Pre-token, set aside (CEX / versioned / wrapped / staked / bridge)', count: excludedPreToken },
  ];
  return {
    valueFit,
    oddsFit,
    terms,
    rangeHonesty: inside / Math.max(1, peers.length),
    rangeNominal: 0.5,
    accounting,
    totalProtocols: snapshot.protocols.length,
  };
}

const evidence = buildEvidence(snapshot);
const { rows } = scoreBoard(snapshot, evidence.valueFit, evidence.oddsFit, farmForRow);
const live = liveRows(snapshot);
const issue = boardIssue(rows, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

const radar: RadarData = {
  as_of: snapshot.as_of,
  source: snapshot.source,
  floor_usd: snapshot.floor_usd,
  model_version: MODEL_VERSION,
  watchlist_size: snapshot.watchlist.length,
  board_size: rows.length,
  early_size: rows.filter((r: BoardRow) => r.tier === 'early').length,
  live_size: live.length,
  evidence,
  rows,
  live,
};

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

const accounted = evidence.accounting.reduce((n, g) => n + g.count, 0);
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${rows.length} rows scored (${radar.early_size} early, ${live.length} live set aside), accounting ${accounted}/${snapshot.protocols.length}\n` +
    `token radar: value fit ln(mcap) = ${evidence.valueFit.intercept.toFixed(3)} + ${evidence.valueFit.slope.toFixed(3)} ln(TVL) on ${evidence.valueFit.peers} peers; odds Brier ${evidence.oddsFit.brier.toFixed(3)} vs base ${evidence.oddsFit.brierBase.toFixed(3)}\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')}, ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
);
