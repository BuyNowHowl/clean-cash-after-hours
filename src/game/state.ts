/**
 * Pure simulation state for Clean Cash // After Hours.
 * No Three.js, DOM or audio dependencies live in this file.
 */

export type Currency = 'USD' | 'EUR' | 'PLN';
export type Condition = 'clean' | 'dirty' | 'counterfeit' | 'marked';
export type CurrencySymbol = '$' | '€' | 'zł';

export interface DenomMeta {
  denomination: number;
  label: string;
  primary: string;
  secondary: string;
  ink: string;
  emblem: string;
}

export interface CurrencyMeta {
  code: Currency;
  name: string;
  symbol: CurrencySymbol;
  accent: string;
  tint: string;
  denoms: DenomMeta[];
}

export const CURRENCY_META: Record<Currency, CurrencyMeta> = {
  USD: {
    code: 'USD',
    name: 'US Dollar',
    symbol: '$',
    accent: '#57d6a0',
    tint: '#1d5a48',
    denoms: [
      { denomination: 20, label: '$20', primary: '#2f7d63', secondary: '#8fd6b4', ink: '#eaf7ee', emblem: 'JEFFERSON' },
      { denomination: 50, label: '$50', primary: '#9a4863', secondary: '#f0a9be', ink: '#fff1f5', emblem: 'GRANT' },
      { denomination: 100, label: '$100', primary: '#39759a', secondary: '#a9d8f5', ink: '#eef8ff', emblem: 'FRANKLIN' },
    ],
  },
  EUR: {
    code: 'EUR',
    name: 'Euro',
    symbol: '€',
    accent: '#6ca8ff',
    tint: '#1e3e68',
    denoms: [
      { denomination: 20, label: '€20', primary: '#2f5fa6', secondary: '#9dc4ff', ink: '#eff6ff', emblem: 'GOTHIC' },
      { denomination: 50, label: '€50', primary: '#b56a2d', secondary: '#f6c38b', ink: '#fff7ed', emblem: 'RENAISSANCE' },
      { denomination: 100, label: '€100', primary: '#3f8d69', secondary: '#a8e6c5', ink: '#f0fff7', emblem: 'BAROQUE' },
    ],
  },
  PLN: {
    code: 'PLN',
    name: 'Polish Złoty',
    symbol: 'zł',
    accent: '#ff7d7d',
    tint: '#6a2626',
    denoms: [
      { denomination: 50, label: '50 zł', primary: '#3465a4', secondary: '#a6c8f4', ink: '#eef6ff', emblem: 'Wawel' },
      { denomination: 100, label: '100 zł', primary: '#3f8459', secondary: '#a9e3bd', ink: '#f0fff5', emblem: 'Mieszko' },
      { denomination: 200, label: '200 zł', primary: '#94622f', secondary: '#f2c991', ink: '#fff8ec', emblem: 'Chopin' },
    ],
  },
};

export const CURRENCY_ORDER: Currency[] = ['USD', 'EUR', 'PLN'];
export const CONDITION_LABEL: Record<Condition, string> = {
  clean: 'CLEAN',
  dirty: 'GRIMY',
  counterfeit: 'COUNTERFEIT',
  marked: 'DYE-STAINED',
};

/** Shared room / furniture coordinates. Renderer and simulation both reference these. */
export const TABLE = {
  centerX: 0,
  centerZ: -1.65,
  topY: 0.93,
  width: 4.8,
  depth: 1.5,
  minX: -2.4,
  maxX: 2.4,
  minZ: -2.4,
  maxZ: -0.9,
} as const;

export const ROOM = {
  halfW: 5.6,
  halfD: 4.4,
  height: 3.4,
  playerMinX: -5.15,
  playerMaxX: 5.15,
  playerMinZ: -3.98,
  playerMaxZ: 4.0,
  eyeHeight: 1.68,
} as const;

export interface SlotLayout {
  index: number;
  row: number;
  col: number;
  currency: Currency;
  denomination: number;
  x: number;
  z: number;
}

const SLOT_COLS = [-0.62, 0, 0.62];
const SLOT_ROWS = [-1.3, -1.67, -2.04];

export const SLOT_LAYOUT: SlotLayout[] = CURRENCY_ORDER.flatMap((currency, row) =>
  CURRENCY_META[currency].denoms.map((d, col) => ({
    index: row * 3 + col,
    row,
    col,
    currency,
    denomination: d.denomination,
    x: SLOT_COLS[col],
    z: SLOT_ROWS[row],
  })),
);

export interface SpotLayout {
  index: number;
  x: number;
  z: number;
}

const SPOT_Z = [-2.04, -1.65, -1.26];
export const STAGING_SPOTS: SpotLayout[] = [
  { index: 0, x: -2.06, z: SPOT_Z[0] },
  { index: 1, x: -1.72, z: SPOT_Z[0] },
  { index: 2, x: -2.06, z: SPOT_Z[1] },
  { index: 3, x: -1.72, z: SPOT_Z[1] },
  { index: 4, x: -2.06, z: SPOT_Z[2] },
  { index: 5, x: -1.72, z: SPOT_Z[2] },
];
export const INSPECTION_SPOTS: SpotLayout[] = STAGING_SPOTS.map((s) => ({
  index: s.index,
  x: -s.x,
  z: s.z,
}));

/** World anchor points used by interactions and the renderer. */
export const ANCHORS = {
  playerSpawn: { x: 0, y: ROOM.eyeHeight, z: 0.75 },
  table: { x: 0, y: TABLE.topY, z: TABLE.centerZ },
  supplyCart: { x: -3.35, y: 0.8, z: -1.45 },
  supplyInteract: { x: -3.38, y: 0.95, z: -1.42 },
  wash: { x: -3.85, y: 0.94, z: -3.55 },
  washInteract: { x: -3.85, y: 1.05, z: -3.42 },
  strapper: { x: 3.85, y: 1.05, z: -3.55 },
  strapperInteract: { x: 3.85, y: 1.25, z: -3.32 },
  shredder: { x: 3.85, y: 1.02, z: -1.35 },
  shredderInteract: { x: 3.85, y: 1.15, z: -1.35 },
  chute: { x: 5.38, y: 1.28, z: -1.5 },
  chuteInteract: { x: 4.98, y: 1.28, z: -1.5 },
  board: { x: 0, y: 2.5, z: -4.33 },
  boardInteract: { x: 0, y: 2.48, z: -4.24 },
  uvLamp: { x: 0, y: 2.32, z: -1.67 },
  uvInteract: { x: 0, y: 2.24, z: -1.67 },
} as const;

export const TRAY_CAP = 600;
export const LOOSE_CAP = 24;
export const SPLIT_STEPS = [1, 5, 10] as const;

export interface BanknoteBundle {
  id: string;
  currency: Currency;
  denomination: number;
  count: number;
  condition: Condition;
  banded: boolean;
  inspected: boolean;
  flagged: boolean;
  place: BundlePlace;
}

export type BundlePlace =
  | { zone: 'hand' }
  | { zone: 'staging'; spot: number }
  | { zone: 'inspection'; spot: number }
  | { zone: 'job' };

export interface LooseBill {
  id: string;
  stackId: string;
  currency: Currency;
  denomination: number;
  condition: Condition;
  inspected: boolean;
  flagged: boolean;
  place: { zone: 'hand' | 'staging' | 'inspection' | 'job'; spot?: number };
}

export type HeldRef =
  | { kind: 'bundle'; id: string }
  | { kind: 'loose'; stackId: string }
  | null;

export interface TraySlot {
  index: number;
  currency: Currency;
  denomination: number;
  count: number;
}

export interface BundleSeed {
  currency: Currency;
  denomination: number;
  count: number;
  condition: Condition;
}

export interface CashBag {
  id: string;
  slot: number;
  contents: BundleSeed[];
}

export interface ContractMixItem {
  currency: Currency;
  denomination: number;
  count: number;
}

export interface ContractOffer {
  id: string;
  ordinal: number;
  templateId: string;
  title: string;
  client: string;
  flavor: string;
  currency: Currency;
  mix: ContractMixItem[];
  payout: number;
  timeBonus: number;
  timeLimit: number;
  reputation: number;
  tier: number;
}

export interface ActiveContract extends ContractOffer {
  timeLeft: number;
  delivered: Record<string, number>;
}

export type ContractPhase = 'boot' | 'active' | 'completed' | 'failed';
export type StationId = 'wash' | 'strapper' | 'shredder';

export interface StationJob {
  station: StationId;
  itemKind: 'bundle' | 'loose';
  bundleId?: string;
  stackId?: string;
  duration: number;
  elapsed: number;
  count: number;
  value: number;
  currency: Currency;
  denomination: number;
  /** true while the strapper is in its final banding animation */
  banding?: boolean;
}

export interface EconomyState {
  bank: number;
  reputation: number;
  completed: number;
  failed: number;
  totalEarned: number;
  timeBonusEarned: number;
  cleanNotes: number;
  verifiedValue: number;
  fakesDestroyed: number;
  wastedNotes: number;
  rejectedScans: number;
  bestPayout: number;
}

export type SfxName =
  | 'click'
  | 'rustle'
  | 'pickup'
  | 'drop'
  | 'deny'
  | 'uv-on'
  | 'uv-off'
  | 'wash'
  | 'wash-done'
  | 'wash-flag'
  | 'counter'
  | 'strap'
  | 'buzzer'
  | 'shred'
  | 'chute'
  | 'chime'
  | 'fail'
  | 'focus-in'
  | 'focus-out'
  | 'bag'
  | 'split';

export type SimEvent =
  | { type: 'sfx'; name: SfxName; intensity?: number }
  | { type: 'toast'; text: string; tone?: 'info' | 'good' | 'warn' | 'bad' }
  | {
      type: 'contract-complete';
      title: string;
      client: string;
      payout: number;
      bonus: number;
      reputation: number;
    }
  | { type: 'contract-failed'; title: string; penalty: number }
  | {
      type: 'fx';
      name: 'wash-burst' | 'strap-ok' | 'strap-reject' | 'shred' | 'chute' | 'split' | 'clean';
    };

export type InteractTarget =
  | { kind: 'bag'; id: string }
  | { kind: 'bundle'; id: string }
  | { kind: 'loose'; stackId: string }
  | { kind: 'slot'; index: number }
  | { kind: 'cart' | 'wash' | 'strapper' | 'shredder' | 'chute' | 'board' | 'uvlamp' };

export interface GameState {
  time: number;
  uvOn: boolean;
  held: HeldRef;
  bundles: BanknoteBundle[];
  loose: LooseBill[];
  slots: TraySlot[];
  bags: CashBag[];
  job: StationJob | null;
  contract: ActiveContract | null;
  phase: ContractPhase;
  phaseTimer: number;
  /** Ordinal of the contract currently active / just finished. */
  contractOrdinal: number;
  bagsOpened: number;
  resupplies: number;
  splitStepIndex: number;
  economy: EconomyState;
  events: SimEvent[];
  nextId: number;
  /** Partially delivered bundle marker for renderer (monotonic counter). */
  deliveryTick: number;
  boardDirty: boolean;
}

export function createInitialState(): GameState {
  return {
    time: 0,
    uvOn: false,
    held: null,
    bundles: [],
    loose: [],
    slots: SLOT_LAYOUT.map((s) => ({
      index: s.index,
      currency: s.currency,
      denomination: s.denomination,
      count: 0,
    })),
    bags: [],
    job: null,
    contract: null,
    phase: 'boot',
    phaseTimer: 0,
    contractOrdinal: -1,
    bagsOpened: 0,
    resupplies: 0,
    splitStepIndex: 1,
    economy: {
      bank: 0,
      reputation: 12,
      completed: 0,
      failed: 0,
      totalEarned: 0,
      timeBonusEarned: 0,
      cleanNotes: 0,
      verifiedValue: 0,
      fakesDestroyed: 0,
      wastedNotes: 0,
      rejectedScans: 0,
      bestPayout: 0,
    },
    events: [],
    nextId: 1,
    deliveryTick: 0,
    boardDirty: true,
  };
}

export function makeId(state: GameState, prefix: string): string {
  state.nextId += 1;
  return `${prefix}-${state.nextId}`;
}

export function emit(state: GameState, event: SimEvent): void {
  state.events.push(event);
}

export function drainEvents(state: GameState): SimEvent[] {
  if (state.events.length === 0) return [];
  const out = state.events;
  state.events = [];
  return out;
}

export function mixKey(currency: Currency, denomination: number): string {
  return `${currency}:${denomination}`;
}

export function getHeldBundle(state: GameState): BanknoteBundle | null {
  const held = state.held;
  if (held?.kind !== 'bundle') return null;
  return state.bundles.find((b) => b.id === held.id) ?? null;
}

export function getHeldLoose(state: GameState): LooseBill[] {
  const held = state.held;
  if (held?.kind !== 'loose') return [];
  return state.loose.filter((b) => b.stackId === held.stackId);
}

export function getBundle(state: GameState, id: string): BanknoteBundle | null {
  return state.bundles.find((b) => b.id === id) ?? null;
}

export function getLooseStack(state: GameState, stackId: string): LooseBill[] {
  return state.loose.filter((b) => b.stackId === stackId);
}

/** All loose stacks currently on the table, keyed by stack id. */
export function getTableLooseStacks(state: GameState): Array<{ stackId: string; bills: LooseBill[] }> {
  const map = new Map<string, LooseBill[]>();
  for (const bill of state.loose) {
    const zone = bill.place.zone;
    if (zone !== 'staging' && zone !== 'inspection') continue;
    const list = map.get(bill.stackId) ?? [];
    list.push(bill);
    map.set(bill.stackId, list);
  }
  return [...map.entries()].map(([stackId, bills]) => ({ stackId, bills }));
}

export function bundleValue(bundle: { denomination: number; count: number }): number {
  return bundle.denomination * bundle.count;
}

export function looseValue(bills: LooseBill[]): number {
  return bills.reduce((sum, b) => sum + b.denomination, 0);
}

export function stackHasSpot(state: GameState, zone: 'staging' | 'inspection', spot: number, ignoreStackId?: string): boolean {
  if (state.bundles.some((b) => (b.place.zone === 'staging' || b.place.zone === 'inspection') && b.place.zone === zone && b.place.spot === spot)) {
    return true;
  }
  return state.loose.some(
    (b) =>
      b.stackId !== ignoreStackId &&
      (b.place.zone === 'staging' || b.place.zone === 'inspection') &&
      b.place.zone === zone &&
      b.place.spot === spot,
  );
}

export function findFreeSpot(state: GameState, zone: 'staging' | 'inspection'): number | null {
  const cap = zone === 'staging' ? STAGING_SPOTS.length : INSPECTION_SPOTS.length;
  for (let i = 0; i < cap; i += 1) {
    if (!stackHasSpot(state, zone, i)) return i;
  }
  return null;
}

export function countFreeSpots(state: GameState, zone: 'staging' | 'inspection'): number {
  const cap = zone === 'staging' ? STAGING_SPOTS.length : INSPECTION_SPOTS.length;
  let n = 0;
  for (let i = 0; i < cap; i += 1) if (!stackHasSpot(state, zone, i)) n += 1;
  return n;
}

export function findFreeInspectionSpot(state: GameState): number | null {
  const cap = INSPECTION_SPOTS.length;
  for (let i = 0; i < cap; i += 1) if (!stackHasSpot(state, 'inspection', i)) return i;
  return null;
}

export function slotLayout(state: GameState, index: number): TraySlot {
  return state.slots[index];
}

export function slotByIdentity(state: GameState, currency: Currency, denomination: number): TraySlot | null {
  const layout = SLOT_LAYOUT.find((s) => s.currency === currency && s.denomination === denomination);
  if (!layout) return null;
  return state.slots[layout.index] ?? null;
}

export function totalLooseBills(state: GameState): number {
  return state.loose.length;
}

export function getBundleZone(bundle: BanknoteBundle): 'hand' | 'staging' | 'inspection' | 'job' {
  return bundle.place.zone;
}

export function getSplitStep(state: GameState): number {
  return SPLIT_STEPS[state.splitStepIndex] ?? 5;
}

export function cycleSplitStep(state: GameState, dir: number): number {
  const len = SPLIT_STEPS.length;
  state.splitStepIndex = (state.splitStepIndex + dir + len) % len;
  return getSplitStep(state);
}

export function formatMoney(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(Math.round(amount));
  return `${sign}$${abs.toLocaleString('en-US')}`;
}

export function formatValue(currency: Currency, amount: number): string {
  const symbol = CURRENCY_META[currency].symbol;
  const rounded = Math.round(amount);
  return `${symbol}${rounded.toLocaleString('en-US')}`;
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

/** If the UV lamp is on, anything in the player's hand or on the work table becomes inspected. */
export function applyUvInspection(state: GameState): void {
  if (!state.uvOn) return;
  for (const b of state.bundles) {
    if (b.place.zone !== 'job') b.inspected = true;
  }
  for (const l of state.loose) {
    if (l.place.zone !== 'job') l.inspected = true;
  }
}

export function placeBundleInHand(state: GameState, bundle: BanknoteBundle): void {
  bundle.place = { zone: 'hand' };
  state.held = { kind: 'bundle', id: bundle.id };
  applyUvInspection(state);
}

export function placeLooseInHand(state: GameState, stackId: string): void {
  for (const bill of state.loose) {
    if (bill.stackId === stackId) bill.place = { zone: 'hand' };
  }
  state.held = { kind: 'loose', stackId };
  applyUvInspection(state);
}
