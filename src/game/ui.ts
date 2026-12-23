import {
  CONDITION_LABEL,
  CURRENCY_META,
  formatMoney,
  formatTime,
  formatValue,
  getHeldBundle,
  getHeldLoose,
  getSplitStep,
  type BanknoteBundle,
  type ContractMixItem,
  type GameState,
  type InteractTarget,
  type LooseBill,
} from './state';
import { contractProgress, getRank } from './economy';
import { deliveredCount, upcomingOffers } from './contracts';
import { STATION_LABEL, jobProgress } from './stations';
import { QUALITY_PRESETS, type Quality } from './textures';

export interface TargetPrompt {
  key: string;
  title: string;
  detail: string;
  valid: boolean;
}

export interface UIActions {
  onStart: () => void;
  onResume: () => void;
  onRestart: () => void;
  onQuality: (quality: Quality) => void;
  onVolume: (volume: number) => void;
  onToggleMute: () => void;
}

export interface HudExtras {
  hasHover: boolean;
}

const QUALITIES: Quality[] = ['low', 'medium', 'high'];
const SPLIT_STEPS_UI = [1, 5, 10];

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function q<T extends HTMLElement>(root: ParentNode, sel: string): T {
  const el = root.querySelector(sel);
  if (!el) throw new Error(`[ui] missing element: ${sel}`);
  return el as T;
}

function cMeta(currency: keyof typeof CURRENCY_META) {
  return CURRENCY_META[currency];
}

function stackCondition(bills: LooseBill[]): { label: string; cls: 'good' | 'warn' | 'bad' | 'neutral' } {
  const bad = bills.find((b) => b.condition === 'counterfeit' || b.condition === 'marked');
  const dirty = bills.find((b) => b.condition === 'dirty');
  const inspected = bills.some((b) => b.inspected);
  const flagged = bills.some((b) => b.flagged);
  if (bad) {
    if (bills.every((b) => b.inspected) || inspected || flagged) return { label: CONDITION_LABEL[bad.condition], cls: 'bad' };
    return { label: 'UNSCANNED', cls: 'neutral' };
  }
  if (dirty) return { label: CONDITION_LABEL.dirty, cls: 'warn' };
  return { label: CONDITION_LABEL.clean, cls: 'good' };
}

function bundleCondition(b: BanknoteBundle): { label: string; cls: 'good' | 'warn' | 'bad' | 'neutral' } {
  if (b.condition === 'clean') return { label: CONDITION_LABEL.clean, cls: 'good' };
  if (b.condition === 'dirty') return { label: CONDITION_LABEL.dirty, cls: 'warn' };
  if (b.inspected || b.flagged) return { label: CONDITION_LABEL[b.condition], cls: 'bad' };
  return { label: 'UNSCANNED', cls: 'neutral' };
}

// ---------------------------------------------------------------------------
// Target prompt description (pure helper; no DOM)
// ---------------------------------------------------------------------------

export function describeTarget(state: GameState, target: InteractTarget | null): TargetPrompt | null {
  if (!target) return null;
  const heldBundle = getHeldBundle(state);
  const heldLoose = getHeldLoose(state);
  const holding = !!heldBundle || heldLoose.length > 0;
  const step = getSplitStep(state);

  const describeHeldRejection = (currency: BanknoteBundle['currency'], denomination: number, condition: BanknoteBundle['condition'], inspected: boolean, count: number): string | null => {
    const sym = CURRENCY_META[currency].symbol;
    if (condition === 'dirty') return 'Grimy notes — wash them at the Wash Station first.';
    if (condition === 'counterfeit') return 'UV scan says COUNTERFEIT — shred it instead.';
    if (condition === 'marked') return 'UV scan says DYE-STAINED — shred it instead.';
    if (!inspected) return `Not UV-cleared yet — press U or tap RMB, then sort the ${sym}${denomination} notes.`;
    if (count <= 0) return 'Nothing to deposit.';
    return null;
  };

  switch (target.kind) {
    case 'bag': {
      const bag = state.bags.find((b) => b.id === target.id);
      const n = bag?.contents.length ?? 0;
      return {
        key: 'E',
        title: 'Open cash bag',
        detail: `Sealed night drop · ${n} bundle${n === 1 ? '' : 's'} spill onto the Intake mat`,
        valid: true,
      };
    }
    case 'cart': {
      if (state.bags.length > 0) {
        return {
          key: 'E',
          title: `Open cash bag · ${state.bags.length} left on cart`,
          detail: 'Needs free spots on the Intake mat',
          valid: true,
        };
      }
      if (state.phase === 'active') {
        return {
          key: 'E',
          title: 'Request resupply drop',
          detail: 'Fresh sealed bags with what the contract still needs',
          valid: true,
        };
      }
      return { key: 'E', title: 'Supply cart', detail: 'New bags arrive with the next contract', valid: false };
    }
    case 'bundle': {
      const b = state.bundles.find((x) => x.id === target.id);
      if (!b) return null;
      const meta = CURRENCY_META[b.currency];
      const cond = bundleCondition(b);
      const flags = `${cond.label}${b.banded ? ' · BANDED' : ''}${b.inspected ? ' · UV SCANNED' : ''}`;
      if (holding) {
        return {
          key: 'G',
          title: 'Hands full',
          detail: `${b.count} × ${meta.symbol}${b.denomination} (${formatValue(b.currency, b.count * b.denomination)}) · ${flags} — set your item down first`,
          valid: false,
        };
      }
      return {
        key: 'E',
        title: `Pick up ${b.count} × ${meta.symbol}${b.denomination}`,
        detail: `${formatValue(b.currency, b.count * b.denomination)} · ${flags}`,
        valid: true,
      };
    }
    case 'loose': {
      const bills = state.loose.filter((b) => b.stackId === target.stackId);
      if (bills.length === 0) return null;
      const first = bills[0];
      const meta = CURRENCY_META[first.currency];
      const cond = stackCondition(bills);
      const value = formatValue(first.currency, bills.length * first.denomination);
      if (holding) {
        return {
          key: 'G',
          title: 'Hands full',
          detail: `${bills.length} loose × ${meta.symbol}${first.denomination} (${value}) · ${cond.label} — set your item down first`,
          valid: false,
        };
      }
      return {
        key: 'E',
        title: `Pick up ${bills.length} loose × ${meta.symbol}${first.denomination}`,
        detail: `${value} · ${cond.label} · strap or sort before delivery`,
        valid: true,
      };
    }
    case 'slot': {
      const layout = state.slots[target.index];
      if (!layout) return null;
      const meta = CURRENCY_META[layout.currency];
      const label = `${meta.symbol}${layout.denomination}`;
      if (heldBundle) {
        const b = heldBundle;
        const wrongTray = b.currency !== layout.currency || b.denomination !== layout.denomination;
        if (wrongTray) {
          return {
            key: 'E',
            title: 'Wrong tray',
            detail: `This is the ${layout.currency} ${label} tray — your ${CURRENCY_META[b.currency].symbol}${b.denomination} notes belong in the ${CURRENCY_META[b.currency].code} ${CURRENCY_META[b.currency].symbol}${b.denomination} tray`,
            valid: false,
          };
        }
        const rejection = describeHeldRejection(b.currency, b.denomination, b.condition, b.inspected, b.count);
        if (rejection) return { key: 'E', title: `${label} tray · cannot deposit`, detail: rejection, valid: false };
        const after = layout.count + b.count;
        return {
          key: 'E',
          title: `Deposit ${b.count} notes into ${label} tray`,
          detail: `Tray ${layout.count} → ${after} notes · press Q to peel ${step} straight into the tray`,
          valid: true,
        };
      }
      if (heldLoose.length > 0) {
        const first = heldLoose[0];
        const wrongTray = first.currency !== layout.currency || first.denomination !== layout.denomination;
        if (wrongTray) {
          return {
            key: 'E',
            title: 'Wrong tray',
            detail: `Loose ${CURRENCY_META[first.currency].symbol}${first.denomination} bills belong in the ${CURRENCY_META[first.currency].code} ${CURRENCY_META[first.currency].symbol}${first.denomination} tray`,
            valid: false,
          };
        }
        const cond = stackCondition(heldLoose);
        const inspected = heldLoose.every((b) => b.inspected);
        const rejection = describeHeldRejection(first.currency, first.denomination, first.condition, inspected, heldLoose.length);
        if (rejection) return { key: 'E', title: `${label} tray · cannot deposit`, detail: rejection, valid: false };
        return {
          key: 'E',
          title: `Deposit ${heldLoose.length} loose bills into ${label} tray`,
          detail: `Tray ${layout.count} → ${layout.count + heldLoose.length} notes · Q peels ${Math.min(step, Math.max(1, heldLoose.length - 1))} at a time · ${cond.label}`,
          valid: true,
        };
      }
      if (layout.count <= 0) return null;
      return {
        key: 'E',
        title: `Pick up ${layout.count} × ${label} from tray`,
        detail: `${formatValue(layout.currency, layout.count * layout.denomination)} · strap before delivery`,
        valid: true,
      };
    }
    case 'wash': {
      if (heldBundle) {
        if (heldBundle.condition === 'clean') {
          return { key: 'E', title: 'Wash Station · already clean', detail: 'Save the water — sort or strap this bundle instead', valid: false };
        }
        if (heldBundle.condition === 'dirty') {
          return {
            key: 'E',
            title: `Wash ${heldBundle.count} grimy notes`,
            detail: 'Rinses grime off · counterfeit ink and dye stains get flagged, not cleaned',
            valid: true,
          };
        }
        return {
          key: 'E',
          title: 'Wash Station · will flag as fake',
          detail: `${CONDITION_LABEL[heldBundle.condition]} notes never rinse clean — use the Shredder instead`,
          valid: false,
        };
      }
      if (heldLoose.length > 0) {
        if (heldLoose.every((b) => b.condition === 'clean')) {
          return { key: 'E', title: 'Wash Station · already clean', detail: 'Loose bills are spotless', valid: false };
        }
        return {
          key: 'E',
          title: `Wash ${heldLoose.length} loose bills`,
          detail: 'Grime rinses off · fakes and dye stains get flagged for the shredder',
          valid: true,
        };
      }
      return { key: 'E', title: 'Wash Station', detail: 'Hold grimy notes, then press E to rinse them', valid: false };
    }
    case 'strapper': {
      if (heldBundle) {
        const meta = CURRENCY_META[heldBundle.currency];
        if (heldBundle.banded) {
          return { key: 'E', title: 'Already strapped', detail: 'This bundle is ready for the Delivery Chute', valid: false };
        }
        if (heldBundle.condition !== 'clean') {
          return {
            key: 'E',
            title: 'Counter & Strapper · will reject',
            detail: `${CONDITION_LABEL[heldBundle.condition]} notes buzz and come back unstrapped (value 0)`,
            valid: false,
          };
        }
        return {
          key: 'E',
          title: `Count & strap ${heldBundle.count} × ${meta.symbol}${heldBundle.denomination}`,
          detail: `Verifies ${formatValue(heldBundle.currency, heldBundle.count * heldBundle.denomination)} and snaps a band on it`,
          valid: true,
        };
      }
      if (heldLoose.length > 0) {
        const first = heldLoose[0];
        const meta = CURRENCY_META[first.currency];
        const cond = stackCondition(heldLoose);
        if (cond.cls !== 'good') {
          return {
            key: 'E',
            title: 'Counter & Strapper · will reject',
            detail: `${cond.label} loose bills buzz and come back loose`,
            valid: false,
          };
        }
        return {
          key: 'E',
          title: `Count & strap ${heldLoose.length} loose × ${meta.symbol}${first.denomination}`,
          detail: `Turns the loose stack into one banded bundle (${formatValue(first.currency, heldLoose.length * first.denomination)})`,
          valid: true,
        };
      }
      return { key: 'E', title: 'Counter & Strapper', detail: 'Hold clean notes or a sorted tray stack, then press E', valid: false };
    }
    case 'shredder': {
      if (heldBundle) {
        const meta = CURRENCY_META[heldBundle.currency];
        const good = heldBundle.condition !== 'clean';
        return {
          key: 'E',
          title: `Shred ${heldBundle.count} × ${meta.symbol}${heldBundle.denomination}`,
          detail: good
            ? `${CONDITION_LABEL[heldBundle.condition]} notes destroyed for good`
            : 'WARNING: clean notes would be wasted',
          valid: true,
        };
      }
      if (heldLoose.length > 0) {
        const fake = heldLoose.filter((b) => b.condition !== 'clean').length;
        return {
          key: 'E',
          title: `Shred ${heldLoose.length} loose bills`,
          detail: fake === heldLoose.length ? 'All contaminated — destroy them' : `${heldLoose.length - fake} clean bill(s) would be wasted`,
          valid: true,
        };
      }
      return { key: 'E', title: 'Shredder', detail: 'Hold fakes, dye-stained notes or rejects to destroy them', valid: false };
    }
    case 'chute': {
      const base = 'Exact contract mix · clean · strapped';
      if (!heldBundle) {
        if (heldLoose.length > 0) {
          return { key: 'E', title: 'Delivery Chute · strap first', detail: 'Loose bills must be banded at the Counter & Strapper', valid: false };
        }
        return {
          key: 'E',
          title: 'Delivery Chute',
          detail: state.phase === 'active' ? base : 'No active contract — bags arrive with the next job',
          valid: false,
        };
      }
      const b = heldBundle;
      const meta = CURRENCY_META[b.currency];
      const label = `${meta.symbol}${b.denomination}`;
      const contract = state.contract;
      if (state.phase !== 'active' || !contract) {
        return { key: 'E', title: 'Delivery Chute · closed', detail: 'Wait for the next contract to start', valid: false };
      }
      if (b.condition !== 'clean') {
        return { key: 'E', title: 'Scanner rejects contaminated notes', detail: `${CONDITION_LABEL[b.condition]} notes go to the Shredder, not the chute`, valid: false };
      }
      if (!b.banded) {
        return { key: 'E', title: 'Delivery Chute · not strapped', detail: 'Band this bundle at the Counter & Strapper first', valid: false };
      }
      const need = contract.mix.find((m) => m.currency === b.currency && m.denomination === b.denomination);
      if (!need) {
        return { key: 'E', title: `Contract does not need ${label}`, detail: 'Check the contract board (Tab) for the exact mix', valid: false };
      }
      const remaining = need.count - deliveredCount(contract, need);
      if (remaining <= 0) {
        return { key: 'E', title: `${label} already fully delivered`, detail: 'Nothing more of this denomination is needed', valid: false };
      }
      if (b.count > remaining) {
        return {
          key: 'E',
          title: `Too many notes for this contract`,
          detail: `Only ${remaining} more ${label} needed — pick up a tray stack and press Q to peel notes off first`,
          valid: false,
        };
      }
      return {
        key: 'E',
        title: `Deliver ${b.count} × ${label} · ${formatValue(b.currency, b.count * b.denomination)}`,
        detail: `${remaining - b.count} more ${label} needed after this drop`,
        valid: true,
      };
    }
    case 'uvlamp': {
      return {
        key: 'U',
        title: `Turn UV lamp ${state.uvOn ? 'off' : 'on'}`,
        detail: 'Violet light reveals counterfeit ink, dye stains and wash residue',
        valid: true,
      };
    }
    case 'board': {
      return {
        key: 'Tab',
        title: 'Contract board',
        detail: 'Full job details, mix progress and next offers · Tab or Esc to close',
        valid: false,
      };
    }
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Contextual next-step hint
// ---------------------------------------------------------------------------

export function nextHint(state: GameState): string {
  const heldBundle = getHeldBundle(state);
  const heldLoose = getHeldLoose(state);
  const meta = (c: keyof typeof CURRENCY_META) => CURRENCY_META[c];
  if (state.job) {
    return `Station running — wait for the ${STATION_LABEL[state.job.station].toLowerCase()} to finish.`;
  }
  if (heldBundle) {
    const label = `${meta(heldBundle.currency).symbol}${heldBundle.denomination}`;
    if (heldBundle.condition === 'counterfeit' || heldBundle.condition === 'marked') {
      return heldBundle.inspected || heldBundle.flagged
        ? `Contaminated ${label} notes — carry them to the Shredder on the right of the table.`
        : `Hold ${label} under the UV lamp (U) before sorting, washing or strapping it.`;
    }
    if (heldBundle.condition === 'dirty') {
      return `Grimy ${label} notes — take them to the Wash Station in the back-left corner.`;
    }
    if (!heldBundle.inspected) {
      return `Flip the UV lamp (U) to clear these ${label} notes for sorting.`;
    }
    if (!heldBundle.banded) {
      return `Aim at the matching tray and press E to deposit, or take it to the Counter & Strapper. Q peels notes off.`;
    }
    return `Strapped and clean — feed it into the Delivery Chute on the right wall.`;
  }
  if (heldLoose.length > 0) {
    const first = heldLoose[0];
    const cond = stackCondition(heldLoose);
    const label = `${meta(first.currency).symbol}${first.denomination}`;
    if (cond.cls === 'bad' && heldLoose.every((b) => b.inspected || b.flagged)) {
      return `Contaminated loose ${label} bills — shred them, or split clean bills off first.`;
    }
    if (cond.cls === 'warn') return `Loose ${label} bills are grimy — wash them at the Wash Station.`;
    if (!heldLoose.every((b) => b.inspected)) return `Tap RMB or press U to UV-clear these loose bills.`;
    return `Aim at the ${label} tray and press E to deposit the loose stack — Q peels part of it off.`;
  }
  if (state.phase === 'completed') return 'Payout sent. Breathe — the next contract lands in a moment.';
  if (state.phase === 'failed') return 'Shift expired. The next contract is on its way — reset and attack it.';
  if (state.phase !== 'active') return 'Check the contract board and get ready.';

  const tableBundles = state.bundles.filter((b) => b.place.zone !== 'hand' && b.place.zone !== 'job');
  const tableLoose = state.loose.filter((l) => l.place.zone !== 'hand' && l.place.zone !== 'job');
  const bags = state.bags.length;
  const traysFull = state.slots.filter((s) => s.count > 0);

  if (tableBundles.length === 0 && tableLoose.length === 0 && traysFull.length === 0) {
    if (bags > 0) return 'Open a sealed cash bag on the Supply Cart (back-left, E) to spill bundles onto the Intake mat.';
    if (state.phase === 'active') return 'Table is empty — request a resupply at the Supply Cart (E).';
  }
  if (state.loose.some((l) => l.place.zone !== 'job' && l.place.zone !== 'hand' && l.condition !== 'clean')) {
    return 'Grimy loose bills are on the table — pick them up and wash them.';
  }
  if (tableBundles.some((b) => b.condition === 'dirty')) {
    return 'Grimy bundles on the intake mat — pick one up (E) and take it to the Wash Station.';
  }
  if (traysFull.length > 0 && tableBundles.length === 0 && tableLoose.length === 0) {
    return 'Tray stack ready — pick it up (E), strap it at the Counter & Strapper, then deliver to the Chute.';
  }
  if (tableBundles.length > 0) {
    const b = tableBundles[0];
    return `Pick up a bundle from the table (E). Press U to switch on the UV lamp and clear it before sorting.`;
  }
  return 'Deliver strapped bundles to the Delivery Chute on the right wall. Tab shows the full board.';
}

// ---------------------------------------------------------------------------
// DOM UI controller
// ---------------------------------------------------------------------------

export class GameUI {
  private readonly actions: UIActions;
  private readonly hud: HTMLElement;
  private readonly fx: HTMLElement;
  private readonly menuLayer: HTMLElement;
  private readonly debugEl: HTMLElement;

  private readonly sig = new Map<string, string>();
  private readonly toasts: HTMLElement[] = [];
  private resultTimer = 0;
  private quality: Quality = 'medium';
  private muted = false;
  private volume = 0.72;
  private pauseOpen = false;

  // HUD refs
  private r!: {
    contractTitle: HTMLElement;
    contractClient: HTMLElement;
    contractOrdinal: HTMLElement;
    contractMix: HTMLElement;
    contractPayout: HTMLElement;
    contractCard: HTMLElement;
    timer: HTMLElement;
    timerFill: HTMLElement;
    timerWrap: HTMLElement;
    phaseNote: HTMLElement;
    uvChip: HTMLElement;
    bagChip: HTMLElement;
    modeChip: HTMLElement;
    bank: HTMLElement;
    rank: HTMLElement;
    rep: HTMLElement;
    repFill: HTMLElement;
    ecoJobs: HTMLElement;
    ecoFakes: HTMLElement;
    held: HTMLElement;
    hintStep: HTMLElement;
    hintText: HTMLElement;
    prompt: HTMLElement;
    job: HTMLElement;
    jobLabel: HTMLElement;
    jobFill: HTMLElement;
    jobPct: HTMLElement;
    toasts: HTMLElement;
    result: HTMLElement;
    contractProgressFill: HTMLElement;
  };

  // Menu refs
  private titleScreen!: HTMLElement;
  private pauseScreen!: HTMLElement;
  private pauseKicker!: HTMLElement;
  private pauseTitle!: HTMLElement;
  private pauseBoard!: HTMLElement;
  private pauseStats!: HTMLElement;
  private pauseUpcoming!: HTMLElement;
  private pauseQualityBlurb!: HTMLElement;
  private titleQualityBlurb!: HTMLElement;
  private volumeInput!: HTMLInputElement;
  private contextOverlay!: HTMLElement;

  constructor(actions: UIActions) {
    this.actions = actions;
    this.hud = q(document, '#hud');
    this.fx = q(document, '#fx-layers');
    this.menuLayer = q(document, '#menu-layer');
    this.debugEl = q(document, '#debug');

    this.buildFx();
    this.buildHud();
    this.buildMenus();
    this.bindEvents();
  }

  // ---------------- construction ----------------

  private buildFx(): void {
    this.fx.innerHTML = `
      <div class="fx-vignette"></div>
      <div class="fx-uv"></div>
      <div class="fx-uvbeam"></div>
      <div class="fx-grain"></div>
      <div class="fx-inspect-frame">
        <i class="bar top"></i>
        <i class="bar bottom"></i>
        <span class="corner tl"></span><span class="corner tr"></span>
        <span class="corner bl"></span><span class="corner br"></span>
        <div class="inspect-caption"><b>INSPECTION</b><span>MOVE MOUSE TO ROTATE · RELEASE RMB TO LOWER</span></div>
      </div>
      <div class="fx-focus-frame">
        <span class="focus-corner tl"></span><span class="focus-corner tr"></span>
        <span class="focus-corner bl"></span><span class="focus-corner br"></span>
        <div class="focus-caption"><b>STATION FOCUS</b><span>F OR ESC TO STEP BACK</span></div>
      </div>
    `;
  }

  private qualityChipsHtml(): string {
    return QUALITIES.map(
      (q) => `<button type="button" class="chip" data-quality="${q}">${QUALITY_PRESETS[q].label.toUpperCase()}</button>`,
    ).join('');
  }

  private buildHud(): void {
    this.hud.innerHTML = `
      <div class="hud-wrap">
        <section class="hud-panel hud-contract" id="hud-contract-card">
          <div class="panel-head">
            <span class="panel-kicker">ACTIVE CONTRACT</span>
            <span class="panel-ord" id="hud-contract-ord">#001</span>
          </div>
          <div class="contract-title" id="hud-contract-title">—</div>
          <div class="contract-client" id="hud-contract-client">—</div>
          <div class="mix-list" id="hud-contract-mix"></div>
          <div class="contract-progress"><i id="hud-contract-progress-fill"></i></div>
          <div class="contract-foot">
            <span class="payout" id="hud-contract-payout">$0</span>
            <span class="contract-foot-note">payout + speed bonus</span>
          </div>
        </section>

        <div class="hud-top-center">
          <div class="hud-timer" id="hud-timer-wrap">
            <div class="timer-row">
              <span class="timer-label">SHIFT TIMER</span>
              <span class="timer-value" id="hud-timer">5:00</span>
            </div>
            <div class="timer-bar"><i id="hud-timer-fill"></i></div>
            <div class="phase-note" id="hud-phase-note"></div>
          </div>
          <div class="hud-status-row">
            <span class="hud-chip" id="hud-uv-chip">UV OFF</span>
            <span class="hud-chip" id="hud-bag-chip">BAGS 0</span>
            <span class="hud-chip" id="hud-mode-chip">FPP</span>
          </div>
        </div>

        <section class="hud-panel hud-economy">
          <div class="eco-top">
            <div>
              <div class="panel-kicker">TAKE-HOME BANK</div>
              <div class="eco-bank" id="hud-bank">$0</div>
            </div>
            <div class="eco-rep-box">
              <div class="eco-rep" id="hud-rep">REP 12</div>
              <div class="eco-rank" id="hud-rank">Rookie</div>
            </div>
          </div>
          <div class="eco-bar"><i id="hud-rep-fill"></i></div>
          <div class="eco-chips">
            <span id="hud-eco-jobs">JOBS 0</span>
            <span id="hud-eco-fakes">FAKES 0</span>
          </div>
        </section>

        <div class="hud-hint" id="hud-hint">
          <span class="hint-step" id="hud-hint-step">NEXT</span>
          <span class="hint-text" id="hud-hint-text"></span>
        </div>

        <section class="hud-panel hud-held" id="hud-held"></section>

        <div class="hud-job" id="hud-job">
          <div class="job-row">
            <span class="job-label" id="hud-job-label">STATION</span>
            <span class="job-pct" id="hud-job-pct">0%</span>
          </div>
          <div class="job-bar"><i id="hud-job-fill"></i></div>
        </div>

        <div class="hud-crosshair" aria-hidden="true">
          <i class="ch-dot"></i>
          <i class="ch-t"></i><i class="ch-r"></i><i class="ch-b"></i><i class="ch-l"></i>
        </div>
        <div class="hud-prompt" id="hud-prompt"></div>

        <div class="hud-controls">
          <span><kbd>WASD</kbd> move</span>
          <span><kbd>Shift</kbd> sprint</span>
          <span><kbd>Space</kbd> jump</span>
          <span><kbd>E</kbd> / <kbd>LMB</kbd> interact</span>
          <span><kbd>RMB</kbd> hold inspect · tap UV</span>
          <span><kbd>U</kbd> UV lamp</span>
          <span><kbd>Q</kbd> split · <kbd>wheel</kbd> step</span>
          <span><kbd>R</kbd> rotate</span>
          <span><kbd>G</kbd> set down</span>
          <span><kbd>F</kbd> station focus</span>
          <span><kbd>Tab</kbd> / <kbd>Esc</kbd> pause + board</span>
        </div>

        <div class="hud-toasts" id="hud-toasts"></div>
        <div class="hud-result" id="hud-result"></div>
      </div>
    `;

    this.r = {
      contractTitle: q(this.hud, '#hud-contract-title'),
      contractClient: q(this.hud, '#hud-contract-client'),
      contractOrdinal: q(this.hud, '#hud-contract-ord'),
      contractMix: q(this.hud, '#hud-contract-mix'),
      contractPayout: q(this.hud, '#hud-contract-payout'),
      contractCard: q(this.hud, '#hud-contract-card'),
      timer: q(this.hud, '#hud-timer'),
      timerFill: q(this.hud, '#hud-timer-fill'),
      timerWrap: q(this.hud, '#hud-timer-wrap'),
      phaseNote: q(this.hud, '#hud-phase-note'),
      uvChip: q(this.hud, '#hud-uv-chip'),
      bagChip: q(this.hud, '#hud-bag-chip'),
      modeChip: q(this.hud, '#hud-mode-chip'),
      bank: q(this.hud, '#hud-bank'),
      rank: q(this.hud, '#hud-rank'),
      rep: q(this.hud, '#hud-rep'),
      repFill: q(this.hud, '#hud-rep-fill'),
      ecoJobs: q(this.hud, '#hud-eco-jobs'),
      ecoFakes: q(this.hud, '#hud-eco-fakes'),
      held: q(this.hud, '#hud-held'),
      hintStep: q(this.hud, '#hud-hint-step'),
      hintText: q(this.hud, '#hud-hint-text'),
      prompt: q(this.hud, '#hud-prompt'),
      job: q(this.hud, '#hud-job'),
      jobLabel: q(this.hud, '#hud-job-label'),
      jobFill: q(this.hud, '#hud-job-fill'),
      jobPct: q(this.hud, '#hud-job-pct'),
      toasts: q(this.hud, '#hud-toasts'),
      result: q(this.hud, '#hud-result'),
      contractProgressFill: q(this.hud, '#hud-contract-progress-fill'),
    };
  }

  private buildMenus(): void {
    this.menuLayer.innerHTML = `
      <div class="menu-screen" id="title-screen">
        <div class="title-grid-bg"></div>
        <div class="title-wrap">
          <div class="title-kicker"><i class="pulse-dot"></i> NIGHT SHIFT · BACKROOM 4 · 03:17</div>
          <h1 class="title-main">CLEAN<span>CASH</span></h1>
          <div class="title-sub">// AFTER HOURS</div>
          <p class="title-lede">
            The bags hit the cart at 3 a.m. Wash the grime off, burn the fakes under UV, sort every note
            into its tray, strap it tight and send it up the tube before the client calls.
          </p>
          <div class="title-actions">
            <button type="button" class="btn btn-primary btn-big" data-action="start">CLOCK IN <span class="btn-key">▸</span></button>
            <button type="button" class="btn btn-ghost" data-action="toggle-briefing" id="btn-briefing">HIDE BRIEFING</button>
            <button type="button" class="btn btn-ghost" data-action="mute" id="btn-title-mute">SOUND: ON</button>
          </div>
          <div class="title-quality">
            <span class="label">GRAPHICS</span>
            <div class="chips">${this.qualityChipsHtml()}</div>
            <span class="quality-blurb" id="title-quality-blurb"></span>
          </div>

          <div class="title-briefing" id="title-briefing">
            <div class="title-card">
              <h3>THE JOB</h3>
              <ol class="steps">
                <li><b>Open bags</b><span>Sealed cash bags sit on the Supply Cart, back-left. Open one to spill bundles onto the Intake mat.</span></li>
                <li><b>Inspect under UV</b><span>Press U. Clean notes glow faintly, counterfeits burn bright, dye stains and residue show as marks.</span></li>
                <li><b>Wash the grime</b><span>Feed grimy bundles into the Wash Station. Fakes get flagged, never cleaned.</span></li>
                <li><b>Sort into trays</b><span>Deposit clean, UV-cleared notes into the matching currency &amp; denomination tray. Q peels 1 / 5 / 10 notes off.</span></li>
                <li><b>Count &amp; strap</b><span>Pick up a tray stack and run it through the Counter &amp; Strapper. Fakes buzz and bounce back.</span></li>
                <li><b>Deliver</b><span>Send strapped bundles up the chute on the right wall — exact mix only. Beat the timer for a speed bonus.</span></li>
              </ol>
            </div>
            <div class="title-card">
              <h3>CONTROLS</h3>
              <div class="keygrid">
                <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></span><em>Walk</em>
                <span><kbd>Mouse</kbd></span><em>Look around</em>
                <span><kbd>Shift</kbd></span><em>Sprint</em>
                <span><kbd>Space</kbd></span><em>Jump</em>
                <span><kbd>E</kbd> / <kbd>LMB</kbd></span><em>Interact / pick up / deposit</em>
                <span><kbd>RMB</kbd> hold</span><em>Inspect &amp; rotate held item</em>
                <span><kbd>RMB</kbd> tap / <kbd>U</kbd></span><em>Toggle UV lamp</em>
                <span><kbd>Q</kbd> + <kbd>wheel</kbd></span><em>Peel 1 / 5 / 10 notes off</em>
                <span><kbd>R</kbd></span><em>Rotate held item 90°</em>
                <span><kbd>G</kbd></span><em>Set held item on the inspection pad</em>
                <span><kbd>F</kbd></span><em>Station focus camera · Esc steps back</em>
                <span><kbd>Tab</kbd> / <kbd>Esc</kbd></span><em>Pause + contract board</em>
                <span><kbd>F3</kbd></span><em>Debug overlay</em>
              </div>
            </div>
            <div class="title-card">
              <h3>SHIFT NOTES</h3>
              <ul class="notes">
                <li>Only <b>clean, UV-cleared</b> notes go in trays. Counterfeits and dye-stained notes go to the Shredder.</li>
                <li>The Strapper verifies every note. Dirty or fake bundles get buzzed and returned.</li>
                <li>Overfilling a contract with the wrong count gets rejected — peel the right amount with <kbd>Q</kbd>.</li>
                <li>Timer expiry costs reputation. Three clean shifts in a row and nobody asks questions.</li>
                <li>Zero downloads: every texture, sign, and sound is generated in code.</li>
              </ul>
            </div>
          </div>

          <div class="title-foot">
            Best with mouse + keyboard · Click <b>CLOCK IN</b> to capture the mouse; if capture is blocked, arrow keys still turn the camera.
            Arrow keys / WASD work everywhere. Press <kbd>F3</kbd> in game for performance stats.
          </div>
        </div>
      </div>

      <div class="menu-screen hidden" id="pause-screen">
        <div class="pause-wrap">
          <div class="pause-head">
            <div>
              <div class="pause-kicker" id="pause-kicker">SHIFT BREAK</div>
              <h2 class="pause-title" id="pause-title">PAUSED</h2>
            </div>
            <button type="button" class="btn btn-primary" data-action="resume">BACK TO WORK <span class="btn-key">ESC</span></button>
          </div>
          <div class="pause-cols">
            <div class="pause-left">
              <div class="pause-board" id="pause-board"></div>
              <div class="pause-options">
                <div class="pause-opt-row">
                  <span class="label">GRAPHICS</span>
                  <div class="chips">${this.qualityChipsHtml()}</div>
                  <span class="quality-blurb" id="pause-quality-blurb"></span>
                </div>
                <div class="pause-opt-row">
                  <span class="label">MASTER VOLUME</span>
                  <input type="range" id="pause-volume" min="0" max="100" step="1" value="72" aria-label="Master volume" />
                  <span class="vol-readout" id="pause-vol-readout">72%</span>
                  <button type="button" class="btn btn-small" data-action="mute" id="btn-pause-mute">SOUND: ON</button>
                </div>
                <div class="pause-opt-row">
                  <span class="label">SHIFT</span>
                  <button type="button" class="btn btn-small btn-danger" data-action="restart">ABANDON &amp; RESTART</button>
                  <span class="opt-note">Resets contract, bank, trays and rank.</span>
                </div>
              </div>
            </div>
            <div class="pause-right">
              <div class="pause-card" id="pause-stats"></div>
              <div class="pause-card" id="pause-upcoming"></div>
              <div class="pause-card pause-keys">
                <h3>QUICK KEYS</h3>
                <div class="keygrid compact">
                  <span><kbd>E</kbd> / <kbd>LMB</kbd></span><em>Interact</em>
                  <span><kbd>U</kbd> / tap <kbd>RMB</kbd></span><em>UV lamp</em>
                  <span>hold <kbd>RMB</kbd></span><em>Inspect item</em>
                  <span><kbd>Q</kbd> + <kbd>wheel</kbd></span><em>Peel 1 / 5 / 10</em>
                  <span><kbd>F</kbd></span><em>Station focus</em>
                  <span><kbd>G</kbd> · <kbd>R</kbd></span><em>Set down · rotate</em>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="context-overlay hidden" id="context-overlay">
        <div class="context-card">
          <div class="context-spinner"></div>
          <h2>GRAPHICS CONTEXT LOST</h2>
          <p id="context-text">The browser is restoring the WebGL context. Your shift is paused and safe.</p>
        </div>
      </div>
    `;

    this.titleScreen = q(this.menuLayer, '#title-screen');
    this.pauseScreen = q(this.menuLayer, '#pause-screen');
    this.pauseKicker = q(this.menuLayer, '#pause-kicker');
    this.pauseTitle = q(this.menuLayer, '#pause-title');
    this.pauseBoard = q(this.menuLayer, '#pause-board');
    this.pauseStats = q(this.menuLayer, '#pause-stats');
    this.pauseUpcoming = q(this.menuLayer, '#pause-upcoming');
    this.pauseQualityBlurb = q(this.menuLayer, '#pause-quality-blurb');
    this.titleQualityBlurb = q(this.menuLayer, '#title-quality-blurb');
    this.volumeInput = q<HTMLInputElement>(this.menuLayer, '#pause-volume');
    this.contextOverlay = q(this.menuLayer, '#context-overlay');
  }

  private bindEvents(): void {
    this.menuLayer.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const qualityBtn = target.closest<HTMLElement>('[data-quality]');
      if (qualityBtn) {
        const quality = qualityBtn.dataset.quality as Quality;
        if (QUALITIES.includes(quality)) this.actions.onQuality(quality);
        return;
      }
      const actionBtn = target.closest<HTMLElement>('[data-action]');
      if (!actionBtn) return;
      switch (actionBtn.dataset.action) {
        case 'start':
          this.actions.onStart();
          break;
        case 'resume':
          this.actions.onResume();
          break;
        case 'restart':
          this.actions.onRestart();
          break;
        case 'mute':
          this.actions.onToggleMute();
          break;
        case 'toggle-briefing': {
          const briefing = q<HTMLElement>(this.menuLayer, '#title-briefing');
          const hidden = briefing.classList.toggle('collapsed');
          actionBtn.textContent = hidden ? 'SHOW BRIEFING' : 'HIDE BRIEFING';
          break;
        }
        default:
          break;
      }
    });
    this.volumeInput.addEventListener('input', () => {
      const v = Math.max(0, Math.min(100, Number(this.volumeInput.value))) / 100;
      this.actions.onVolume(v);
    });
  }

  // ---------------- menus ----------------

  refreshQuality(quality: Quality): void {
    this.quality = quality;
    const preset = QUALITY_PRESETS[quality];
    for (const btn of Array.from(this.menuLayer.querySelectorAll<HTMLElement>('[data-quality]'))) {
      btn.classList.toggle('active', btn.dataset.quality === quality);
    }
    const text = `${preset.blurb}. Applies now; texture detail refreshes on reload.`;
    this.titleQualityBlurb.textContent = text;
    this.pauseQualityBlurb.textContent = text;
  }

  setAudio(muted: boolean, volume: number): void {
    this.muted = muted;
    this.volume = volume;
    const label = muted ? 'SOUND: OFF' : `SOUND: ${Math.round(volume * 100)}%`;
    const titleBtn = this.menuLayer.querySelector<HTMLElement>('#btn-title-mute');
    const pauseBtn = this.menuLayer.querySelector<HTMLElement>('#btn-pause-mute');
    if (titleBtn) titleBtn.textContent = label;
    if (pauseBtn) pauseBtn.textContent = muted ? 'SOUND: OFF' : 'SOUND: ON';
    this.volumeInput.value = String(Math.round(volume * 100));
    const readout = this.menuLayer.querySelector<HTMLElement>('#pause-vol-readout');
    if (readout) readout.textContent = `${Math.round(volume * 100)}%`;
    void this.muted;
  }

  showTitle(): void {
    this.titleScreen.classList.remove('hidden');
    this.pauseScreen.classList.add('hidden');
    this.hud.classList.add('hidden');
    this.pauseOpen = false;
    document.body.classList.remove('paused', 'in-game', 'uv-on', 'inspecting', 'focus-mode', 'has-prompt', 'prompt-invalid', 'prompt-valid');
    document.body.classList.add('title-open');
    this.clearPrompt();
    this.hideResult();
  }

  showHudOnly(): void {
    this.titleScreen.classList.add('hidden');
    this.pauseScreen.classList.add('hidden');
    this.hud.classList.remove('hidden');
    this.pauseOpen = false;
    document.body.classList.remove('title-open', 'paused');
    document.body.classList.add('in-game');
  }

  showPause(state: GameState, mode: 'pause' | 'board'): void {
    this.pauseKicker.textContent = mode === 'board' ? 'CONTRACT BOARD' : 'SHIFT BREAK';
    this.pauseTitle.textContent = mode === 'board' ? 'THE PAPER TRAIL' : 'PAUSED';
    this.renderPause(state);
    this.titleScreen.classList.add('hidden');
    this.pauseScreen.classList.remove('hidden');
    this.pauseOpen = true;
    document.body.classList.add('paused');
    document.body.classList.remove('uv-on', 'inspecting', 'focus-mode', 'has-prompt', 'prompt-invalid', 'prompt-valid');
  }

  hideMenus(): void {
    this.titleScreen.classList.add('hidden');
    this.pauseScreen.classList.add('hidden');
    this.pauseOpen = false;
    document.body.classList.remove('paused');
  }

  get isPauseOpen(): boolean {
    return this.pauseOpen;
  }

  showContextLost(show: boolean): void {
    this.contextOverlay.classList.toggle('hidden', !show);
  }

  private mixRow(item: ContractMixItem, contract: GameState['contract']): string {
    const got = contract ? deliveredCount(contract, item) : 0;
    const done = got >= item.count;
    const pct = Math.min(100, (got / Math.max(1, item.count)) * 100);
    const meta = cMeta(item.currency);
    return `
      <div class="mix-row ${done ? 'done' : ''}">
        <div class="mix-row-top">
          <span class="mix-label"><b style="color:${meta.accent}">${meta.code}</b> ${item.count} × ${meta.symbol}${item.denomination}</span>
          <span class="mix-got">${got} / ${item.count}</span>
        </div>
        <div class="mix-bar"><i style="width:${pct}%"></i></div>
      </div>
    `;
  }

  private renderPause(state: GameState): void {
    const c = state.contract;
    const eco = state.economy;
    const phase = state.phase;
    if (c) {
      const progress = contractProgress(c);
      const meta = cMeta(c.currency);
      const phaseLabel =
        phase === 'completed' ? 'COMPLETED — PAYOUT SENT' : phase === 'failed' ? 'EXPIRED' : phase === 'active' ? 'IN PROGRESS' : 'STANDBY';
      this.pauseBoard.innerHTML = `
        <div class="board-top">
          <span class="board-kicker">JOB #${String(c.ordinal + 1).padStart(3, '0')} · TIER ${c.tier} · <b style="color:${meta.accent}">${meta.code}</b></span>
          <span class="board-phase phase-${phase}">${phaseLabel}</span>
        </div>
        <div class="board-title">${esc(c.title)}</div>
        <div class="board-client">${esc(c.client)}</div>
        <p class="board-flavor">“${esc(c.flavor)}”</p>
        <div class="mix-list">${c.mix.map((m) => this.mixRow(m, c)).join('')}</div>
        <div class="board-meta">
          <div><span class="label">PAYOUT</span><b>${formatMoney(c.payout)}</b></div>
          <div><span class="label">SPEED BONUS</span><b class="good">+${formatMoney(c.timeBonus)}</b></div>
          <div><span class="label">REPUTATION</span><b class="amber">+${c.reputation}</b></div>
          <div><span class="label">TIME LEFT</span><b class="${c.timeLeft < 45 ? 'bad' : 'amber'}">${phase === 'active' ? formatTime(c.timeLeft) : '—'}</b></div>
        </div>
        <div class="board-progress-line">
          <span>${progress.delivered} / ${progress.required} notes delivered</span>
          <span>${Math.round(progress.ratio * 100)}%</span>
        </div>
        <div class="contract-progress"><i style="width:${progress.ratio * 100}%"></i></div>
      `;
    } else {
      this.pauseBoard.innerHTML = `
        <div class="board-title">Waiting for the next job…</div>
        <p class="board-flavor">Clock in to receive your first contract and a fresh cart of cash bags.</p>
      `;
    }

    const rank = getRank(eco.reputation);
    this.pauseStats.innerHTML = `
      <h3>SHIFT LEDGER</h3>
      <div class="stat-grid">
        <div><span class="label">BANK</span><b class="good">${formatMoney(eco.bank)}</b></div>
        <div><span class="label">REPUTATION</span><b class="amber">${eco.reputation} · ${esc(rank.name)}</b></div>
        <div><span class="label">CONTRACTS DONE</span><b>${eco.completed}</b></div>
        <div><span class="label">EXPIRED</span><b class="${eco.failed > 0 ? 'bad' : ''}">${eco.failed}</b></div>
        <div><span class="label">TOTAL EARNED</span><b>${formatMoney(eco.totalEarned)}</b></div>
        <div><span class="label">SPEED BONUSES</span><b>${formatMoney(eco.timeBonusEarned)}</b></div>
        <div><span class="label">NOTES CLEANED</span><b>${eco.cleanNotes.toLocaleString('en-US')}</b></div>
        <div><span class="label">FAKES DESTROYED</span><b>${eco.fakesDestroyed.toLocaleString('en-US')}</b></div>
        <div><span class="label">CLEAN NOTES WASTED</span><b class="${eco.wastedNotes > 0 ? 'bad' : ''}">${eco.wastedNotes}</b></div>
        <div><span class="label">BEST SHIFT</span><b>${formatMoney(eco.bestPayout)}</b></div>
      </div>
      <div class="rank-next">${rank.next !== null ? `Next rank at ${rank.next} REP · ${Math.round(rank.progress * 100)}% there` : 'Top rank reached — ghost of the ledger.'}</div>
    `;

    const offers = upcomingOffers(state, 2);
    this.pauseUpcoming.innerHTML = `
      <h3>ON DECK</h3>
      ${offers
        .map(
          (o) => `
          <div class="offer-row">
            <div class="offer-main">
              <span class="offer-title">${esc(o.title)}</span>
              <span class="offer-client">${esc(o.client)} · Tier ${o.tier}</span>
            </div>
            <div class="offer-side">
              <span class="offer-pay">${formatMoney(o.payout)}</span>
              <span class="offer-need">${o.mix.map((m) => `${m.count} × ${cMeta(m.currency).symbol}${m.denomination}`).join(' + ')}</span>
            </div>
          </div>`,
        )
        .join('')}
    `;
  }

  // ---------------- HUD updates ----------------

  private put(key: string, value: string, apply: (v: string) => void): void {
    if (this.sig.get(key) === value) return;
    this.sig.set(key, value);
    apply(value);
  }

  private clearPrompt(): void {
    this.r.prompt.classList.remove('visible', 'valid', 'invalid');
    document.body.classList.remove('has-prompt', 'prompt-invalid', 'prompt-valid');
  }

  private updateHeldCard(state: GameState): void {
    const bundle = getHeldBundle(state);
    const loose = getHeldLoose(state);
    const step = getSplitStep(state);

    let key: string;
    let html: string;
    if (bundle) {
      const meta = cMeta(bundle.currency);
      const cond = bundleCondition(bundle);
      key = `b:${bundle.id}:${bundle.count}:${bundle.condition}:${bundle.banded}:${bundle.inspected}:${bundle.flagged}:${step}`;
      const inspectedCls = bundle.inspected ? 'good' : 'neutral';
      const inspectedLabel = bundle.inspected ? 'UV CLEARED' : 'NOT SCANNED';
      html = `
        <div class="held-head"><span class="panel-kicker">IN HAND</span><span class="held-value">${formatValue(bundle.currency, bundle.count * bundle.denomination)}</span></div>
        <div class="held-main-row">
          <div class="held-cash" style="--c:${meta.accent};--tint:${meta.tint}">
            <span class="held-code">${meta.code}</span>
            <b>${meta.symbol}${bundle.denomination}</b>
          </div>
          <div class="held-info">
            <div class="held-title">${bundle.count} ${bundle.count === 1 ? 'note' : 'notes'}</div>
            <div class="held-sub">${meta.name}${bundle.banded ? ' · strapped' : ' · loose bundle'}</div>
          </div>
        </div>
        <div class="held-badges">
          <span class="badge ${cond.cls}">${cond.label}</span>
          <span class="badge ${inspectedCls}">${inspectedLabel}</span>
          ${bundle.banded ? '<span class="badge band">BANDED</span>' : ''}
          ${bundle.flagged ? '<span class="badge bad">WASH FLAGGED</span>' : ''}
        </div>
        <div class="held-split">
          <span class="held-split-label">PEEL STEP <kbd>Q</kbd></span>
          <div class="split-chips">${SPLIT_STEPS_UI.map((n) => `<span class="split-chip ${n === step ? 'active' : ''}">${n}</span>`).join('')}</div>
          <span class="held-wheel">wheel</span>
        </div>
      `;
    } else if (loose.length > 0) {
      const first = loose[0];
      const meta = cMeta(first.currency);
      const cond = stackCondition(loose);
      const inspected = loose.every((b) => b.inspected);
      key = `l:${first.stackId}:${loose.length}:${cond.label}:${inspected}:${step}`;
      html = `
        <div class="held-head"><span class="panel-kicker">IN HAND</span><span class="held-value">${formatValue(first.currency, loose.length * first.denomination)}</span></div>
        <div class="held-main-row">
          <div class="held-cash" style="--c:${meta.accent};--tint:${meta.tint}">
            <span class="held-code">${meta.code}</span>
            <b>${meta.symbol}${first.denomination}</b>
          </div>
          <div class="held-info">
            <div class="held-title">${loose.length} loose ${loose.length === 1 ? 'bill' : 'bills'}</div>
            <div class="held-sub">${meta.name} · unsorted stack</div>
          </div>
        </div>
        <div class="held-badges">
          <span class="badge ${cond.cls}">${cond.label}</span>
          <span class="badge ${inspected ? 'good' : 'neutral'}">${inspected ? 'UV CLEARED' : 'NOT SCANNED'}</span>
        </div>
        <div class="held-split">
          <span class="held-split-label">PEEL STEP <kbd>Q</kbd></span>
          <div class="split-chips">${SPLIT_STEPS_UI.map((n) => `<span class="split-chip ${n === step ? 'active' : ''}">${n}</span>`).join('')}</div>
          <span class="held-wheel">wheel</span>
        </div>
      `;
    } else {
      key = `empty:${step}`;
      html = `
        <div class="held-head"><span class="panel-kicker">IN HAND</span><span class="held-value dim">EMPTY</span></div>
        <div class="held-empty">Pick up a bundle from the intake mat, or open a cash bag on the Supply Cart.</div>
        <div class="held-split">
          <span class="held-split-label">PEEL STEP <kbd>Q</kbd></span>
          <div class="split-chips">${SPLIT_STEPS_UI.map((n) => `<span class="split-chip ${n === step ? 'active' : ''}">${n}</span>`).join('')}</div>
          <span class="held-wheel">wheel</span>
        </div>
      `;
    }
    this.put('held', key, () => {
      this.r.held.innerHTML = html;
    });
  }

  updateHud(state: GameState, prompt: TargetPrompt | null, extras: HudExtras): void {
    const c = state.contract;
    const eco = state.economy;

    // --- Contract card ---
    if (c) {
      const ord = `#${String(c.ordinal + 1).padStart(3, '0')}`;
      this.put('cOrd', ord, (v) => (this.r.contractOrdinal.textContent = v));
      this.put('cTitle', c.title, (v) => (this.r.contractTitle.textContent = v));
      this.put(
        'cClient',
        `${c.client} · Tier ${c.tier} · ${cMeta(c.currency).code}`,
        (v) => (this.r.contractClient.textContent = v),
      );
      this.put('cPayout', formatMoney(c.payout), (v) => (this.r.contractPayout.textContent = v));
      const mixHtml = c.mix.map((m) => this.mixRow(m, c)).join('');
      this.put('cMix', mixHtml, () => {
        this.r.contractMix.innerHTML = mixHtml;
      });
      const progress = contractProgress(c);
      this.put('cProg', `${progress.ratio.toFixed(3)}`, (v) => {
        this.r.contractProgressFill.style.width = `${Math.min(100, Number(v) * 100)}%`;
      });
      this.r.contractCard.classList.toggle('card-done', state.phase === 'completed');
      this.r.contractCard.classList.toggle('card-failed', state.phase === 'failed');
    } else {
      this.put('cNone', '1', () => {
        this.r.contractOrdinal.textContent = '#---';
        this.r.contractTitle.textContent = 'No contract';
        this.r.contractClient.textContent = 'Clock in to start the night shift';
        this.r.contractMix.innerHTML = '';
        this.r.contractPayout.textContent = '$0';
        this.r.contractProgressFill.style.width = '0%';
      });
      this.sig.delete('cOrd');
    }

    // --- Timer ---
    if (c) {
      const active = state.phase === 'active';
      const shown = active ? formatTime(c.timeLeft) : state.phase === 'completed' ? 'PAID' : state.phase === 'failed' ? '0:00' : '—';
      this.put('timer', shown, (v) => (this.r.timer.textContent = v));
      const ratio = active ? Math.max(0, Math.min(1, c.timeLeft / c.timeLimit)) : state.phase === 'completed' ? 1 : 0;
      this.put('timerFill', ratio.toFixed(3), (v) => (this.r.timerFill.style.width = `${Number(v) * 100}%`));
      this.r.timerWrap.classList.toggle('low', active && c.timeLeft < 45);
      this.r.timerWrap.classList.toggle('critical', active && c.timeLeft < 20);
      this.r.timerWrap.classList.toggle('done', state.phase === 'completed');
      const note =
        state.phase === 'completed'
          ? `PAYOUT SENT · NEXT JOB IN ${Math.max(0, state.phaseTimer).toFixed(1)}s`
          : state.phase === 'failed'
            ? `SHIFT EXPIRED · NEXT JOB IN ${Math.max(0, state.phaseTimer).toFixed(1)}s`
            : state.phase === 'active'
              ? `+${formatMoney(Math.round(c.timeBonus * Math.max(0, Math.min(1, (c.timeLeft / c.timeLimit - 0.15) / 0.5))))} speed bonus still on the table`
              : 'STANDBY';
      this.put('phaseNote', note, (v) => (this.r.phaseNote.textContent = v));
      this.put('timerLabel', active ? 'SHIFT TIMER' : state.phase === 'completed' ? 'CONTRACT' : state.phase === 'failed' ? 'CONTRACT' : 'STANDBY', (v) => {
        const label = this.r.timerWrap.querySelector('.timer-label');
        if (label) label.textContent = v;
      });
    }

    // --- Status chips ---
    this.put('uvChip', state.uvOn ? 'UV ON' : 'UV OFF', (v) => {
      this.r.uvChip.textContent = v;
      this.r.uvChip.classList.toggle('on', state.uvOn);
    });
    this.put('bagChip', `BAGS ${state.bags.length}`, (v) => (this.r.bagChip.textContent = v));
    this.put('modeChip', state.phase === 'active' ? (c ? cMeta(c.currency).code : 'ACTIVE') : state.phase.toUpperCase(), (v) => (this.r.modeChip.textContent = v));

    // --- Economy ---
    this.put('bank', formatMoney(eco.bank), (v) => (this.r.bank.textContent = v));
    const rank = getRank(eco.reputation);
    this.put('rank', rank.name, (v) => (this.r.rank.textContent = v));
    this.put('rep', `REP ${eco.reputation}`, (v) => (this.r.rep.textContent = v));
    this.put('repFill', rank.progress.toFixed(3), (v) => (this.r.repFill.style.width = `${Number(v) * 100}%`));
    this.put('ecoJobs', `JOBS ${eco.completed}${eco.failed > 0 ? ` · FAILED ${eco.failed}` : ''}`, (v) => (this.r.ecoJobs.textContent = v));
    this.put('ecoFakes', `FAKES ${eco.fakesDestroyed}`, (v) => (this.r.ecoFakes.textContent = v));
    this.hud.classList.toggle('trays-alert', false);

    // --- Next-step hint ---
    const hint = nextHint(state);
    this.put('hint', hint, (v) => (this.r.hintText.textContent = v));
    this.put('hintStep', state.job ? 'BUSY' : holdingLabel(state), (v) => (this.r.hintStep.textContent = v));

    // --- Held card ---
    this.updateHeldCard(state);

    // --- Station job ---
    if (state.job) {
      const job = state.job;
      const pct = jobProgress(job);
      const meta = cMeta(job.currency);
      const verb = job.station === 'strapper' && job.banding ? 'BANDING STACKS' : STATION_LABEL[job.station];
      this.put('jobLabel', `${verb} · ${job.count} × ${meta.symbol}${job.denomination}`, (v) => (this.r.jobLabel.textContent = v));
      this.put('jobPct', `${Math.round(pct * 100)}%`, (v) => (this.r.jobPct.textContent = v));
      this.put('jobFill', pct.toFixed(3), (v) => (this.r.jobFill.style.width = `${Math.min(100, Number(v) * 100)}%`));
      this.r.job.classList.remove('hidden');
      this.r.job.classList.toggle('job-reject', job.station === 'shredder');
      this.r.job.classList.toggle('job-warn', job.station === 'wash');
    } else {
      this.r.job.classList.add('hidden');
    }

    // --- Prompt ---
    const promptSig = prompt ? `${prompt.key}|${prompt.title}|${prompt.detail}|${prompt.valid ? 1 : 0}` : '';
    this.put('prompt', promptSig, () => {
      if (!prompt) {
        this.clearPrompt();
        return;
      }
      this.r.prompt.innerHTML = `
        <span class="prompt-key">${esc(prompt.key)}</span>
        <span class="prompt-text">
          <span class="prompt-title">${esc(prompt.title)}</span>
          <span class="prompt-detail">${esc(prompt.detail)}</span>
        </span>
      `;
      this.r.prompt.classList.add('visible');
      this.r.prompt.classList.toggle('valid', prompt.valid);
      this.r.prompt.classList.toggle('invalid', !prompt.valid);
      document.body.classList.add('has-prompt');
      document.body.classList.toggle('prompt-valid', prompt.valid);
      document.body.classList.toggle('prompt-invalid', !prompt.valid);
    });
    void extras;
  }

  setUv(on: boolean): void {
    document.body.classList.toggle('uv-on', on);
  }

  setInspecting(active: boolean): void {
    document.body.classList.toggle('inspecting', active);
  }

  setFocus(active: boolean): void {
    document.body.classList.toggle('focus-mode', active);
  }

  // ---------------- feedback ----------------

  pushToast(text: string, tone: 'info' | 'good' | 'warn' | 'bad' = 'info'): void {
    const el = document.createElement('div');
    el.className = `toast toast-${tone}`;
    el.innerHTML = `<i class="toast-mark"></i><span>${esc(text)}</span>`;
    this.r.toasts.appendChild(el);
    this.toasts.push(el);
    while (this.toasts.length > 5) {
      const old = this.toasts.shift();
      old?.remove();
    }
    window.setTimeout(() => {
      el.classList.add('leaving');
      window.setTimeout(() => {
        el.remove();
        const idx = this.toasts.indexOf(el);
        if (idx >= 0) this.toasts.splice(idx, 1);
      }, 380);
    }, 4200);
  }

  showResult(kind: 'completed' | 'failed', data: { title: string; client?: string; payout?: number; bonus?: number; reputation?: number; penalty?: number }): void {
    window.clearTimeout(this.resultTimer);
    const el = this.r.result;
    if (kind === 'completed') {
      el.className = 'hud-result show result-good';
      el.innerHTML = `
        <div class="result-kicker">CONTRACT COMPLETE</div>
        <div class="result-title">${esc(data.title)}</div>
        <div class="result-sub">${esc(data.client ?? '')} · paid in full</div>
        <div class="result-numbers">
          <div><span>PAYOUT</span><b>${formatMoney(data.payout ?? 0)}</b></div>
          <div><span>SPEED BONUS</span><b class="good">+${formatMoney(data.bonus ?? 0)}</b></div>
          <div><span>REPUTATION</span><b class="amber">+${data.reputation ?? 0}</b></div>
        </div>
      `;
    } else {
      el.className = 'hud-result show result-bad';
      el.innerHTML = `
        <div class="result-kicker">CONTRACT EXPIRED</div>
        <div class="result-title">${esc(data.title)}</div>
        <div class="result-sub">The client walked. Next job is on its way.</div>
        <div class="result-numbers">
          <div><span>REPUTATION</span><b class="bad">−${data.penalty ?? 3}</b></div>
        </div>
      `;
    }
    this.resultTimer = window.setTimeout(() => {
      el.classList.remove('show');
    }, 3000);
  }

  hideResult(): void {
    window.clearTimeout(this.resultTimer);
    this.r.result.classList.remove('show');
  }

  setDebug(visible: boolean, text: string): void {
    this.debugEl.classList.toggle('hidden', !visible);
    if (visible) this.debugEl.textContent = text;
  }
}

function holdingLabel(state: GameState): string {
  if (getHeldBundle(state)) return 'HOLDING';
  if (getHeldLoose(state).length > 0) return 'HOLDING';
  return 'NEXT';
}

export type { LooseBill };
