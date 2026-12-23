import './styles.css';
import {
  CURRENCY_META,
  ROOM,
  createInitialState,
  drainEvents,
  formatValue,
  getHeldBundle,
  getHeldLoose,
  getSplitStep,
  type GameState,
  type InteractTarget,
} from './game/state';
import { GameRenderer, type FrameCamera } from './game/renderer';
import type { FocusTarget } from './game/environment';
import { Controls, type ControlAction } from './game/controls';
import { AudioEngine } from './game/audio';
import { QUALITY_PRESETS, type Quality } from './game/textures';
import { initializeGame, openBag, tickContract, upcomingOffers } from './game/contracts';
import { tickStations } from './game/stations';
import { adjustSplitStep, dropHeld, handleInteract, splitHeld, toggleUv } from './game/actions';
import { getRank } from './game/economy';
import { GameUI, describeTarget, type TargetPrompt } from './game/ui';

type Mode = 'title' | 'playing' | 'paused';

interface Settings {
  quality: Quality;
  volume: number;
  muted: boolean;
}

const STORAGE_KEY = 'clean-cash-after-hours:settings:v1';

function loadSettings(): Settings {
  const fallback: Settings = { quality: 'medium', volume: 0.72, muted: false };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    const quality: Quality = parsed.quality === 'low' || parsed.quality === 'high' || parsed.quality === 'medium' ? parsed.quality : fallback.quality;
    const volume = typeof parsed.volume === 'number' && Number.isFinite(parsed.volume) ? Math.min(1, Math.max(0, parsed.volume)) : fallback.volume;
    const muted = typeof parsed.muted === 'boolean' ? parsed.muted : fallback.muted;
    return { quality, volume, muted };
  } catch {
    return fallback;
  }
}

function saveSettings(settings: Settings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Private mode / storage disabled — settings simply won't persist.
  }
}

function mapTargetToFocus(target: InteractTarget | null): FocusTarget {
  if (!target) return 'table';
  switch (target.kind) {
    case 'wash':
      return 'wash';
    case 'strapper':
      return 'strapper';
    case 'shredder':
      return 'shredder';
    case 'chute':
      return 'chute';
    case 'cart':
    case 'bag':
      return 'cart';
    case 'uvlamp':
      return 'uvlamp';
    default:
      return 'table';
  }
}

function boot(): void {
  const viewport = document.querySelector<HTMLElement>('#viewport');
  if (!viewport) throw new Error('[boot] #viewport missing');

  let settings = loadSettings();
  let mode: Mode = 'title';
  let contextLost = false;
  let debugVisible = false;
  let focusTarget: FocusTarget | null = null;
  let hoverTarget: InteractTarget | null = null;
  let hoverPrompt: TargetPrompt | null = null;
  let pauseGuardUntil = 0;
  let fallbackNotified = false;

  let state: GameState = createInitialState();

  const audio = new AudioEngine();
  audio.setVolume(settings.volume);
  audio.setMuted(settings.muted);

  // Unlock WebAudio on the very first gesture anywhere (menus included) for Safari.
  const unlockAudio = () => {
    if (!audio.unlocked) void audio.unlock();
  };
  window.addEventListener('pointerdown', unlockAudio, { capture: true });
  window.addEventListener('keydown', unlockAudio, { capture: true });

  const renderer = new GameRenderer(viewport, settings.quality, {
    onContextLost: () => {
      contextLost = true;
      ui.showContextLost(true);
      if (mode === 'playing') pauseForOverlay();
    },
    onContextRestored: () => {
      contextLost = false;
      ui.showContextLost(false);
      renderer.resize();
    },
  });

  const ui = new GameUI({
    onStart: () => {
      if (mode !== 'title') return;
      startFreshShift();
    },
    onResume: () => resumeGame(),
    onRestart: () => restartShift(),
    onQuality: (quality) => setQuality(quality),
    onVolume: (volume) => setVolume(volume),
    onToggleMute: () => toggleMute(),
  });
  ui.refreshQuality(settings.quality);
  ui.setAudio(settings.muted, settings.volume);

  const controls = new Controls(renderer.canvas, {
    onAction: (action) => handleAction(action),
    onWheel: (deltaY) => {
      if (mode !== 'playing') return;
      const dir = deltaY > 0 ? 1 : -1;
      adjustSplitStep(state, dir);
    },
    onRmbTap: () => {
      if (mode !== 'playing') return;
      toggleUv(state);
    },
    onLockChange: (locked) => {
      if (locked) return;
      // The browser released pointer lock (Esc or focus loss). Pause unless we did it ourselves.
      if (mode === 'playing' && !controls.fallbackLook && !contextLost) {
        pauseGame('pause');
      }
    },
    onPointerLockError: () => {
      if (mode !== 'playing') return;
      if (!fallbackNotified) {
        fallbackNotified = true;
        ui.pushToast('Mouse capture unavailable — use the arrow keys to look around, or WASD to move. Esc pauses.', 'warn');
      }
    },
    onGesture: () => unlockAudio(),
  });

  // ---------- settings ----------

  function persist(): void {
    saveSettings(settings);
  }

  function setQuality(quality: Quality): void {
    settings = { ...settings, quality };
    persist();
    renderer.applyQuality(QUALITY_PRESETS[quality]);
    ui.refreshQuality(quality);
  }

  function setVolume(volume: number): void {
    settings = { ...settings, volume: Math.min(1, Math.max(0, volume)) };
    audio.setVolume(settings.volume);
    if (settings.muted && volume > 0) {
      settings.muted = false;
      audio.setMuted(false);
    }
    persist();
    ui.setAudio(settings.muted, settings.volume);
  }

  function toggleMute(): void {
    unlockAudio();
    settings = { ...settings, muted: !settings.muted };
    audio.setMuted(settings.muted);
    persist();
    ui.setAudio(settings.muted, settings.volume);
  }

  // ---------- mode changes ----------

  function capturePointer(): void {
    if (!controls.fallbackLook) controls.requestPointerLock();
  }

  function startFreshShift(): void {
    unlockAudio();
    state = createInitialState();
    initializeGame(state);
    controls.resetPlayer();
    focusTarget = null;
    hoverTarget = null;
    hoverPrompt = null;
    mode = 'playing';
    ui.hideResult();
    ui.showHudOnly();
    ui.setFocus(false);
    ui.setUv(state.uvOn);
    controls.setEnabled(true);
    capturePointer();
  }

  function resumeGame(): void {
    if (mode !== 'paused') return;
    unlockAudio();
    mode = 'playing';
    ui.hideMenus();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    controls.setEnabled(true);
    capturePointer();
  }

  function restartShift(): void {
    unlockAudio();
    if (controls.focusMode) {
      controls.setFocusMode(false);
      focusTarget = null;
      ui.setFocus(false);
    }
    state = createInitialState();
    initializeGame(state);
    controls.resetPlayer();
    controls.setEnabled(true);
    focusTarget = null;
    hoverTarget = null;
    hoverPrompt = null;
    mode = 'playing';
    ui.hideResult();
    ui.hideMenus();
    ui.showHudOnly();
    ui.setFocus(false);
    ui.setUv(state.uvOn);
    capturePointer();
  }

  function pauseGame(tab: 'pause' | 'board'): void {
    if (mode !== 'playing' || contextLost) return;
    mode = 'paused';
    pauseGuardUntil = performance.now() + 220;
    if (controls.focusMode) {
      controls.setFocusMode(false);
      focusTarget = null;
      ui.setFocus(false);
    }
    controls.setEnabled(false);
    ui.setInspecting(false);
    controls.exitPointerLock();
    hoverTarget = null;
    hoverPrompt = null;
    renderer.setHover(null);
    ui.showPause(state, tab);
  }

  /** Pause without showing the pause panel (used behind the context-lost overlay). */
  function pauseForOverlay(): void {
    if (mode !== 'playing') return;
    mode = 'paused';
    if (controls.focusMode) {
      controls.setFocusMode(false);
      focusTarget = null;
      ui.setFocus(false);
    }
    controls.setEnabled(false);
    controls.exitPointerLock();
    hoverTarget = null;
    hoverPrompt = null;
    renderer.setHover(null);
    ui.showPause(state, 'pause');
  }

  // ---------- focus mode ----------

  function enterFocus(target: FocusTarget): void {
    focusTarget = target;
    controls.setFocusMode(true);
    ui.setFocus(true);
    audio.play('focus-in');
  }

  function exitFocus(): void {
    if (!controls.focusMode) return;
    controls.setFocusMode(false);
    focusTarget = null;
    ui.setFocus(false);
    ui.setInspecting(false);
    audio.play('focus-out');
  }

  // ---------- actions ----------

  function toggleDebug(): void {
    debugVisible = !debugVisible;
    if (!debugVisible) ui.setDebug(false, '');
  }

  function handleAction(action: ControlAction): void {
    if (action === 'debug') {
      toggleDebug();
      return;
    }
    if (mode !== 'playing') return;

    switch (action) {
      case 'interact': {
        if (controls.inspecting) return;
        handleInteract(state, hoverTarget);
        break;
      }
      case 'split': {
        splitHeld(state, hoverTarget);
        break;
      }
      case 'rotate': {
        if (state.held) {
          renderer.rotateHeld();
          audio.play('click', 0.6);
        }
        break;
      }
      case 'drop': {
        dropHeld(state);
        break;
      }
      case 'focus': {
        if (controls.inspecting) return;
        if (controls.focusMode) exitFocus();
        else enterFocus(mapTargetToFocus(hoverTarget));
        break;
      }
      case 'board': {
        pauseGame('board');
        break;
      }
      case 'escape': {
        if (controls.focusMode) exitFocus();
        else pauseGame('pause');
        break;
      }
      case 'uv': {
        toggleUv(state);
        break;
      }
      case 'help': {
        pauseGame('pause');
        break;
      }
      default:
        break;
    }
  }

  // ---------- global keyboard for menus / debug ----------

  window.addEventListener('keydown', (e) => {
    if (e.code === 'F3') {
      // While playing, Controls forwards F3 through onAction('debug'); avoid double toggles.
      if (mode !== 'playing') {
        e.preventDefault();
        toggleDebug();
      }
      return;
    }
    if (mode === 'title') {
      if (e.code === 'Enter' && !e.repeat) {
        e.preventDefault();
        startFreshShift();
      }
      return;
    }
    if (mode === 'paused') {
      if (e.code === 'Escape' || e.code === 'Tab' || e.code === 'Enter') {
        e.preventDefault();
        if (performance.now() >= pauseGuardUntil && !contextLost) resumeGame();
      }
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && mode === 'playing') pauseGame('pause');
  });

  // ---------- events → audio / UI / FX ----------

  function processEvents(): void {
    const events = drainEvents(state);
    if (events.length === 0) return;
    for (const ev of events) {
      switch (ev.type) {
        case 'sfx':
          audio.play(ev.name, ev.intensity ?? 1);
          break;
        case 'toast':
          ui.pushToast(ev.text, ev.tone ?? 'info');
          break;
        case 'fx':
          renderer.handleSimEvent(ev);
          break;
        case 'contract-complete':
          ui.showResult('completed', {
            title: ev.title,
            client: ev.client,
            payout: ev.payout,
            bonus: ev.bonus,
            reputation: ev.reputation,
          });
          break;
        case 'contract-failed':
          ui.showResult('failed', { title: ev.title, penalty: ev.penalty });
          break;
        default:
          break;
      }
    }
  }

  // ---------- title-screen preview state ----------

  function makePreviewState(): GameState {
    const preview = createInitialState();
    initializeGame(preview);
    const firstBag = [...preview.bags].sort((a, b) => a.slot - b.slot)[0];
    if (firstBag) openBag(preview, firstBag.id);
    preview.events = [];
    return preview;
  }

  // ---------- debug ----------

  function buildDebugText(fps: number): string {
    const stats = renderer.getStats();
    const rank = getRank(state.economy.reputation);
    const c = state.contract;
    const held = getHeldBundle(state);
    const loose = getHeldLoose(state);
    const heldLabel = held ? `${held.count}x ${held.currency} ${held.denomination}` : loose.length > 0 ? `${loose.length} loose ${loose[0].currency} ${loose[0].denomination}` : 'none';
    const nextOffer = upcomingOffers(state, 1)[0];
    return [
      'CLEAN CASH // AFTER HOURS  ·  DEBUG [F3]',
      `fps ${fps.toFixed(1)}  frame ${(1000 / Math.max(1, fps)).toFixed(1)}ms  mode ${mode}  phase ${state.phase}  quality ${settings.quality}  dpr ${stats.pixelRatio.toFixed(2)}`,
      `draw calls ${stats.calls}  triangles ${stats.triangles}  geometries ${stats.geometries}  textures ${stats.textures}  particles ${stats.particles}`,
      `bundles ${state.bundles.length}  loose ${state.loose.length}  bags ${state.bags.length}  active trays ${state.slots.filter((s) => s.count > 0).length}  job ${state.job ? state.job.station : 'none'}`,
      `player (${controls.x.toFixed(2)}, ${controls.z.toFixed(2)}) yaw ${controls.yaw.toFixed(2)} pitch ${controls.pitch.toFixed(2)} focus ${controls.focusMode && focusTarget ? focusTarget : 'off'} lock ${controls.pointerLocked ? 'yes' : controls.fallbackLook ? 'fallback' : 'no'}`,
      `uv ${state.uvOn ? 'ON' : 'off'}  held ${heldLabel}  splitStep ${getSplitStep(state)}  inspected ${[...state.bundles, ...state.loose].filter((i) => i.inspected).length}/${state.bundles.length + state.loose.length}`,
      `contract #${state.contractOrdinal + 1} ${c ? `"${c.title}"` : '—'}  timeLeft ${c ? c.timeLeft.toFixed(1) : '—'}  rep ${state.economy.reputation} (${rank.name})  completed ${state.economy.completed}  failed ${state.economy.failed}`,
      `next "${nextOffer?.title ?? '—'}"  hover ${hoverTarget ? hoverTarget.kind : 'none'}  audio ${audio.unlocked ? 'on' : 'off'}${settings.muted ? ' (muted)' : ''}  resupplies ${state.resupplies}  bagsOpened ${state.bagsOpened}`,
    ].join('\n');
  }

  // ---------- main loop ----------

  let last = performance.now();
  let elapsed = 0;
  let fps = 60;
  let fpsAccum = 0;
  let fpsFrames = 0;
  let debugTimer = 0;
  let lastUvState = false;

  const cinematicCam = (t: number): FrameCamera => ({
    yaw: -0.2 + Math.sin(t * 0.11) * 0.18,
    pitch: -0.15 + Math.sin(t * 0.07) * 0.035,
    x: -0.35 + Math.sin(t * 0.06) * 0.4,
    z: 1.05 + Math.sin(t * 0.045) * 0.3,
    eyeY: ROOM.eyeHeight - 0.06 + Math.sin(t * 0.09) * 0.03,
    focusMode: false,
    focusTarget: null,
    focusAimYaw: 0,
    focusAimPitch: 0,
    inspecting: false,
  });

  function frame(now: number): void {
    window.requestAnimationFrame(frame);

    const rawDt = (now - last) / 1000;
    last = now;
    const dt = Math.min(Math.max(rawDt, 0), 0.05);
    elapsed += dt;

    if (rawDt > 0 && rawDt < 0.5) {
      fpsAccum += rawDt;
      fpsFrames += 1;
      if (fpsAccum >= 0.4) {
        fps = fpsFrames / fpsAccum;
        fpsAccum = 0;
        fpsFrames = 0;
      }
    }

    if (contextLost) return;

    let inspectingNow = false;

    if (mode === 'playing') {
      state.time += dt;
      controls.update(dt);
      tickStations(state, dt);
      tickContract(state, dt);

      if (state.uvOn !== lastUvState) lastUvState = state.uvOn;

      const hit = renderer.raycast();
      hoverTarget = hit?.target ?? null;
      inspectingNow = controls.inspecting && !!state.held;
      hoverPrompt = inspectingNow ? null : describeTarget(state, hoverTarget);
    } else {
      inspectingNow = false;
      hoverPrompt = null;
    }

    processEvents();

    // Global sync (state may change from events, station completions, contract rollovers)
    if (state.uvOn !== lastUvState) lastUvState = state.uvOn;
    ui.setUv(state.uvOn);
    ui.setInspecting(inspectingNow);

    // Inspection rotation deltas
    const delta = controls.consumeInspectDelta();
    if (inspectingNow && (delta.x !== 0 || delta.y !== 0)) {
      renderer.addInspectRotation(delta.x, delta.y);
    }

    // Hover highlight
    if (mode === 'playing' && !inspectingNow && hoverTarget) {
      const valid = hoverPrompt?.valid ?? false;
      const bad = !valid && (!!state.held || hoverPrompt !== null);
      renderer.setHover(hoverTarget, valid || !state.held ? 0xffc46b : bad ? 0xff7b88 : 0xffc46b);
    } else {
      renderer.setHover(null);
    }

    if (mode !== 'title') {
      ui.updateHud(state, hoverPrompt, { hasHover: !!hoverTarget });
    }

    let cam: FrameCamera;
    if (mode === 'title') {
      cam = cinematicCam(elapsed);
    } else {
      const aim = controls.getFocusAim();
      cam = {
        yaw: controls.yaw,
        pitch: controls.pitch,
        x: controls.x,
        z: controls.z,
        eyeY: controls.getEyeY(),
        focusMode: controls.focusMode && focusTarget !== null,
        focusTarget,
        focusAimYaw: aim.yaw,
        focusAimPitch: aim.pitch,
        inspecting: inspectingNow,
      };
    }

    renderer.render(state, cam, dt);

    if (debugVisible) {
      debugTimer += dt;
      if (debugTimer >= 0.15) {
        debugTimer = 0;
        ui.setDebug(true, buildDebugText(fps));
      }
    }
  }

  // ---------- go ----------

  state = makePreviewState();
  ui.showTitle();
  window.requestAnimationFrame((now) => {
    last = now;
    frame(now);
  });

  // Expose a tiny inspection handle for debugging / automated smoke tests.
  const testHandle = {
    get state() {
      return state;
    },
    get mode() {
      return mode;
    },
    get renderer() {
      return renderer;
    },
    get controls() {
      return controls;
    },
    get ui() {
      return ui;
    },
    get audio() {
      return audio;
    },
    start: () => startFreshShift(),
    pause: () => pauseGame('pause'),
    resume: () => resumeGame(),
    restart: () => restartShift(),
    focus: (target: FocusTarget) => {
      if (mode === 'playing') enterFocus(target);
    },
    exitFocus: () => exitFocus(),
  };
  (window as unknown as { __cleanCash?: typeof testHandle }).__cleanCash = testHandle;

  // Silence unused-import style checks for exports used only in type positions.
  void CURRENCY_META;
  void formatValue;
  void ROOM;
}

boot();
