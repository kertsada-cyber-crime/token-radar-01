// radar-2's farm plans: one concrete plan per ranked protocol, derived from
// the protocol's own record (category, chains, TVL, age) — never from a
// hand-written list of names.
//
// Every plan has six steps, each with what it costs and how long it takes.
// The verdict is arithmetic, not a slogan: at a deposit the reader picks,
// the expected gain is a stated share of the row's implied value, minus the
// gas the plan burns, divided by the hours it takes. FARM beats a $25/hour
// hurdle; MARGINAL still clears its costs; SKIP does not. The share is an
// assumption the Method tab states in full — the model never claims a
// protocol will pay, only what the arithmetic says if it does.

import type { BoardRow, ScoredRow, SnapshotProtocol } from './model.ts';

/** One farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** The economics of farming one row at one deposit. */
export interface FarmEconomics {
  capital_usd: number;
  gas_usd: number;
  hours: number;
  expected_gain_usd: number;
  net_usd: number;
  net_per_hour_usd: number;
  verdict: 'FARM' | 'MARGINAL' | 'SKIP';
}

/** A farmer's assumed share of a launch's implied value at a $5,000 deposit,
 *  scaled with the square root of the deposit (diminishing returns: a bigger
 *  position buys a bigger slice, not a proportional one). 0.0005%: a launch
 *  allocates a few per cent of itself to its farmers, and one farmer takes a
 *  ten-thousandth of that pool. */
export const FARM_SHARE_AT_5K = 0.000005;
/** The deposit the board's verdicts are computed at. */
export const DEFAULT_DEPOSIT_USD = 5000;
/** The hourly wage a farm must beat to earn FARM. */
export const HURDLE_USD_PER_HOUR = 25;
/** Gas for one qualifying action, and for setting the position up. */
const GAS_WEEKLY_USD = 2;
const GAS_SETUP_USD = 6;

/** The first chain a protocol names, or a neutral phrase. */
export function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The capital one farm position needs, from the protocol's own TVL. */
export function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer
 *  qualifying window, so the activity is counted in more than one snapshot. */
export function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one action, in words a farmer can follow. */
export function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return `Lend $${capital} of USDC on ${name} on ${chain} and leave the loan open.`;
  }
  if (c.includes('dex') || c.includes('leveraged farm')) {
    return `Add $${capital} of liquidity to ${name}'s deepest pool on ${chain} and leave it in.`;
  }
  if (c.includes('yield') || c.includes('vault') || c.includes('curator') || c.includes('allocator')) {
    return `Put $${capital} into a ${name} vault on ${chain} and hold the shares.`;
  }
  if (c.includes('bridge')) {
    return `Move $${capital} of USDC onto ${chain} through ${name} and put the bridged funds to work in its app.`;
  }
  if (c.includes('staking') || c.includes('restak')) {
    return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token.`;
  }
  if (c.includes('perpetual') || c.includes('derivative')) {
    return `Post $${capital} of USDC as margin on ${name} and open one small hedged trade.`;
  }
  if (c.includes('prediction')) {
    return `Fund ${name} with $${capital} and take one market position.`;
  }
  if (c.includes('stable')) {
    return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  }
  if (c.includes('rwa')) {
    return `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it.`;
  }
  if (c.includes('insurance')) {
    return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy live.`;
  }
  if (c.includes('risk')) {
    return `Deposit $${capital} into a ${name} risk vault on ${chain} and keep the position.`;
  }
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** A step as one string: its action, then its cost and time. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** A protocol's six-step farm plan, from its own record. */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  return [
    {
      text: 'Open a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline on paper.',
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and about $${GAS_SETUP_USD} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: 'Do one qualifying action each week — a deposit, a borrow, a swap or a vote — so the wallet stays active.',
      cost: `about $${GAS_WEEKLY_USD} of gas a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: 'Before you withdraw, open the protocol’s own points or rewards page and claim only from the link it publishes.',
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: 'Write the wallet, the dates and every transaction in a farm log, so you can repeat the position or unwind it cleanly.',
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The economics of farming one scored row at one deposit and one hurdle. */
export function farmEconomics(implied: number, age: number | null, deposit: number, hurdle: number): FarmEconomics {
  const hold = holdDaysFor(age);
  const weeks = Math.max(1, Math.ceil(hold / 7));
  const gas = GAS_SETUP_USD + weeks * GAS_WEEKLY_USD + GAS_SETUP_USD;
  const hours = Math.round((0.25 + 0.25 + (weeks * 10) / 60 + 0.17 + 0.08) * 100) / 100;
  const gain = Math.round(implied * FARM_SHARE_AT_5K * Math.sqrt(deposit / DEFAULT_DEPOSIT_USD));
  const net = gain - gas;
  const netPerHour = Math.round((net / hours) * 100) / 100;
  const verdict: FarmEconomics['verdict'] = netPerHour >= hurdle ? 'FARM' : net >= 0 ? 'MARGINAL' : 'SKIP';
  return {
    capital_usd: deposit,
    gas_usd: gas,
    hours,
    expected_gain_usd: gain,
    net_usd: net,
    net_per_hour_usd: netPerHour,
    verdict,
  };
}

/** A scored row's farm plan and its economics at the board's default deposit. */
export function farmForRow(s: ScoredRow): { farm: BoardRow['farm']; farm_steps: string[] } {
  const steps = farmSteps(s.p, s.age).map(stepText);
  const e = farmEconomics(s.implied, s.age, DEFAULT_DEPOSIT_USD, HURDLE_USD_PER_HOUR);
  return {
    farm: {
      capital_usd: e.capital_usd,
      gas_usd: e.gas_usd,
      hours: e.hours,
      expected_gain_usd: e.expected_gain_usd,
      net_usd: e.net_usd,
      net_per_hour_usd: e.net_per_hour_usd,
      verdict: e.verdict,
    },
    farm_steps: steps,
  };
}
