import type { ActiveContract, GameState } from './state';

export interface RankInfo {
  name: string;
  level: number;
  min: number;
  next: number | null;
  progress: number;
}

const RANKS: Array<{ name: string; min: number }> = [
  { name: 'Rookie', min: 0 },
  { name: 'Counter Hand', min: 20 },
  { name: 'Backroom Operator', min: 45 },
  { name: 'Money Launderer', min: 75 },
  { name: 'Ghost of the Ledger', min: 110 },
];

export function getRank(reputation: number): RankInfo {
  let idx = 0;
  for (let i = 0; i < RANKS.length; i += 1) {
    if (reputation >= RANKS[i].min) idx = i;
  }
  const current = RANKS[idx];
  const next = RANKS[idx + 1] ?? null;
  const span = next ? next.min - current.min : 1;
  const progress = next ? Math.min(1, Math.max(0, (reputation - current.min) / span)) : 1;
  return {
    name: current.name,
    level: idx + 1,
    min: current.min,
    next: next ? next.min : null,
    progress,
  };
}

/**
 * Speed bonus decays smoothly with elapsed time. Full bonus for the first 35% of the
 * shift, tapering to zero once 85% of the timer has elapsed.
 */
export function calcTimeBonus(contract: ActiveContract): number {
  const ratio = contract.timeLeft / contract.timeLimit;
  const factor = Math.min(1, Math.max(0, (ratio - 0.15) / 0.5));
  return Math.round(contract.timeBonus * factor);
}

export function contractProgress(contract: ActiveContract): { delivered: number; required: number; ratio: number } {
  let delivered = 0;
  let required = 0;
  for (const item of contract.mix) {
    required += item.count;
    delivered += Math.min(item.count, contract.delivered[`${item.currency}:${item.denomination}`] ?? 0);
  }
  return { delivered, required, ratio: required > 0 ? delivered / required : 0 };
}

export function isContractFulfilled(contract: ActiveContract): boolean {
  return contract.mix.every(
    (item) => (contract.delivered[`${item.currency}:${item.denomination}`] ?? 0) >= item.count,
  );
}

export function remainingNeed(contract: ActiveContract): Array<{ currency: ActiveContract['currency']; denomination: number; count: number }> {
  return contract.mix
    .map((item) => ({
      currency: item.currency,
      denomination: item.denomination,
      count: Math.max(0, item.count - (contract.delivered[`${item.currency}:${item.denomination}`] ?? 0)),
    }))
    .filter((item) => item.count > 0);
}

export function applyContractPayout(state: GameState, contract: ActiveContract, bonus: number): number {
  const total = contract.payout + bonus;
  const eco = state.economy;
  eco.bank += total;
  eco.totalEarned += total;
  eco.timeBonusEarned += bonus;
  eco.completed += 1;
  eco.reputation += contract.reputation;
  eco.bestPayout = Math.max(eco.bestPayout, total);
  return total;
}

export function applyContractFailure(state: GameState, penalty = 3): number {
  const eco = state.economy;
  const actual = Math.min(eco.reputation, penalty);
  eco.reputation = Math.max(0, eco.reputation - penalty);
  eco.failed += 1;
  return actual;
}
