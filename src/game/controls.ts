import { ANCHORS, ROOM } from './state';

export type ControlAction =
  | 'interact'
  | 'split'
  | 'rotate'
  | 'drop'
  | 'focus'
  | 'board'
  | 'escape'
  | 'uv'
  | 'debug'
  | 'help';

export interface ControlsCallbacks {
  onAction: (action: ControlAction) => void;
  onWheel: (deltaY: number) => void;
  onRmbTap: () => void;
  onLockChange: (locked: boolean) => void;
  onPointerLockError: () => void;
  onGesture: () => void;
}

export interface AabbCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Solid furniture footprints in the backroom. */
export const COLLIDERS: AabbCollider[] = [
  { minX: -2.4, maxX: 2.4, minZ: -2.4, maxZ: -0.9 }, // sorting table
  { minX: -3.8, maxX: -2.92, minZ: -1.86, maxZ: -1.04 }, // supply cart
  { minX: -4.78, maxX: -2.92, minZ: -4.3, maxZ: -2.95 }, // wash station
  { minX: 2.92, maxX: 4.78, minZ: -4.3, maxZ: -2.95 }, // counter + strapper
  { minX: 3.52, maxX: 4.18, minZ: -1.72, maxZ: -0.98 }, // shredder
];

const PLAYER_RADIUS = 0.3;
const WALK_SPEED = 2.85;
const SPRINT_SPEED = 4.4;
const ACCEL = 14;
const GRAVITY = 13.5;
const JUMP_SPEED = 4.35;
const LOOK_SENS = 0.00215;
const RMB_HOLD_MS = 170;
const RMB_TAP_MS = 240;

export class Controls {
  private readonly canvas: HTMLCanvasElement;
  private readonly callbacks: ControlsCallbacks;
  private readonly keys = new Set<string>();

  enabled = false;
  pointerLocked = false;
  focusMode = false;
  inspecting = false;
  fallbackLook = false;

  yaw = 0;
  pitch = -0.12;

  // Focus-mode free aim offsets and inspect rotation deltas
  focusYaw = 0;
  focusPitch = 0;
  private inspectDx = 0;
  private inspectDy = 0;

  // Player physics
  x: number = ANCHORS.playerSpawn.x;
  z: number = ANCHORS.playerSpawn.z;
  feetY = 0;
  vy = 0;
  grounded = true;
  private velX = 0;
  private velZ = 0;
  bobPhase = 0;
  speed = 0;
  private landDip = 0;

  // RMB tap / hold detection
  private rmbDownAt = 0;
  private rmbMoved = 0;
  private rmbHeld = false;

  // Short-lived browser-suppressed keys
  private readonly onKeyDown: (e: KeyboardEvent) => void;
  private readonly onKeyUp: (e: KeyboardEvent) => void;
  private readonly onMouseDown: (e: MouseEvent) => void;
  private readonly onMouseUp: (e: MouseEvent) => void;
  private readonly onMouseMove: (e: MouseEvent) => void;
  private readonly onWheel: (e: WheelEvent) => void;
  private readonly onContextMenu: (e: Event) => void;
  private readonly onPointerLockChange: () => void;
  private readonly onPointerLockError: () => void;
  private readonly onBlur: () => void;

  constructor(canvas: HTMLCanvasElement, callbacks: ControlsCallbacks) {
    this.canvas = canvas;
    this.callbacks = callbacks;

    this.onKeyDown = (e) => this.handleKeyDown(e);
    this.onKeyUp = (e) => this.handleKeyUp(e);
    this.onMouseDown = (e) => this.handleMouseDown(e);
    this.onMouseUp = (e) => this.handleMouseUp(e);
    this.onMouseMove = (e) => this.handleMouseMove(e);
    this.onWheel = (e) => this.handleWheel(e);
    this.onContextMenu = (e) => e.preventDefault();
    this.onPointerLockChange = () => this.handlePointerLockChange();
    this.onPointerLockError = () => {
      this.pointerLocked = false;
      this.fallbackLook = true;
      this.callbacks.onPointerLockError();
    };
    this.onBlur = () => {
      this.keys.clear();
      if (this.rmbHeld) this.endRmb();
    };

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    document.addEventListener('mousemove', this.onMouseMove);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('pointerlockerror', this.onPointerLockError);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onBlur);
    this.canvas.addEventListener('mousedown', this.onMouseDown);
    // Listen for release on the whole window so a hold-inspect that ends off-canvas still cleans up.
    window.addEventListener('mouseup', this.onMouseUp);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', this.onContextMenu);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    document.removeEventListener('mousemove', this.onMouseMove);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.removeEventListener('pointerlockerror', this.onPointerLockError);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onBlur);
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.keys.clear();
      this.inspecting = false;
      this.rmbHeld = false;
      this.velX = 0;
      this.velZ = 0;
    }
  }

  setFocusMode(active: boolean): void {
    if (this.focusMode === active) return;
    this.focusMode = active;
    this.focusYaw = 0;
    this.focusPitch = 0;
    this.keys.clear();
    this.velX = 0;
    this.velZ = 0;
    this.inspecting = false;
    this.rmbHeld = false;
  }

  resetPlayer(): void {
    this.x = ANCHORS.playerSpawn.x;
    this.z = ANCHORS.playerSpawn.z;
    this.feetY = 0;
    this.vy = 0;
    this.grounded = true;
    this.velX = 0;
    this.velZ = 0;
    this.yaw = 0;
    this.pitch = -0.1;
    this.focusYaw = 0;
    this.focusPitch = 0;
    this.bobPhase = 0;
    this.landDip = 0;
    this.setFocusMode(false);
  }

  requestPointerLock(): void {
    this.fallbackLook = false;
    const el = this.canvas as HTMLCanvasElement & {
      requestPointerLock?: (options?: unknown) => Promise<void> | void;
    };
    if (typeof el.requestPointerLock !== 'function') {
      this.onPointerLockError();
      return;
    }
    try {
      const result = el.requestPointerLock();
      if (result && typeof (result as Promise<void>).catch === 'function') {
        (result as Promise<void>).catch(() => this.onPointerLockError());
      }
    } catch {
      // Safari can throw if called outside a trusted gesture or while a lock is pending.
      this.onPointerLockError();
    }
  }

  exitPointerLock(): void {
    if (document.pointerLockElement) {
      try {
        document.exitPointerLock();
      } catch {
        // ignore
      }
    }
    this.pointerLocked = false;
  }

  private handlePointerLockChange(): void {
    const locked = document.pointerLockElement === this.canvas;
    const was = this.pointerLocked;
    this.pointerLocked = locked;
    if (locked) {
      this.fallbackLook = false;
      this.keys.clear();
      this.callbacks.onLockChange(true);
    } else if (was) {
      this.inspecting = false;
      this.rmbHeld = false;
      this.callbacks.onLockChange(false);
    }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    this.callbacks.onGesture();
    if (!this.enabled) return;
    const code = e.code;
    if (code === 'F3' || code === 'Tab' || code === 'Space' || code.startsWith('Arrow')) {
      e.preventDefault();
    }
    if (e.repeat) {
      if (code === 'Escape' && this.focusMode) {
        e.preventDefault();
        this.callbacks.onAction('escape');
      }
      return;
    }
    this.keys.add(code);

    switch (code) {
      case 'KeyE':
        this.callbacks.onAction('interact');
        break;
      case 'KeyQ':
        this.callbacks.onAction('split');
        break;
      case 'KeyR':
        this.callbacks.onAction('rotate');
        break;
      case 'KeyG':
        this.callbacks.onAction('drop');
        break;
      case 'KeyF':
        this.callbacks.onAction('focus');
        break;
      case 'Tab':
        this.callbacks.onAction('board');
        break;
      case 'Escape':
        if (this.focusMode) this.callbacks.onAction('escape');
        else if (!this.pointerLocked) this.callbacks.onAction('escape');
        // When pointer-locked, macOS/browsers release pointer lock and fire pointerlockchange.
        break;
      case 'KeyU':
        this.callbacks.onAction('uv');
        break;
      case 'F3':
        this.callbacks.onAction('debug');
        break;
      case 'KeyH':
        this.callbacks.onAction('help');
        break;
      default:
        break;
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  private handleMouseDown(e: MouseEvent): void {
    this.callbacks.onGesture();
    if (!this.enabled) return;
    if (e.button === 0) {
      e.preventDefault();
      this.callbacks.onAction('interact');
    } else if (e.button === 1) {
      e.preventDefault();
      this.callbacks.onAction('uv');
    } else if (e.button === 2) {
      e.preventDefault();
      this.beginRmb();
    }
  }

  private handleMouseUp(e: MouseEvent): void {
    if (e.button === 2) this.endRmb();
  }

  private beginRmb(): void {
    this.rmbDownAt = performance.now();
    this.rmbMoved = 0;
    this.rmbHeld = true;
    this.inspecting = false;
  }

  private endRmb(): void {
    if (!this.rmbHeld) return;
    const held = performance.now() - this.rmbDownAt;
    const wasInspecting = this.inspecting;
    this.rmbHeld = false;
    this.inspecting = false;
    this.inspectDx = 0;
    this.inspectDy = 0;
    if (!wasInspecting && held <= RMB_TAP_MS && this.rmbMoved < 9 && this.enabled) {
      this.callbacks.onRmbTap();
    }
  }

  private handleMouseMove(e: MouseEvent): void {
    if (!this.enabled) return;
    if (this.rmbHeld && !this.inspecting) {
      const held = performance.now() - this.rmbDownAt;
      this.rmbMoved += Math.abs(e.movementX) + Math.abs(e.movementY);
      if (held >= RMB_HOLD_MS) this.inspecting = true;
    }
    if (!this.pointerLocked) return;
    const dx = Math.max(-90, Math.min(90, e.movementX || 0));
    const dy = Math.max(-90, Math.min(90, e.movementY || 0));
    if (this.inspecting) {
      this.inspectDx += dx;
      this.inspectDy += dy;
      return;
    }
    if (this.focusMode) {
      this.focusYaw = Math.max(-0.62, Math.min(0.62, this.focusYaw - dx * LOOK_SENS * 0.82));
      this.focusPitch = Math.max(-0.46, Math.min(0.36, this.focusPitch - dy * LOOK_SENS * 0.82));
      return;
    }
    this.yaw -= dx * LOOK_SENS;
    this.pitch = Math.max(-1.25, Math.min(1.15, this.pitch - dy * LOOK_SENS));
  }

  private handleWheel(e: WheelEvent): void {
    if (!this.enabled) return;
    e.preventDefault();
    const dir = e.deltaY > 0 ? 1 : -1;
    this.callbacks.onWheel(dir);
  }

  consumeInspectDelta(): { x: number; y: number } {
    const out = { x: this.inspectDx, y: this.inspectDy };
    this.inspectDx = 0;
    this.inspectDy = 0;
    return out;
  }

  isDown(code: string): boolean {
    return this.keys.has(code);
  }

  getEyeY(): number {
    const bob = Math.abs(Math.sin(this.bobPhase)) * 0.028 * Math.min(1, this.speed / WALK_SPEED);
    return this.feetY + ROOM.eyeHeight + bob - this.landDip;
  }

  getFocusAim(): { yaw: number; pitch: number } {
    return { yaw: this.focusYaw, pitch: this.focusPitch };
  }

  /** Advance input state, arrow-key look fallback and FPP movement/collision. */
  update(dt: number): void {
    if (!this.enabled) return;
    const step = Math.min(dt, 0.05);

    // Keyboard look (also serves as the no-pointer-lock fallback on locked-down browsers)
    const lookSpeed = 1.9;
    const kx = (this.isDown('ArrowRight') ? 1 : 0) - (this.isDown('ArrowLeft') ? 1 : 0);
    const ky = (this.isDown('ArrowDown') ? 1 : 0) - (this.isDown('ArrowUp') ? 1 : 0);
    if (this.focusMode) {
      this.focusYaw = Math.max(-0.62, Math.min(0.62, this.focusYaw - kx * lookSpeed * step));
      this.focusPitch = Math.max(-0.46, Math.min(0.36, this.focusPitch - ky * lookSpeed * step));
    } else if (!this.inspecting) {
      this.yaw -= kx * lookSpeed * step;
      this.pitch = Math.max(-1.25, Math.min(1.15, this.pitch - ky * lookSpeed * step));
    }

    if (this.focusMode) {
      this.speed = 0;
      this.velX = 0;
      this.velZ = 0;
      // settle any lingering jump in focus mode
      this.feetY = Math.max(0, this.feetY - 6 * step);
      this.grounded = true;
      this.vy = 0;
      return;
    }

    // Jump / gravity
    if (this.keys.has('Space') && this.grounded) {
      this.vy = JUMP_SPEED;
      this.grounded = false;
    }
    this.vy -= GRAVITY * step;
    this.feetY += this.vy * step;
    if (this.feetY <= 0) {
      if (!this.grounded && this.vy < -2.5) this.landDip = Math.min(0.09, -this.vy * 0.012);
      this.feetY = 0;
      this.vy = 0;
      this.grounded = true;
    }
    this.landDip += (0 - this.landDip) * Math.min(1, step * 11);

    // Directional movement
    const strafe = (this.isDown('KeyD') ? 1 : 0) - (this.isDown('KeyA') ? 1 : 0);
    const wantForward = (this.isDown('KeyW') ? 1 : 0) - (this.isDown('KeyS') ? 1 : 0);
    let mx = 0;
    let mz = 0;
    if (wantForward !== 0 || strafe !== 0) {
      const len = Math.hypot(wantForward, strafe);
      const nf = wantForward / len;
      const ns = strafe / len;
      const sin = Math.sin(this.yaw);
      const cos = Math.cos(this.yaw);
      // forward = (-sin, -cos), right = (cos, -sin)
      mx = -sin * nf + cos * ns;
      mz = -cos * nf - sin * ns;
    }
    const sprinting = (this.isDown('ShiftLeft') || this.isDown('ShiftRight')) && wantForward > 0;
    const maxSpeed = sprinting ? SPRINT_SPEED : WALK_SPEED;
    const targetVX = mx * maxSpeed;
    const targetVZ = mz * maxSpeed;
    const blend = Math.min(1, ACCEL * step);
    this.velX += (targetVX - this.velX) * blend;
    this.velZ += (targetVZ - this.velZ) * blend;

    if (Math.abs(this.velX) < 0.002) this.velX = 0;
    if (Math.abs(this.velZ) < 0.002) this.velZ = 0;

    const nextX = this.x + this.velX * step;
    if (!this.collides(nextX, this.z)) this.x = nextX;
    else this.velX = 0;
    const nextZ = this.z + this.velZ * step;
    if (!this.collides(this.x, nextZ)) this.z = nextZ;
    else this.velZ = 0;

    this.x = Math.max(ROOM.playerMinX, Math.min(ROOM.playerMaxX, this.x));
    this.z = Math.max(ROOM.playerMinZ, Math.min(ROOM.playerMaxZ, this.z));

    const realSpeed = Math.hypot(this.velX, this.velZ);
    this.speed = realSpeed;
    if (this.grounded && realSpeed > 0.2) {
      this.bobPhase += step * (5.6 + (realSpeed / WALK_SPEED) * 4.2);
    }
  }

  private collides(px: number, pz: number): boolean {
    for (const c of COLLIDERS) {
      const cx = Math.max(c.minX, Math.min(px, c.maxX));
      const cz = Math.max(c.minZ, Math.min(pz, c.maxZ));
      const dx = px - cx;
      const dz = pz - cz;
      if (dx * dx + dz * dz < PLAYER_RADIUS * PLAYER_RADIUS) return true;
    }
    return false;
  }
}
