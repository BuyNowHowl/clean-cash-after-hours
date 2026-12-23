import {
  CURRENCY_META,
  CONDITION_LABEL,
  emit,
  findFreeSpot,
  formatValue,
  getHeldBundle,
  getHeldLoose,
  makeId,
  placeBundleInHand,
  placeLooseInHand,
  type BanknoteBundle,
  type Currency,
  type GameState,
  type LooseBill,
  type StationId,
  type StationJob,
} from './state';

export const STATION_DURATION: Record<StationId, number> = {
  wash: 1.8,
  strapper: 1.7,
  shredder: 0.65,
};

export const STATION_LABEL: Record<StationId, string> = {
  wash: 'WASH CYCLE',
  strapper: 'COUNT + STRAP',
  shredder: 'SHREDDING',
};

export interface StationResult {
  ok: boolean;
  message: string;
}

function heldLooseSummary(loose: LooseBill[]): { count: number; currency: Currency; denomination: number; condition: LooseBill['condition'] } | null {
  if (loose.length === 0) return null;
  const first = loose[0];
  const condition = loose.some((b) => b.condition !== 'clean') ? first.condition : 'clean';
  return { count: loose.length, currency: first.currency, denomination: first.denomination, condition };
}

function returnBundleToHand(state: GameState, bundle: BanknoteBundle): void {
  if (!state.held) {
    placeBundleInHand(state, bundle);
    return;
  }
  const spot = findFreeSpot(state, 'inspection') ?? findFreeSpot(state, 'staging');
  if (spot !== null) {
    const zone = findFreeSpot(state, 'inspection') !== null ? 'inspection' : 'staging';
    bundle.place = { zone, spot };
  } else {
    bundle.place = { zone: 'hand' };
  }
}

function returnLooseToHand(state: GameState, stackId: string): void {
  if (!state.held) {
    placeLooseInHand(state, stackId);
    return;
  }
  const spot = findFreeSpot(state, 'inspection');
  if (spot !== null) {
    for (const bill of state.loose) {
      if (bill.stackId === stackId) bill.place = { zone: 'inspection', spot };
    }
  }
}

export function startStationJob(state: GameState, station: StationId): StationResult {
  if (state.job) return { ok: false, message: 'Station busy — let the current cycle finish.' };
  if (state.phase === 'boot') return { ok: false, message: 'Clock in first.' };

  const bundle = getHeldBundle(state);
  const loose = getHeldLoose(state);

  if (!bundle && loose.length === 0) {
    if (station === 'wash') return { ok: false, message: 'Hold a grimy bundle and feed it into the wash basin.' };
    if (station === 'strapper') return { ok: false, message: 'Hold clean sorted notes and feed them into the counter slot.' };
    return { ok: false, message: 'Hold something you want to destroy over the shredder.' };
  }

  if (bundle) {
    if (station === 'wash' && bundle.condition === 'clean') {
      return { ok: false, message: 'Already clean — save the water.' };
    }
    if (station === 'strapper' && bundle.banded) {
      return { ok: false, message: 'Already strapped — this bundle is ready for delivery.' };
    }
  }

  const summary = bundle
    ? {
        count: bundle.count,
        currency: bundle.currency,
        denomination: bundle.denomination,
        condition: bundle.condition,
      }
    : heldLooseSummary(loose);
  if (!summary) return { ok: false, message: 'Nothing to process.' };

  const duration = STATION_DURATION[station];
  const job: StationJob = {
    station,
    itemKind: bundle ? 'bundle' : 'loose',
    bundleId: bundle?.id,
    stackId: bundle ? undefined : loose[0].stackId,
    duration,
    elapsed: 0,
    count: summary.count,
    value: summary.denomination * summary.count,
    currency: summary.currency,
    denomination: summary.denomination,
  };

  if (bundle) bundle.place = { zone: 'job' };
  else for (const bill of loose) bill.place = { zone: 'job' };
  state.held = null;
  state.job = job;

  if (station === 'wash') {
    emit(state, { type: 'sfx', name: 'wash' });
    emit(state, { type: 'fx', name: 'wash-burst' });
  } else if (station === 'strapper') {
    emit(state, { type: 'sfx', name: 'counter', intensity: summary.count });
    emit(state, {
      type: 'toast',
      text: `Counting ${summary.count} × ${CURRENCY_META[summary.currency].symbol}${summary.denomination}…`,
      tone: 'info',
    });
  } else {
    emit(state, { type: 'sfx', name: 'shred' });
    emit(state, { type: 'fx', name: 'shred' });
  }
  return { ok: true, message: '' };
}

export function tickStations(state: GameState, dt: number): void {
  const job = state.job;
  if (!job) return;
  job.elapsed += dt;
  if (job.station === 'strapper' && job.elapsed >= job.duration - 0.35) {
    job.banding = true;
  }
  if (job.elapsed >= job.duration) {
    completeStationJob(state);
  }
}

function finishWash(state: GameState, job: StationJob): void {
  const label = `${CURRENCY_META[job.currency].symbol}${job.denomination}`;
  if (job.itemKind === 'bundle') {
    const bundle = state.bundles.find((b) => b.id === job.bundleId);
    if (!bundle) return;
    bundle.inspected = true;
    if (bundle.condition === 'dirty') {
      bundle.condition = 'clean';
      bundle.flagged = false;
      state.economy.cleanNotes += bundle.count;
      emit(state, { type: 'sfx', name: 'wash-done' });
      emit(state, { type: 'fx', name: 'clean' });
      emit(state, {
        type: 'toast',
        text: `Rinsed clean: ${bundle.count} × ${label} (${formatValue(bundle.currency, bundle.count * bundle.denomination)}).`,
        tone: 'good',
      });
    } else if (bundle.condition === 'counterfeit') {
      bundle.flagged = true;
      emit(state, { type: 'sfx', name: 'wash-flag' });
      emit(state, { type: 'toast', text: `WASH FLAG: counterfeit ink detected on ${label} — shred it.`, tone: 'bad' });
    } else {
      bundle.flagged = true;
      emit(state, { type: 'sfx', name: 'wash-flag' });
      emit(state, { type: 'toast', text: `WASH FLAG: dye stain will not rinse off ${label} — shred it.`, tone: 'bad' });
    }
    returnBundleToHand(state, bundle);
  } else {
    const bills = state.loose.filter((b) => b.stackId === job.stackId);
    if (bills.length === 0) return;
    for (const b of bills) b.inspected = true;
    const clean = bills.every((b) => b.condition === 'clean');
    if (clean) {
      emit(state, { type: 'sfx', name: 'wash-done' });
      emit(state, { type: 'toast', text: 'Loose bills are already clean.', tone: 'info' });
    } else if (bills[0].condition === 'dirty') {
      for (const b of bills) {
        b.condition = 'clean';
        b.flagged = false;
      }
      state.economy.cleanNotes += bills.length;
      emit(state, { type: 'sfx', name: 'wash-done' });
      emit(state, { type: 'fx', name: 'clean' });
      emit(state, {
        type: 'toast',
        text: `Rinsed clean: ${bills.length} × ${label} loose bills.`,
        tone: 'good',
      });
    } else {
      for (const b of bills) b.flagged = true;
      emit(state, { type: 'sfx', name: 'wash-flag' });
      emit(state, {
        type: 'toast',
        text: `WASH FLAG: ${CONDITION_LABEL[bills[0].condition]} notes will not rinse clean — shred them.`,
        tone: 'bad',
      });
    }
    returnLooseToHand(state, job.stackId!);
  }
}

function finishStrapper(state: GameState, job: StationJob): void {
  const label = `${CURRENCY_META[job.currency].symbol}${job.denomination}`;
  if (job.itemKind === 'bundle') {
    const bundle = state.bundles.find((b) => b.id === job.bundleId);
    if (!bundle) return;
    bundle.inspected = true;
    if (bundle.condition !== 'clean') {
      bundle.flagged = true;
      state.economy.rejectedScans += 1;
      emit(state, { type: 'sfx', name: 'buzzer' });
      emit(state, { type: 'fx', name: 'strap-reject' });
      emit(state, {
        type: 'toast',
        text: `REJECTED: ${CONDITION_LABEL[bundle.condition]} ${label} — value 0. Shred it.`,
        tone: 'bad',
      });
    } else {
      bundle.banded = true;
      bundle.flagged = false;
      state.economy.verifiedValue += bundle.count * bundle.denomination;
      emit(state, { type: 'sfx', name: 'strap' });
      emit(state, { type: 'fx', name: 'strap-ok' });
      emit(state, {
        type: 'toast',
        text: `Verified & strapped: ${bundle.count} × ${label} = ${formatValue(bundle.currency, bundle.count * bundle.denomination)}.`,
        tone: 'good',
      });
    }
    returnBundleToHand(state, bundle);
  } else {
    const bills = state.loose.filter((b) => b.stackId === job.stackId);
    if (bills.length === 0) return;
    const first = bills[0];
    if (bills.some((b) => b.condition !== 'clean')) {
      for (const b of bills) {
        b.inspected = true;
        b.flagged = true;
      }
      state.economy.rejectedScans += 1;
      emit(state, { type: 'sfx', name: 'buzzer' });
      emit(state, { type: 'fx', name: 'strap-reject' });
      emit(state, { type: 'toast', text: `REJECTED: contaminated loose ${label} notes — shred them.`, tone: 'bad' });
      returnLooseToHand(state, job.stackId!);
      return;
    }
    const count = bills.length;
    for (const b of bills) b.inspected = true;
    state.loose = state.loose.filter((b) => b.stackId !== job.stackId);
    const bundle: BanknoteBundle = {
      id: makeId(state, 'bnd'),
      currency: first.currency,
      denomination: first.denomination,
      count,
      condition: 'clean',
      banded: true,
      inspected: true,
      flagged: false,
      place: { zone: 'hand' },
    };
    state.bundles.push(bundle);
    state.economy.verifiedValue += count * first.denomination;
    emit(state, { type: 'sfx', name: 'strap' });
    emit(state, { type: 'fx', name: 'strap-ok' });
    emit(state, {
      type: 'toast',
      text: `Verified & strapped: ${count} × ${label} = ${formatValue(first.currency, count * first.denomination)}.`,
      tone: 'good',
    });
    returnBundleToHand(state, bundle);
  }
}

function finishShredder(state: GameState, job: StationJob): void {
  const label = `${CURRENCY_META[job.currency].symbol}${job.denomination}`;
  if (job.itemKind === 'bundle') {
    const bundle = state.bundles.find((b) => b.id === job.bundleId);
    if (!bundle) return;
    state.bundles = state.bundles.filter((b) => b.id !== bundle.id);
    if (bundle.condition === 'clean') {
      state.economy.wastedNotes += bundle.count;
      emit(state, { type: 'toast', text: `Shredded ${bundle.count} × ${label} clean notes — ouch.`, tone: 'warn' });
    } else {
      state.economy.fakesDestroyed += bundle.count;
      emit(state, {
        type: 'toast',
        text: `Destroyed ${bundle.count} × ${CONDITION_LABEL[bundle.condition]} ${label} notes. Good riddance.`,
        tone: 'good',
      });
    }
  } else {
    const bills = state.loose.filter((b) => b.stackId === job.stackId);
    if (bills.length === 0) return;
    const fake = bills.filter((b) => b.condition !== 'clean').length;
    const wasted = bills.length - fake;
    state.economy.fakesDestroyed += fake;
    state.economy.wastedNotes += wasted;
    state.loose = state.loose.filter((b) => b.stackId !== job.stackId);
    emit(state, {
      type: 'toast',
      text: fake > 0 ? `Destroyed ${fake} contaminated loose notes.` : `Shredded ${wasted} clean loose notes — ouch.`,
      tone: fake > 0 ? 'good' : 'warn',
    });
  }
  emit(state, { type: 'sfx', name: 'shred' });
  emit(state, { type: 'fx', name: 'shred' });
}

function completeStationJob(state: GameState): void {
  const job = state.job;
  if (!job) return;
  state.job = null;
  if (job.station === 'wash') finishWash(state, job);
  else if (job.station === 'strapper') finishStrapper(state, job);
  else finishShredder(state, job);
}

export function jobProgress(job: StationJob): number {
  return Math.min(1, Math.max(0, job.elapsed / job.duration));
}
