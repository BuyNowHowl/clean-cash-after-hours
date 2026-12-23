import {
  applyContractPayout,
  calcTimeBonus,
  isContractFulfilled,
} from './economy';
import { openBag, requestResupply } from './contracts';
import { startStationJob } from './stations';
import {
  CURRENCY_META,
  CONDITION_LABEL,
  SLOT_LAYOUT,
  applyUvInspection,
  cycleSplitStep,
  emit,
  findFreeInspectionSpot,
  formatMoney,
  formatValue,
  getBundle,
  getHeldBundle,
  getHeldLoose,
  getLooseStack,
  getSplitStep,
  looseValue,
  makeId,
  mixKey,
  placeBundleInHand,
  placeLooseInHand,
  TRAY_CAP,
  LOOSE_CAP,
  type BanknoteBundle,
  type Condition,
  type Currency,
  type GameState,
  type InteractTarget,
  type LooseBill,
  type TraySlot,
} from './state';

export interface ActionResult {
  ok: boolean;
  message?: string;
  tone?: 'info' | 'good' | 'warn' | 'bad';
}

function fail(state: GameState, message: string, tone: 'warn' | 'bad' = 'warn', silent = false): ActionResult {
  if (!silent) {
    emit(state, { type: 'sfx', name: 'deny' });
    emit(state, { type: 'toast', text: message, tone });
  }
  return { ok: false, message, tone };
}

interface TrayCandidate {
  currency: Currency;
  denomination: number;
  condition: Condition;
  inspected: boolean;
  count: number;
  label: string;
}

function validateTray(state: GameState, slot: TraySlot, item: TrayCandidate, amount: number): ActionResult | null {
  const layout = SLOT_LAYOUT[slot.index];
  const trayLabel = `${CURRENCY_META[layout.currency].symbol}${layout.denomination}`;
  if (item.currency !== slot.currency || item.denomination !== slot.denomination) {
    return fail(state, `Wrong tray — ${CURRENCY_META[item.currency].symbol}${item.denomination} goes in the ${CURRENCY_META[item.currency].code} ${CURRENCY_META[item.currency].symbol}${item.denomination} tray.`);
  }
  if (item.condition === 'dirty') {
    return fail(state, 'Grimy notes — wash them at the Wash Station first.');
  }
  if (item.condition === 'counterfeit') {
    return fail(state, 'UV scan: COUNTERFEIT ink. Send it to the shredder.', 'bad');
  }
  if (item.condition === 'marked') {
    return fail(state, 'UV scan: DYE-STAINED notes. Send them to the shredder.', 'bad');
  }
  if (!item.inspected) {
    return fail(state, 'Not cleared yet — inspect under the UV lamp (U or tap RMB).');
  }
  if (slot.count + amount > TRAY_CAP) {
    return fail(state, `${trayLabel} tray is full (${TRAY_CAP}-note cap). Strap and deliver what you have.`);
  }
  return null;
}

function depositBundleToSlot(state: GameState, bundle: BanknoteBundle, slotIndex: number): ActionResult {
  const slot = state.slots[slotIndex];
  const layout = SLOT_LAYOUT[slotIndex];
  const error = validateTray(
    state,
    slot,
    {
      currency: bundle.currency,
      denomination: bundle.denomination,
      condition: bundle.condition,
      inspected: bundle.inspected,
      count: bundle.count,
      label: bundle.id,
    },
    bundle.count,
  );
  if (error) return error;
  slot.count += bundle.count;
  state.bundles = state.bundles.filter((b) => b.id !== bundle.id);
  state.held = null;
  emit(state, { type: 'sfx', name: 'drop' });
  emit(state, {
    type: 'sfx',
    name: 'rustle',
    intensity: 0.55,
  });
  return { ok: true, message: `${layout.currency} ${CURRENCY_META[layout.currency].symbol}${layout.denomination} tray now holds ${slot.count} notes.` };
}

function depositLooseToSlot(state: GameState, stackId: string, slotIndex: number): ActionResult {
  const bills = getLooseStack(state, stackId);
  if (bills.length === 0) return fail(state, 'Those loose bills are gone.');
  const first = bills[0];
  const slot = state.slots[slotIndex];
  const error = validateTray(
    state,
    slot,
    {
      currency: first.currency,
      denomination: first.denomination,
      condition: bills.some((b) => b.condition !== 'clean') ? (bills.find((b) => b.condition !== 'clean')?.condition ?? first.condition) : 'clean',
      inspected: bills.every((b) => b.inspected),
      count: bills.length,
      label: stackId,
    },
    bills.length,
  );
  if (error) return error;
  slot.count += bills.length;
  state.loose = state.loose.filter((b) => b.stackId !== stackId);
  state.held = null;
  emit(state, { type: 'sfx', name: 'drop' });
  return { ok: true, message: `Added ${bills.length} loose bills to the tray.` };
}

export function toggleUv(state: GameState): boolean {
  state.uvOn = !state.uvOn;
  applyUvInspection(state);
  emit(state, { type: 'sfx', name: state.uvOn ? 'uv-on' : 'uv-off' });
  return state.uvOn;
}

export function dropHeld(state: GameState): ActionResult {
  if (state.job) return fail(state, 'Station busy — wait for the cycle to finish.');
  const bundle = getHeldBundle(state);
  const loose = getHeldLoose(state);
  if (!bundle && loose.length === 0) return fail(state, 'Your hands are empty.', 'warn', true);
  const spot = findFreeInspectionSpot(state);
  if (spot === null) return fail(state, 'Inspection pad is full — deposit or strap something first.');
  if (bundle) {
    bundle.place = { zone: 'inspection', spot };
    state.held = null;
    emit(state, { type: 'sfx', name: 'drop' });
    return { ok: true, message: 'Set bundle on the inspection pad.' };
  }
  for (const bill of loose) bill.place = { zone: 'inspection', spot };
  state.held = null;
  emit(state, { type: 'sfx', name: 'drop' });
  return { ok: true, message: 'Set loose bills on the inspection pad.' };
}

function deliverToChute(state: GameState): ActionResult {
  const bundle = getHeldBundle(state);
  const loose = getHeldLoose(state);
  if (loose.length > 0) {
    return fail(state, 'Strap loose bills at the Counter & Strapper before delivery.');
  }
  if (!bundle) {
    return fail(state, 'Hold a clean, strapped bundle to deliver.');
  }
  const contract = state.contract;
  if (state.phase !== 'active' || !contract) {
    return fail(state, 'No active contract — wait for the next job.');
  }
  if (bundle.condition !== 'clean') {
    return fail(state, `Delivery scanner rejects ${CONDITION_LABEL[bundle.condition]} notes. Shred them.`, 'bad');
  }
  if (!bundle.banded) {
    return fail(state, 'Strap this bundle at the Counter & Strapper before delivery.');
  }
  const key = mixKey(bundle.currency, bundle.denomination);
  const needItem = contract.mix.find((m) => mixKey(m.currency, m.denomination) === key);
  const symbol = CURRENCY_META[bundle.currency].symbol;
  if (!needItem) {
    return fail(state, `This contract doesn't call for ${bundle.currency} ${symbol}${bundle.denomination}.`);
  }
  const delivered = contract.delivered[key] ?? 0;
  const remaining = needItem.count - delivered;
  if (remaining <= 0) {
    return fail(state, `Already fully delivered — this contract needs no more ${symbol}${bundle.denomination}.`);
  }
  if (bundle.count > remaining) {
    return fail(state, `Too many notes — this contract needs only ${remaining} more ${symbol}${bundle.denomination}. Split the bundle first.`);
  }
  contract.delivered[key] = delivered + bundle.count;
  state.bundles = state.bundles.filter((b) => b.id !== bundle.id);
  state.held = null;
  state.deliveryTick += 1;
  state.boardDirty = true;
  emit(state, { type: 'sfx', name: 'chute' });
  emit(state, { type: 'fx', name: 'chute' });
  emit(state, {
    type: 'toast',
    text: `Delivered ${bundle.count} × ${symbol}${bundle.denomination} (${formatValue(bundle.currency, bundle.count * bundle.denomination)}).`,
    tone: 'good',
  });

  if (isContractFulfilled(contract)) {
    const bonus = calcTimeBonus(contract);
    const total = applyContractPayout(state, contract, bonus);
    state.phase = 'completed';
    state.phaseTimer = 3.8;
    emit(state, {
      type: 'contract-complete',
      title: contract.title,
      client: contract.client,
      payout: contract.payout,
      bonus,
      reputation: contract.reputation,
    });
    emit(state, { type: 'sfx', name: 'chime' });
    emit(state, {
      type: 'toast',
      text: `CONTRACT COMPLETE — ${formatMoney(total)} paid (incl. ${formatMoney(bonus)} speed bonus), reputation +${contract.reputation}.`,
      tone: 'good',
    });
  }
  return { ok: true };
}

/**
 * Q while holding: aim at a matching tray to peel `splitStep` bills straight into it,
 * otherwise peel them off onto the inspection pad as LooseBill entities (capped).
 */
export function splitHeld(state: GameState, target: InteractTarget | null): ActionResult {
  if (state.job) return fail(state, 'Station busy — wait for the cycle to finish.');
  const step = getSplitStep(state);
  const bundle = getHeldBundle(state);
  const loose = getHeldLoose(state);

  if (bundle) {
    if (bundle.count <= 1) return fail(state, 'This bundle has only 1 bill — nothing to split.');
    if (bundle.count <= step) {
      return fail(state, `Bundle has ${bundle.count} bills; split step is ${step}. Scroll to pick 1 / 5 / 10.`);
    }
    const chunk = step;
    if (target?.kind === 'slot') {
      const slot = state.slots[target.index];
      const error = validateTray(
        state,
        slot,
        {
          currency: bundle.currency,
          denomination: bundle.denomination,
          condition: bundle.condition,
          inspected: bundle.inspected,
          count: bundle.count,
          label: bundle.id,
        },
        chunk,
      );
      if (error) return error;
      slot.count += chunk;
      bundle.count -= chunk;
      emit(state, { type: 'sfx', name: 'split' });
      emit(state, { type: 'fx', name: 'split' });
      const layout = SLOT_LAYOUT[slot.index];
      emit(state, {
        type: 'toast',
        text: `Split ${chunk} bills into the ${CURRENCY_META[layout.currency].symbol}${layout.denomination} tray — ${bundle.count} left in hand.`,
        tone: 'info',
      });
      return { ok: true };
    }
    if (state.loose.length + chunk > LOOSE_CAP) {
      return fail(state, `Loose-bill cap reached (${LOOSE_CAP}). Deposit or strap loose bills first.`);
    }
    const spot = findFreeInspectionSpot(state);
    if (spot === null) return fail(state, 'Inspection pad is full — clear some space to split.');
    const stackId = makeId(state, 'stack');
    for (let i = 0; i < chunk; i += 1) {
      const bill: LooseBill = {
        id: makeId(state, 'bill'),
        stackId,
        currency: bundle.currency,
        denomination: bundle.denomination,
        condition: bundle.condition,
        inspected: bundle.inspected,
        flagged: bundle.flagged,
        place: { zone: 'inspection', spot },
      };
      state.loose.push(bill);
    }
    bundle.count -= chunk;
    applyUvInspection(state);
    emit(state, { type: 'sfx', name: 'split' });
    emit(state, { type: 'fx', name: 'split' });
    emit(state, {
      type: 'toast',
      text: `Split off ${chunk} loose bills onto the inspection pad — ${bundle.count} left in hand.`,
      tone: 'info',
    });
    return { ok: true };
  }

  if (loose.length > 0) {
    if (target?.kind !== 'slot') {
      return fail(state, 'Loose stacks split only into a matching tray — aim at a tray and press Q.');
    }
    if (loose.length <= 1) return fail(state, 'Only 1 loose bill in hand — use E to deposit it.');
    const take = Math.min(step, loose.length - 1);
    const first = loose[0];
    const slot = state.slots[target.index];
    const error = validateTray(
      state,
      slot,
      {
        currency: first.currency,
        denomination: first.denomination,
        condition: loose.some((b) => b.condition !== 'clean') ? (loose.find((b) => b.condition !== 'clean')?.condition ?? first.condition) : 'clean',
        inspected: loose.every((b) => b.inspected),
        count: loose.length,
        label: first.stackId,
      },
      take,
    );
    if (error) return error;
    const removed = loose.slice(0, take).map((b) => b.id);
    state.loose = state.loose.filter((b) => !removed.includes(b.id));
    slot.count += take;
    emit(state, { type: 'sfx', name: 'split' });
    emit(state, { type: 'fx', name: 'split' });
    emit(state, { type: 'toast', text: `Split ${take} loose bills into the tray — ${loose.length - take} left in hand.`, tone: 'info' });
    return { ok: true };
  }

  return fail(state, 'Nothing in hand to split.');
}

export function adjustSplitStep(state: GameState, dir: number): number {
  const step = cycleSplitStep(state, dir);
  emit(state, { type: 'sfx', name: 'click', intensity: 0.5 });
  return step;
}

export function handleInteract(state: GameState, target: InteractTarget | null): ActionResult {
  if (!target) return { ok: false };
  if (state.phase === 'boot') return { ok: false };

  if (target.kind === 'uvlamp') {
    toggleUv(state);
    return { ok: true };
  }

  if (target.kind === 'bag') {
    const res = openBag(state, target.id);
    if (!res.ok) return fail(state, res.message);
    applyUvInspection(state);
    return { ok: true };
  }

  if (target.kind === 'cart') {
    return interactWithCart(state);
  }

  if (target.kind === 'wash' || target.kind === 'strapper' || target.kind === 'shredder') {
    const res = startStationJob(state, target.kind);
    if (!res.ok) return fail(state, res.message);
    return { ok: true };
  }

  if (target.kind === 'chute') {
    return deliverToChute(state);
  }

  if (state.job) {
    return fail(state, 'Station busy — wait for the current cycle to finish.');
  }

  if (target.kind === 'bundle') {
    const bundle = getBundle(state, target.id);
    if (!bundle) return fail(state, 'That bundle is no longer there.', 'warn', true);
    if (state.held) {
      return fail(state, 'Hands full — deposit it, set it down with G, or feed a station.');
    }
    placeBundleInHand(state, bundle);
    emit(state, { type: 'sfx', name: 'pickup' });
    return { ok: true };
  }

  if (target.kind === 'loose') {
    const bills = getLooseStack(state, target.stackId);
    if (bills.length === 0) return fail(state, 'Those loose bills are gone.', 'warn', true);
    if (state.held) {
      return fail(state, 'Hands full — deposit it, set it down with G, or feed a station.');
    }
    placeLooseInHand(state, target.stackId);
    emit(state, { type: 'sfx', name: 'pickup' });
    return { ok: true };
  }

  if (target.kind === 'slot') {
    const slot = state.slots[target.index];
    if (!slot) return { ok: false };
    const heldBundle = getHeldBundle(state);
    const heldLoose = getHeldLoose(state);
    if (heldBundle) return depositBundleToSlot(state, heldBundle, target.index);
    if (heldLoose.length > 0) return depositLooseToSlot(state, heldLoose[0].stackId, target.index);
    if (slot.count <= 0) {
      hideEmptyFeedback();
      return { ok: false };
    }
    const layout = SLOT_LAYOUT[target.index];
    const bundle: BanknoteBundle = {
      id: makeId(state, 'bnd'),
      currency: slot.currency,
      denomination: slot.denomination,
      count: slot.count,
      condition: 'clean',
      banded: false,
      inspected: true,
      flagged: false,
      place: { zone: 'hand' },
    };
    state.bundles.push(bundle);
    slot.count = 0;
    placeBundleInHand(state, bundle);
    emit(state, { type: 'sfx', name: 'pickup' });
    emit(state, { type: 'sfx', name: 'rustle', intensity: 0.7 });
    emit(state, {
      type: 'toast',
      text: `Picked up ${bundle.count} × ${CURRENCY_META[layout.currency].symbol}${layout.denomination} (${formatValue(bundle.currency, bundle.count * bundle.denomination)}).`,
      tone: 'info',
    });
    return { ok: true };
  }

  return { ok: false };
}

function hideEmptyFeedback(): void {
  // Clicking an empty tray should stay quiet; this hook keeps call sites symmetrical.
}

export function cartInteractMessage(state: GameState): string {
  if (state.bags.length > 0) return 'Open cash bag';
  if (state.phase === 'active') return 'Request resupply';
  return 'Supply cart';
}

export function interactWithCart(state: GameState): ActionResult {
  if (state.bags.length === 0) {
    if (state.phase !== 'active') return fail(state, 'Supply drops arrive with the next contract.');
    const res = requestResupply(state);
    if (!res.ok) return fail(state, res.message);
    return { ok: true };
  }
  // When several bags exist, open the first one on the cart.
  const bag = [...state.bags].sort((a, b) => a.slot - b.slot)[0];
  const res = openBag(state, bag.id);
  if (!res.ok) return fail(state, res.message);
  applyUvInspection(state);
  return { ok: true };
}

export function heldItemValue(state: GameState): number {
  const bundle = getHeldBundle(state);
  if (bundle) return bundle.count * bundle.denomination;
  return looseValue(getHeldLoose(state));
}
