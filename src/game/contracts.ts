import {
  CURRENCY_META,
  emit,
  findFreeSpot,
  countFreeSpots,
  makeId,
  mixKey,
  type ActiveContract,
  type BanknoteBundle,
  type BundleSeed,
  type CashBag,
  type ContractMixItem,
  type ContractOffer,
  type Currency,
  type GameState,
} from './state';
import { applyContractFailure, remainingNeed } from './economy';

interface ContractTemplate {
  id: string;
  title: string;
  client: string;
  flavor: string;
  currency: Currency;
  mix: Array<[number, number]>;
  payout: number;
  timeBonus: number;
  timeLimit: number;
  reputation: number;
  tier: number;
}

const TEMPLATES: ContractTemplate[] = [
  {
    id: 'harbor-float',
    title: 'Weekend Float',
    client: 'Harbor Grill',
    flavor: 'Greasy till cash. Make it look like it came straight from the mint.',
    currency: 'USD',
    mix: [[100, 50]],
    payout: 480,
    timeBonus: 150,
    timeLimit: 300,
    reputation: 5,
    tier: 1,
  },
  {
    id: 'cafe-nord',
    title: 'Midnight Espresso',
    client: 'Café Nord',
    flavor: 'Fifty crisp fifties for the morning float. No dye, no drama.',
    currency: 'EUR',
    mix: [[50, 50]],
    payout: 540,
    timeBonus: 160,
    timeLimit: 300,
    reputation: 6,
    tier: 1,
  },
  {
    id: 'praga-kiosk',
    title: 'Vistula Handoff',
    client: 'Praga Kiosk',
    flavor: 'A hundred-złoty brick for the night courier. Keep the straps tight.',
    currency: 'PLN',
    mix: [[100, 50]],
    payout: 600,
    timeBonus: 180,
    timeLimit: 300,
    reputation: 6,
    tier: 1,
  },
  {
    id: 'midtown-cabs',
    title: 'Cab Stand Roll',
    client: 'Midtown Cabs',
    flavor: 'Two denominations, one drop. The dispatcher hates waiting.',
    currency: 'USD',
    mix: [
      [100, 50],
      [50, 25],
    ],
    payout: 980,
    timeBonus: 260,
    timeLimit: 360,
    reputation: 9,
    tier: 2,
  },
  {
    id: 'euro-exchange',
    title: 'Exchange Window',
    client: 'Banque Lumen',
    flavor: 'Mixed euro brick. The UV lamp is your best friend on this one.',
    currency: 'EUR',
    mix: [
      [100, 25],
      [50, 50],
    ],
    payout: 1180,
    timeBonus: 300,
    timeLimit: 360,
    reputation: 10,
    tier: 2,
  },
  {
    id: 'warsaw-night',
    title: 'Night Market Drop',
    client: 'Stare Miasto Group',
    flavor: 'High-denomination złoty, cleaned and strapped for the vault run.',
    currency: 'PLN',
    mix: [
      [200, 25],
      [100, 50],
    ],
    payout: 1320,
    timeBonus: 320,
    timeLimit: 360,
    reputation: 11,
    tier: 2,
  },
  {
    id: 'atlantic-split',
    title: 'Two-Currency Rush',
    client: 'Atlantic Freight',
    flavor: 'Dollars and euros in the same tube. Sort carefully, count twice.',
    currency: 'USD',
    mix: [
      [100, 50],
      [50, 25],
    ],
    payout: 1780,
    timeBonus: 450,
    timeLimit: 420,
    reputation: 14,
    tier: 3,
  },
  {
    id: 'continental',
    title: 'Continental Cleanup',
    client: 'Meridian Desk',
    flavor: 'The big one: euro hundreds and złoty hundreds, spotless and banded.',
    currency: 'EUR',
    mix: [
      [100, 50],
      [50, 25],
    ],
    payout: 1900,
    timeBonus: 480,
    timeLimit: 420,
    reputation: 15,
    tier: 3,
  },
];

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

export function hashString(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createContract(ordinal: number): ContractOffer {
  const template = TEMPLATES[((ordinal % TEMPLATES.length) + TEMPLATES.length) % TEMPLATES.length];
  const cycle = Math.floor(ordinal / TEMPLATES.length);
  const mix: ContractMixItem[] = template.mix.map(([denomination, baseCount], i) => ({
    currency: template.currency,
    denomination,
    count: baseCount + (i === 0 ? cycle * 25 : 0),
  }));
  const rewardScale = 1 + cycle * 0.22;
  const title = cycle > 0 ? `${template.title} ${ROMAN[Math.min(cycle, ROMAN.length - 1)]}` : template.title;
  return {
    id: `job-${ordinal}`,
    ordinal,
    templateId: template.id,
    title,
    client: template.client,
    flavor: template.flavor,
    currency: template.currency,
    mix,
    payout: Math.round(template.payout * rewardScale),
    timeBonus: Math.round(template.timeBonus * (1 + cycle * 0.15)),
    timeLimit: template.timeLimit + cycle * 15,
    reputation: template.reputation + cycle,
    tier: template.tier,
  };
}

export function upcomingOffers(state: GameState, count = 2): ContractOffer[] {
  const base = state.contractOrdinal + 1;
  return Array.from({ length: count }, (_, i) => createContract(base + i));
}

function splitValidTotal(total: number, rng: () => number): number[] {
  const chunks: number[] = [];
  let remaining = total;
  while (remaining > 0) {
    if (remaining <= 25) {
      chunks.push(remaining);
      break;
    }
    const options = [25, 20, 15].filter((n) => remaining - n >= 5);
    const pick = options[Math.floor(rng() * options.length)] ?? 20;
    chunks.push(pick);
    remaining -= pick;
  }
  return chunks;
}

function buildSeeds(contract: ContractOffer, remaining: ContractMixItem[], ordinal: number, resupply: boolean): BundleSeed[] {
  const rng = mulberry32(hashString(`${contract.id}:${ordinal}:${resupply ? 'resupply' : 'initial'}:${remaining.map((r) => r.count).join('-')}`));
  const seeds: BundleSeed[] = [];
  const extra = resupply ? 15 : 10 + contract.tier * 5;
  const dirtyChance = 0.42 + contract.tier * 0.04;

  for (const item of remaining) {
    if (item.count <= 0) continue;
    const totalValid = item.count + extra;
    const chunks = splitValidTotal(totalValid, rng);
    chunks.forEach((count, i) => {
      let condition: BundleSeed['condition'] = 'clean';
      if (i === 1) condition = 'dirty';
      else if (i > 1 && rng() < dirtyChance) condition = 'dirty';
      seeds.push({ currency: item.currency, denomination: item.denomination, count, condition });
    });
  }

  // Contaminants: one counterfeit bundle and one dye-stained bundle, plus an extra fake on tier 3.
  const hazardDenom = remaining[0]?.denomination ?? contract.mix[0].denomination;
  const hazardCurrency = remaining[0]?.currency ?? contract.currency;
  seeds.push({ currency: hazardCurrency, denomination: hazardDenom, count: 5, condition: 'counterfeit' });
  seeds.push({ currency: hazardCurrency, denomination: hazardDenom, count: 5, condition: 'marked' });
  if (contract.tier >= 3) {
    seeds.push({ currency: hazardCurrency, denomination: hazardDenom, count: 5, condition: 'counterfeit' });
  }

  // Merge same-type bundles when there are too many to fit three tidy bags.
  const mergePass = (limit: number, maxCount: number) => {
    let merged = true;
    while (merged && seeds.length > limit) {
      merged = false;
      outer: for (let i = 0; i < seeds.length; i += 1) {
        for (let j = i + 1; j < seeds.length; j += 1) {
          const a = seeds[i];
          const b = seeds[j];
          if (
            a.currency === b.currency &&
            a.denomination === b.denomination &&
            a.condition === b.condition &&
            a.count + b.count <= maxCount
          ) {
            a.count += b.count;
            seeds.splice(j, 1);
            merged = true;
            break outer;
          }
        }
      }
    }
  };
  mergePass(12, 50);
  mergePass(12, 100);

  // Deterministic shuffle so bags feel varied but reproducible.
  for (let i = seeds.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [seeds[i], seeds[j]] = [seeds[j], seeds[i]];
  }
  return seeds;
}

function spawnSupplyBags(state: GameState, contract: ContractOffer, remaining: ContractMixItem[], resupply: boolean): void {
  state.bags = [];
  const seeds = buildSeeds(contract, remaining, contract.ordinal, resupply);
  const bagCount = 3;
  const bags: BundleSeed[][] = Array.from({ length: bagCount }, () => []);
  // Snake distribution keeps bag sizes balanced (3-4 bundles each).
  seeds.forEach((seed, i) => {
    const row = Math.floor(i / bagCount);
    const col = i % bagCount;
    const bagIndex = row % 2 === 0 ? col : bagCount - 1 - col;
    bags[bagIndex].push(seed);
  });
  bags.forEach((contents, slot) => {
    if (contents.length === 0) return;
    const bag: CashBag = { id: makeId(state, 'bag'), slot, contents };
    state.bags.push(bag);
  });
}

function clearTableForNewContract(state: GameState): void {
  state.bundles = state.bundles.filter((b) => b.place.zone === 'hand');
  state.loose = state.loose.filter((l) => l.place.zone === 'hand');
  for (const slot of state.slots) slot.count = 0;
  state.bags = [];
  const held = state.held;
  if (held?.kind === 'bundle' && !state.bundles.some((b) => b.id === held.id)) state.held = null;
  if (held?.kind === 'loose' && !state.loose.some((l) => l.stackId === held.stackId)) state.held = null;
}

export function startContract(state: GameState, ordinal: number): void {
  clearTableForNewContract(state);
  const offer = createContract(ordinal);
  const contract: ActiveContract = {
    ...offer,
    timeLeft: offer.timeLimit,
    delivered: {},
  };
  state.contract = contract;
  state.contractOrdinal = ordinal;
  state.phase = 'active';
  state.phaseTimer = 0;
  state.boardDirty = true;
  spawnSupplyBags(state, contract, contract.mix, false);
  emit(state, {
    type: 'toast',
    text: `New contract: ${contract.title} · ${contract.client}`,
    tone: 'info',
  });
  emit(state, { type: 'sfx', name: 'click' });
}

export function initializeGame(state: GameState): void {
  startContract(state, 0);
}

export function startNextContract(state: GameState): void {
  startContract(state, state.contractOrdinal + 1);
}

export function tickContract(state: GameState, dt: number): void {
  if (state.phase === 'active' && state.contract) {
    const c = state.contract;
    c.timeLeft = Math.max(0, c.timeLeft - dt);
    if (c.timeLeft <= 0) {
      const penalty = applyContractFailure(state, 3);
      state.phase = 'failed';
      state.phaseTimer = 3.4;
      state.boardDirty = true;
      emit(state, { type: 'contract-failed', title: c.title, penalty });
      emit(state, { type: 'sfx', name: 'fail' });
      emit(state, { type: 'toast', text: `Contract expired: ${c.title} · reputation -${penalty}`, tone: 'bad' });
    }
  } else if (state.phase === 'completed' || state.phase === 'failed') {
    state.phaseTimer = Math.max(0, state.phaseTimer - dt);
    if (state.phaseTimer <= 0 && !state.job) {
      startNextContract(state);
    }
  }
}

export function openBag(state: GameState, bagId: string): { ok: boolean; message: string } {
  const bag = state.bags.find((b) => b.id === bagId);
  if (!bag) return { ok: false, message: 'That bag is already gone.' };
  if (countFreeSpots(state, 'staging') < bag.contents.length) {
    return { ok: false, message: `Intake mat needs ${bag.contents.length} free spots — clear some bundles first.` };
  }
  for (const seed of bag.contents) {
    const spot = findFreeSpot(state, 'staging');
    if (spot === null) break;
    const bundle: BanknoteBundle = {
      id: makeId(state, 'bnd'),
      currency: seed.currency,
      denomination: seed.denomination,
      count: seed.count,
      condition: seed.condition,
      banded: false,
      inspected: state.uvOn,
      flagged: false,
      place: { zone: 'staging', spot },
    };
    state.bundles.push(bundle);
  }
  state.bags = state.bags.filter((b) => b.id !== bagId);
  state.bagsOpened += 1;
  emit(state, { type: 'sfx', name: 'bag' });
  emit(state, { type: 'toast', text: `Cash bag opened — ${bag.contents.length} bundles on the intake mat.`, tone: 'info' });
  return { ok: true, message: '' };
}

export function requestResupply(state: GameState): { ok: boolean; message: string } {
  if (state.phase !== 'active' || !state.contract) return { ok: false, message: 'No active contract.' };
  if (state.bags.length > 0) return { ok: false, message: 'Sealed bags are still on the cart.' };
  const remaining = remainingNeed(state.contract);
  if (remaining.length === 0) return { ok: false, message: 'This contract is already fully delivered.' };
  state.resupplies += 1;
  spawnSupplyBags(state, state.contract, remaining, true);
  emit(state, { type: 'sfx', name: 'bag' });
  emit(state, { type: 'toast', text: 'Resupply drop: fresh cash bags on the cart.', tone: 'info' });
  return { ok: true, message: '' };
}

export function contractNeedLabel(contract: ContractOffer): string {
  return contract.mix
    .map((m) => `${m.count} × ${CURRENCY_META[m.currency].symbol}${m.denomination}`)
    .join('  +  ');
}

export function deliveredCount(contract: ActiveContract, item: ContractMixItem): number {
  return contract.delivered[mixKey(item.currency, item.denomination)] ?? 0;
}
