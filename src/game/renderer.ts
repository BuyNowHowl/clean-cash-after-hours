import * as THREE from 'three';
import {
  ANCHORS,
  CURRENCY_META,
  ROOM,
  SLOT_LAYOUT,
  TABLE,
  formatValue,
  type BanknoteBundle,
  type Condition,
  type Currency,
  type GameState,
  type InteractTarget,
  type LooseBill,
  type SimEvent,
} from './state';
import {
  ProceduralTextures,
  QUALITY_PRESETS,
  canvasTexture,
  makeCanvas,
  type Quality,
  type QualityPreset,
} from './textures';
import {
  BAG_SPOTS,
  FOCUS_POSES,
  buildEnvironment,
  type EnvironmentHandles,
  type FocusTarget,
} from './environment';
import { makeBoardCanvas, makeMachineDisplay, makeStationSign, makeTrayLabel, type MachineDisplay } from './signs';

const NOTE_LEN = 0.22;
const NOTE_WID = 0.105;
const PAD_TOP_Y = TABLE.topY + 0.009;
const TRAY_FLOOR_Y = TABLE.topY + 0.031;
const FOV_BASE = 68;
const FOV_FOCUS = 56;
const FOV_INSPECT = 47;
const MAX_INTERACT_DIST = 3.15;

export interface FrameCamera {
  yaw: number;
  pitch: number;
  x: number;
  z: number;
  eyeY: number;
  focusMode: boolean;
  focusTarget: FocusTarget | null;
  focusAimYaw: number;
  focusAimPitch: number;
  inspecting: boolean;
}

export interface RendererOptions {
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

export interface HoverHit {
  target: InteractTarget;
  distance: number;
}

interface NoteKit {
  key: string;
  currency: Currency;
  denomination: number;
  condition: Condition;
  baseMat: THREE.MeshStandardMaterial;
  decalMat: THREE.MeshBasicMaterial | null;
  uvMat: THREE.MeshBasicMaterial;
  bandMat: THREE.MeshStandardMaterial;
}

interface BundleView {
  id: string;
  group: THREE.Group;
  base: THREE.Mesh;
  band: THREE.Mesh;
  decal: THREE.Mesh;
  uv: THREE.Mesh;
  kitKey: string;
  thick: number;
  sig: string;
  cast: boolean;
}

interface LooseView {
  stackId: string;
  group: THREE.Group;
  bills: THREE.Mesh[];
  decal: THREE.Mesh;
  uv: THREE.Mesh;
  kitKey: string;
  count: number;
  sig: string;
  thick: number;
}

interface SlotStackView {
  group: THREE.Group;
  base: THREE.Mesh;
  uv: THREE.Mesh;
}

interface BagView {
  group: THREE.Group;
  id: string;
  slot: number;
}

/** Uniform-size additive point sprites for foam, sparks and paper dust (one draw call). */
class ParticlePool {
  readonly points: THREE.Points;
  private readonly max: number;
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly gravity: Float32Array;
  private readonly drag: Float32Array;
  private cursor = 0;
  private alive = 0;

  constructor(max: number, sprite: THREE.Texture) {
    this.max = max;
    this.positions = new Float32Array(max * 3);
    this.colors = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.gravity = new Float32Array(max);
    this.drag = new Float32Array(max);
    for (let i = 0; i < max; i += 1) this.positions[i * 3 + 1] = -100;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.062,
      map: sprite,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      toneMapped: false,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
  }

  spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    color: THREE.Color,
    gravity: number,
    drag: number,
  ): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const p = i * 3;
    this.positions[p] = x;
    this.positions[p + 1] = y;
    this.positions[p + 2] = z;
    this.vel[p] = vx;
    this.vel[p + 1] = vy;
    this.vel[p + 2] = vz;
    this.colors[p] = color.r;
    this.colors[p + 1] = color.g;
    this.colors[p + 2] = color.b;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.gravity[i] = gravity;
    this.drag[i] = drag;
  }

  burst(
    origin: { x: number; y: number; z: number },
    count: number,
    opts: {
      speed: [number, number];
      up?: [number, number];
      spreadX?: number;
      spreadZ?: number;
      colors: number[];
      life?: [number, number];
      gravity?: number;
      drag?: number;
    },
  ): void {
    const col = new THREE.Color();
    for (let i = 0; i < count; i += 1) {
      col.setHex(opts.colors[Math.floor(Math.random() * opts.colors.length)]);
      const a = Math.random() * Math.PI * 2;
      const sp = opts.speed[0] + Math.random() * (opts.speed[1] - opts.speed[0]);
      const upMin = opts.up?.[0] ?? 0.4;
      const upMax = opts.up?.[1] ?? 1.8;
      this.spawn(
        origin.x + (Math.random() - 0.5) * (opts.spreadX ?? 0.3),
        origin.y + (Math.random() - 0.5) * (opts.spreadZ ?? 0.1),
        origin.z + (Math.random() - 0.5) * (opts.spreadX ?? 0.3),
        Math.cos(a) * sp,
        upMin + Math.random() * (upMax - upMin),
        Math.sin(a) * sp,
        (opts.life?.[0] ?? 0.45) + Math.random() * ((opts.life?.[1] ?? 0.8) - (opts.life?.[0] ?? 0.45)),
        col,
        opts.gravity ?? 3.2,
        opts.drag ?? 1.8,
      );
    }
  }

  update(dt: number): void {
    let alive = 0;
    for (let i = 0; i < this.max; i += 1) {
      if (this.life[i] <= 0) continue;
      alive += 1;
      this.life[i] -= dt;
      const p = i * 3;
      if (this.life[i] <= 0) {
        this.positions[p + 1] = -100;
        continue;
      }
      this.vel[p + 1] -= this.gravity[i] * dt;
      const d = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[p] *= d;
      this.vel[p + 2] *= d;
      this.positions[p] += this.vel[p] * dt;
      this.positions[p + 1] += this.vel[p + 1] * dt;
      this.positions[p + 2] += this.vel[p + 2] * dt;
      // fade color toward black with remaining life
      const f = Math.max(0, this.life[i] / this.maxLife[i]);
      const target = f > 0.5 ? 1 : f * 2;
      const c = i * 3;
      this.colors[c] *= 0.94 + 0.06 * target;
      this.colors[c + 1] *= 0.94 + 0.06 * target;
      this.colors[c + 2] *= 0.94 + 0.06 * target;
    }
    this.alive = alive;
    const geo = this.points.geometry;
    (geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (geo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }

  get aliveCount(): number {
    return this.alive;
  }
}

function targetKeyOf(t: InteractTarget): string {
  if (t.kind === 'slot') return `slot:${t.index}`;
  if (t.kind === 'bundle') return `bundle:${t.id}`;
  if (t.kind === 'loose') return `loose:${t.stackId}`;
  if (t.kind === 'bag') return `bag:${t.id}`;
  return `static:${t.kind}`;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function bundleThickness(count: number): number {
  return clamp(0.015 + count * 0.0042, 0.02, 0.19);
}

/**
 * Three.js presentation layer. Reads GameState but never mutates it.
 * All textures, meshes and particle systems are procedural and pooled/reused.
 */
export class GameRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly textures: ProceduralTextures;
  readonly env: EnvironmentHandles;
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly options: RendererOptions;
  private quality: QualityPreset;
  private resizeObserver: ResizeObserver;
  private contextLost = false;
  private disposed = false;

  // Shared geometry
  private readonly atlasBoxGeo: THREE.BoxGeometry;
  private readonly overlayGeo: THREE.PlaneGeometry;
  private readonly bandGeo: THREE.BoxGeometry;
  private readonly looseGeo: THREE.BoxGeometry;
  private readonly hitGeo: THREE.BoxGeometry;
  private readonly emptyMat: THREE.MeshBasicMaterial;

  // Materials and views
  private readonly kits = new Map<string, NoteKit>();
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly bundleViews = new Map<string, BundleView>();
  private readonly looseViews = new Map<string, LooseView>();
  private readonly slotViews: SlotStackView[] = [];
  private readonly bagViews = new Map<string, BagView>();
  private readonly bagHitGeo: THREE.SphereGeometry;
  private readonly bagMat: THREE.MeshStandardMaterial;
  private readonly bagKnotMat: THREE.MeshStandardMaterial;
  private readonly bagTagMat: THREE.MeshBasicMaterial;

  // Interaction hits + highlight
  private readonly hitRoot = new THREE.Group();
  private readonly hitMat: THREE.MeshBasicMaterial;
  private readonly hits = new Map<string, THREE.Mesh>();
  private readonly raycaster = new THREE.Raycaster();
  private readonly highlight: THREE.LineSegments;
  private readonly highlightMat: THREE.LineBasicMaterial;

  // Camera and held item animation
  private readonly fppPos = new THREE.Vector3();
  private readonly fppQuat = new THREE.Quaternion();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredQuat = new THREE.Quaternion();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpQ2 = new THREE.Quaternion();
  private readonly tmpV = new THREE.Vector3();
  private readonly dummy = new THREE.Object3D();
  private camTransition: { fromPos: THREE.Vector3; fromQuat: THREE.Quaternion; elapsed: number; duration: number; mode: 'to-focus' | 'to-fpp' } | null = null;
  private activeFocus: FocusTarget | null = null;
  private currentFov = FOV_BASE;

  private heldKey: string | null = null;
  private readonly springPos = new THREE.Vector3();
  private readonly springVel = new THREE.Vector3();
  private readonly springQuat = new THREE.Quaternion();
  private heldSpin = 0;
  private inspectYaw = 0;
  private inspectPitch = 0;
  private inspectBlend = 0;

  // UV, lighting, effects
  private uvBlend = 0;
  private readonly hemiBase = new THREE.Color(0x8797b8);
  private readonly hemiUv = new THREE.Color(0x7a68d8);
  private readonly particles: ParticlePool;
  private readonly capsule: THREE.Mesh;
  private capsuleT = -1;
  private readonly dust: THREE.Points;
  private shake = 0;
  private prevJob: { station: string; value: number; count: number; currency: Currency; denomination: number } | null = null;
  private prevRejectedScans = 0;
  private okFlash = 0;
  private rejectFlash = 0;
  private lastOkValue = 0;
  private lastOkCurrency: Currency = 'USD';
  private displaySig = '';
  private boardSig = '';
  private boardClock = 0;
  private readonly slotSigs: string[] = ['', '', '', '', '', '', '', '', ''];
  private readonly baseTableSpot = 95;
  private readonly baseTableFill = 5.5;
  private readonly baseAisle = [20, 15];
  private readonly baseHemi = 1.05;
  private readonly baseNeon = 3.2;
  private readonly baseStations: number[] = [];

  constructor(container: HTMLElement, quality: Quality, options: RendererOptions = {}) {
    this.container = container;
    this.options = options;
    this.quality = QUALITY_PRESETS[quality];

    this.canvas = document.createElement('canvas');
    this.canvas.id = 'game-canvas';
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('aria-label', 'Clean Cash 3D viewport');
    this.canvas.style.display = 'block';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.touchAction = 'none';
    this.container.appendChild(this.canvas);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: this.quality.antialias,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
      depth: true,
      preserveDrawingBuffer: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.16;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor(0x07090c, 1);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x07090c);
    this.scene.fog = new THREE.FogExp2(0x07090c, 0.022);

    this.camera = new THREE.PerspectiveCamera(FOV_BASE, 16 / 9, 0.04, 40);
    this.camera.position.set(ANCHORS.playerSpawn.x, ANCHORS.playerSpawn.y, ANCHORS.playerSpawn.z);
    this.scene.add(this.camera);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = new ProceduralTextures(quality, maxAniso);
    this.env = buildEnvironment(this.scene, this.textures, this.quality, maxAniso);
    for (const f of this.env.stationFills) this.baseStations.push(f.intensity);

    // Shared procedural geometry
    this.atlasBoxGeo = this.createAtlasBoxGeometry();
    this.overlayGeo = new THREE.PlaneGeometry(NOTE_LEN * 0.985, NOTE_WID * 0.985);
    this.overlayGeo.rotateX(Math.PI / 2);
    this.bandGeo = new THREE.BoxGeometry(0.05, 1, NOTE_WID + 0.012);
    this.looseGeo = new THREE.BoxGeometry(NOTE_LEN * 0.985, 0.0027, NOTE_WID * 0.985);
    this.hitGeo = new THREE.BoxGeometry(1, 1, 1);
    this.bagHitGeo = new THREE.SphereGeometry(0.24, 10, 8);
    this.emptyMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });

    this.bagMat = new THREE.MeshStandardMaterial({
      map: this.textures.getFabric(),
      color: 0x8b8f86,
      roughness: 0.96,
      metalness: 0.0,
    });
    this.bagKnotMat = new THREE.MeshStandardMaterial({ color: 0x2a2d27, roughness: 0.9, metalness: 0.05 });
    const tagCanvas = makeStationSign({ title: 'CASH', subtitle: 'SEALED · NIGHT DROP', accent: '#ffb454', width: 256, height: 96 });
    const tagTex = canvasTexture(tagCanvas, { srgb: true, anisotropy: 4 });
    this.bagTagMat = new THREE.MeshBasicMaterial({ map: tagTex, toneMapped: false });
    this.ownedTextures.push(tagTex);

    // Hit-test root (layer 1 only; never rendered)
    this.hitRoot.name = 'interaction-hits';
    this.scene.add(this.hitRoot);
    this.hitMat = new THREE.MeshBasicMaterial({ visible: false });
    this.createStaticHits();

    // Hover highlight box
    this.highlightMat = new THREE.LineBasicMaterial({
      color: 0xffc46b,
      transparent: true,
      opacity: 0.95,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const edges = new THREE.EdgesGeometry(this.hitGeo);
    this.highlight = new THREE.LineSegments(edges, this.highlightMat);
    this.highlight.visible = false;
    this.highlight.renderOrder = 20;
    this.scene.add(this.highlight);
    this.ownedGeometries.push(edges);

    // Tray stack visuals (always-present meshes toggled by count)
    for (const layout of SLOT_LAYOUT) {
      const kit = this.getKit(layout.currency, layout.denomination, 'clean');
      const group = new THREE.Group();
      const base = new THREE.Mesh(this.atlasBoxGeo, kit.baseMat);
      base.castShadow = true;
      base.receiveShadow = true;
      const uv = new THREE.Mesh(this.overlayGeo, kit.uvMat);
      group.add(base, uv);
      group.position.set(layout.x, TRAY_FLOOR_Y, layout.z);
      group.visible = false;
      this.scene.add(group);
      this.slotViews.push({ group, base, uv });
      this.hits.set(`slot:${layout.index}`, this.makeHit({ kind: 'slot', index: layout.index }, layout.x, TABLE.topY + 0.055, layout.z, 0.5, 0.12, 0.3));
    }

    // Particles
    const sprite = this.textures.getGlowSprite();
    this.particles = new ParticlePool(300, sprite);
    this.scene.add(this.particles.points);

    // Pneumatic capsule animation
    const capGeo = new THREE.CapsuleGeometry(0.075, 0.16, 4, 10);
    const capMat = new THREE.MeshStandardMaterial({
      color: 0x3a4c57,
      emissive: 0x3ad7df,
      emissiveIntensity: 1.3,
      roughness: 0.25,
      metalness: 0.65,
    });
    this.capsule = new THREE.Mesh(capGeo, capMat);
    this.capsule.visible = false;
    this.scene.add(this.capsule);
    this.ownedGeometries.push(capGeo);
    this.ownedMaterials.push(capMat);

    // Ambient dust motes
    const dustCount = 120;
    const dpos = new Float32Array(dustCount * 3);
    let seed = 1337;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < dustCount; i += 1) {
      dpos[i * 3] = (rand() - 0.5) * 10.2;
      dpos[i * 3 + 1] = 0.3 + rand() * 2.9;
      dpos[i * 3 + 2] = (rand() - 0.5) * 7.8;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
    const dustMat = new THREE.PointsMaterial({
      size: 0.022,
      map: sprite,
      color: 0xffdfb0,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      toneMapped: false,
    });
    this.dust = new THREE.Points(dustGeo, dustMat);
    this.dust.frustumCulled = false;
    this.scene.add(this.dust);
    this.ownedGeometries.push(dustGeo);
    this.ownedMaterials.push(dustMat);

    this.applyQuality(this.quality);
    this.resize();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);

    this.canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    this.options.onContextLost?.();
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
    this.options.onContextRestored?.();
  };

  private createAtlasBoxGeometry(): THREE.BoxGeometry {
    const g = new THREE.BoxGeometry(1, 1, 1);
    const uv = g.getAttribute('uv');
    const normal = g.getAttribute('normal');
    const edgeShare = 0.2;
    for (let i = 0; i < uv.count; i += 1) {
      if (normal.getY(i) > 0.5) {
        uv.setY(i, edgeShare + uv.getY(i) * (1 - edgeShare));
      } else {
        uv.setY(i, uv.getY(i) * edgeShare);
      }
    }
    uv.needsUpdate = true;
    return g;
  }

  private makeHit(target: InteractTarget, x: number, y: number, z: number, sx: number, sy: number, sz: number): THREE.Mesh {
    const mesh = new THREE.Mesh(this.hitGeo, this.hitMat);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    mesh.layers.set(1);
    mesh.userData.target = target;
    this.hitRoot.add(mesh);
    this.hits.set(targetKeyOf(target), mesh);
    // hitGeo isn't owned per mesh; dispose guard below ignores shared geometry
    return mesh;
  }

  private createStaticHits(): void {
    this.makeHit({ kind: 'wash' }, ANCHORS.washInteract.x, 1.35, -3.38, 1.72, 1.2, 0.62);
    this.makeHit({ kind: 'strapper' }, ANCHORS.strapper.x, 1.38, -3.4, 1.72, 1.5, 0.72);
    this.makeHit({ kind: 'shredder' }, ANCHORS.shredder.x, 1.04, ANCHORS.shredder.z + 0.06, 0.72, 1.2, 0.72);
    this.makeHit({ kind: 'chute' }, 5.0, 1.3, -1.5, 0.52, 1.62, 1.18);
    this.makeHit({ kind: 'board' }, 0, 2.48, -4.22, 2.78, 1.16, 0.32);
    this.makeHit({ kind: 'uvlamp' }, 0, 2.31, -1.67, 1.34, 0.26, 0.36);
    this.makeHit({ kind: 'cart' }, ANCHORS.supplyCart.x, 0.92, ANCHORS.supplyCart.z, 0.98, 0.86, 0.82);
  }

  private getKit(currency: Currency, denomination: number, condition: Condition): NoteKit {
    const key = `${currency}:${denomination}:${condition}`;
    const existing = this.kits.get(key);
    if (existing) return existing;
    const p = this.textures.getPaperNormal();
    const r = this.textures.getPaperRoughness();
    const baseMat = new THREE.MeshStandardMaterial({
      map: this.textures.getNoteAtlas(currency, denomination),
      roughnessMap: r,
      normalMap: p,
      normalScale: new THREE.Vector2(0.3, 0.3),
      roughness: 0.8,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    let decalMat: THREE.MeshBasicMaterial | null = null;
    if (condition === 'dirty') {
      decalMat = new THREE.MeshBasicMaterial({
        map: this.textures.getGrime(),
        transparent: true,
        depthWrite: false,
        opacity: 0.92,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
    } else if (condition === 'marked') {
      decalMat = new THREE.MeshBasicMaterial({
        map: this.textures.getDye(),
        transparent: true,
        depthWrite: false,
        opacity: 0.94,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
    }
    const uvMat = new THREE.MeshBasicMaterial({
      map: this.textures.getUvOverlay(currency, denomination, condition),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const bandMat = new THREE.MeshStandardMaterial({
      map: this.textures.getBand(currency),
      roughness: 0.62,
      metalness: 0.08,
    });
    this.ownedMaterials.push(baseMat, uvMat, bandMat);
    if (decalMat) this.ownedMaterials.push(decalMat);
    const kit: NoteKit = { key, currency, denomination, condition, baseMat, decalMat, uvMat, bandMat };
    this.kits.set(key, kit);
    return kit;
  }

  private makeBundleView(bundle: BanknoteBundle): BundleView {
    const kit = this.getKit(bundle.currency, bundle.denomination, bundle.condition);
    const group = new THREE.Group();
    const base = new THREE.Mesh(this.atlasBoxGeo, kit.baseMat);
    base.castShadow = true;
    base.receiveShadow = true;
    const band = new THREE.Mesh(this.bandGeo, kit.bandMat);
    band.visible = false;
    const decal = new THREE.Mesh(this.overlayGeo, kit.decalMat ?? this.emptyMat);
    decal.renderOrder = 1;
    const uv = new THREE.Mesh(this.overlayGeo, kit.uvMat);
    uv.renderOrder = 2;
    uv.visible = false;
    group.add(base, band, decal, uv);
    this.scene.add(group);
    return {
      id: bundle.id,
      group,
      base,
      band,
      decal,
      uv,
      kitKey: kit.key,
      thick: bundleThickness(bundle.count),
      sig: '',
      cast: true,
    };
  }

  private updateBundleView(view: BundleView, bundle: BanknoteBundle): void {
    const sig = `${bundle.currency}:${bundle.denomination}:${bundle.condition}:${bundle.count}:${bundle.banded ? 1 : 0}`;
    if (view.sig === sig) return;
    view.sig = sig;
    const kit = this.getKit(bundle.currency, bundle.denomination, bundle.condition);
    if (view.kitKey !== kit.key) {
      view.kitKey = kit.key;
      view.base.material = kit.baseMat;
      view.decal.material = kit.decalMat ?? this.emptyMat;
      view.uv.material = kit.uvMat;
      view.band.material = kit.bandMat;
    }
    const thick = bundleThickness(bundle.count);
    view.thick = thick;
    view.base.scale.set(NOTE_LEN, thick, NOTE_WID);
    view.band.visible = bundle.banded;
    view.band.scale.set(1, thick + 0.008, 1);
    view.decal.visible = !!kit.decalMat;
    view.decal.position.y = thick / 2 + 0.0012;
    view.uv.position.y = thick / 2 + 0.0018;
  }

  private makeLooseView(stackId: string, bills: LooseBill[]): LooseView {
    const first = bills[0];
    const kit = this.getKit(first.currency, first.denomination, first.condition);
    const group = new THREE.Group();
    const decal = new THREE.Mesh(this.overlayGeo, kit.decalMat ?? this.emptyMat);
    decal.renderOrder = 1;
    const uv = new THREE.Mesh(this.overlayGeo, kit.uvMat);
    uv.renderOrder = 2;
    uv.visible = false;
    group.add(decal, uv);
    this.scene.add(group);
    const view: LooseView = {
      stackId,
      group,
      bills: [],
      decal,
      uv,
      kitKey: kit.key,
      count: 0,
      sig: '',
      thick: 0,
    };
    this.rebuildLooseView(view, bills);
    return view;
  }

  private rebuildLooseView(view: LooseView, bills: LooseBill[]): void {
    const first = bills[0];
    const condition = bills.some((b) => b.condition !== 'clean')
      ? (bills.find((b) => b.condition !== 'clean')?.condition ?? first.condition)
      : 'clean';
    const count = bills.length;
    const sig = `${first.currency}:${first.denomination}:${condition}:${count}`;
    if (view.sig === sig) return;
    view.sig = sig;
    const kit = this.getKit(first.currency, first.denomination, condition);
    view.kitKey = kit.key;
    view.count = count;
    for (const m of view.bills) {
      view.group.remove(m);
    }
    view.bills = [];
    const layer = 0.0028;
    const centerOffset = ((count - 1) * layer) / 2;
    for (let i = 0; i < count; i += 1) {
      const bill = new THREE.Mesh(this.looseGeo, kit.baseMat);
      bill.position.set((Math.sin(i * 2.7) * 0.5) * 0.004, i * layer - centerOffset, (Math.cos(i * 1.9) * 0.5) * 0.006);
      bill.rotation.y = Math.sin(i * 1.7 + 0.4) * 0.035;
      bill.castShadow = false;
      bill.receiveShadow = true;
      view.group.add(bill);
      view.bills.push(bill);
    }
    const top = ((count - 1) * layer) / 2;
    view.thick = count * layer + 0.002;
    view.decal.material = kit.decalMat ?? this.emptyMat;
    view.decal.visible = !!kit.decalMat;
    view.decal.position.set(0, top + 0.002, 0);
    view.uv.material = kit.uvMat;
    view.uv.position.set(0, top + 0.0026, 0);
  }

  private makeBagView(id: string, slot: number): BagView {
    const group = new THREE.Group();
    const body = new THREE.Mesh(this.bagHitGeo, this.bagMat);
    body.scale.set(1.02, 0.74, 0.86);
    body.castShadow = true;
    body.receiveShadow = true;
    const knotGeo = new THREE.CylinderGeometry(0.035, 0.075, 0.11, 8);
    this.ownedGeometries.push(knotGeo);
    const knot = new THREE.Mesh(knotGeo, this.bagKnotMat);
    knot.position.set(0, 0.175, -0.03);
    knot.rotation.z = 0.18;
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.075), this.bagTagMat);
    tag.position.set(0.02, 0.02, 0.205);
    tag.rotation.x = -0.12;
    group.add(body, knot, tag);
    this.scene.add(group);
    return { group, id, slot };
  }

  // ---------------- Quality / resize / context ----------------

  applyQuality(preset: QualityPreset): void {
    this.quality = preset;
    const dpr = Math.min(window.devicePixelRatio || 1, preset.dprCap);
    this.renderer.setPixelRatio(dpr);
    this.renderer.shadowMap.enabled = preset.shadows;
    const spot = this.env.tableSpot;
    if (spot.castShadow !== preset.shadows) {
      spot.castShadow = preset.shadows;
    }
    if (spot.shadow.mapSize.x !== preset.shadowMapSize) {
      spot.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
      if (spot.shadow.map) {
        spot.shadow.map.dispose();
        spot.shadow.map = null;
      }
    }
    spot.shadow.bias = -0.0008;
    spot.shadow.normalBias = 0.025;
    spot.shadow.camera.near = 0.6;
    spot.shadow.camera.far = 6.5;
    this.resize();
  }

  get pixelRatio(): number {
    return this.renderer.getPixelRatio();
  }

  resize(): void {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.dprCap));
    this.renderer.setSize(width, height, false);
  }

  // ---------------- Camera ----------------

  private computeFocusPose(target: FocusTarget, aimYaw: number, aimPitch: number): { pos: THREE.Vector3; quat: THREE.Quaternion } {
    const pose = FOCUS_POSES[target];
    this.dummy.position.copy(pose.pos);
    this.dummy.up.set(0, 1, 0);
    // Object3D.lookAt points +Z at the target, but cameras look down -Z — aim the dummy at the mirror point.
    this.dummy.lookAt(pose.pos.x * 2 - pose.look.x, pose.pos.y * 2 - pose.look.y, pose.pos.z * 2 - pose.look.z);
    const q = new THREE.Quaternion().copy(this.dummy.quaternion);
    this.euler.set(aimPitch, aimYaw, 0, 'YXZ');
    q.multiply(this.tmpQ.setFromEuler(this.euler));
    return { pos: pose.pos, quat: q };
  }

  private updateCamera(cam: FrameCamera, dt: number): void {
    this.euler.set(cam.pitch, cam.yaw, 0, 'YXZ');
    this.fppPos.set(cam.x, cam.eyeY, cam.z);
    this.fppQuat.setFromEuler(this.euler);
    const smooth = (t: number) => t * t * (3 - 2 * t);

    if (cam.focusMode) {
      const target = cam.focusTarget ?? 'table';
      if (!this.activeFocus) {
        this.activeFocus = target;
        this.camTransition = {
          fromPos: this.camera.position.clone(),
          fromQuat: this.camera.quaternion.clone(),
          elapsed: 0,
          duration: 0.46,
          mode: 'to-focus',
        };
      } else if (this.activeFocus !== target && !this.camTransition) {
        this.activeFocus = target;
        this.camTransition = {
          fromPos: this.camera.position.clone(),
          fromQuat: this.camera.quaternion.clone(),
          elapsed: 0,
          duration: 0.4,
          mode: 'to-focus',
        };
      }
      const focus = this.computeFocusPose(this.activeFocus, cam.focusAimYaw, cam.focusAimPitch);
      this.desiredPos.copy(focus.pos);
      this.desiredQuat.copy(focus.quat);
      if (this.camTransition && this.camTransition.mode === 'to-focus') {
        const tr = this.camTransition;
        tr.elapsed += dt;
        const t = smooth(clamp(tr.elapsed / tr.duration, 0, 1));
        this.camera.position.lerpVectors(tr.fromPos, this.desiredPos, t);
        this.camera.quaternion.slerpQuaternions(tr.fromQuat, this.desiredQuat, t);
        if (t >= 1) this.camTransition = null;
      } else {
        this.camera.position.copy(this.desiredPos);
        this.camera.quaternion.copy(this.desiredQuat);
      }
    } else {
      if (this.activeFocus) {
        this.camTransition = {
          fromPos: this.camera.position.clone(),
          fromQuat: this.camera.quaternion.clone(),
          elapsed: 0,
          duration: 0.36,
          mode: 'to-fpp',
        };
        this.activeFocus = null;
      }
      if (this.camTransition && this.camTransition.mode === 'to-fpp') {
        const tr = this.camTransition;
        tr.elapsed += dt;
        const t = smooth(clamp(tr.elapsed / tr.duration, 0, 1));
        this.camera.position.lerpVectors(tr.fromPos, this.fppPos, t);
        this.camera.quaternion.slerpQuaternions(tr.fromQuat, this.fppQuat, t);
        if (t >= 1) this.camTransition = null;
      } else {
        this.camera.position.copy(this.fppPos);
        this.camera.quaternion.copy(this.fppQuat);
      }
    }

    // Reject shake
    if (this.shake > 0.001) {
      const s = this.shake;
      this.camera.position.x += Math.sin(performance.now() * 0.085) * s * 0.03;
      this.camera.position.y += Math.cos(performance.now() * 0.071) * s * 0.024;
      this.camera.quaternion.multiply(this.tmpQ.setFromEuler(this.euler.set(0, 0, Math.sin(performance.now() * 0.06) * s * 0.02)));
    }

    // FOV: crisp inspect zoom / table focus
    const fovTarget = cam.inspecting ? FOV_INSPECT : cam.focusMode ? FOV_FOCUS : FOV_BASE;
    const k = 1 - Math.exp(-9 * dt);
    this.currentFov += (fovTarget - this.currentFov) * k;
    if (Math.abs(this.camera.fov - this.currentFov) > 0.02) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld(true);
  }

  addInspectRotation(dx: number, dy: number): void {
    this.inspectYaw += dx * 0.0075;
    this.inspectPitch = clamp(this.inspectPitch + dy * 0.0055, -0.55, 0.55);
  }

  rotateHeld(): void {
    this.heldSpin += Math.PI / 2;
  }

  // ---------------- Sync world objects ----------------

  private syncItems(state: GameState): void {
    const seenBundles = new Set<string>();
    const seenLoose = new Set<string>();
    const seenHits = new Set<string>();
    const tableY = PAD_TOP_Y;

    for (const bundle of state.bundles) {
      let view = this.bundleViews.get(bundle.id);
      if (!view) {
        view = this.makeBundleView(bundle);
        this.bundleViews.set(bundle.id, view);
      }
      seenBundles.add(bundle.id);
      this.updateBundleView(view, bundle);
      const zone = bundle.place.zone;
      if (zone === 'hand') {
        view.group.visible = true;
        continue;
      }
      if (zone === 'job') {
        view.group.visible = false;
        continue;
      }
      view.group.visible = true;
      view.group.quaternion.identity();
      const spots = zone === 'staging' ? this.stagingSpot(bundle.place.spot) : this.inspectionSpot(bundle.place.spot);
      const jitter = ((bundle.id.charCodeAt(bundle.id.length - 1) % 7) - 3) * 0.025;
      view.group.position.set(spots.x, tableY + view.thick / 2, spots.z);
      view.group.rotation.y = zone === 'staging' ? jitter : -jitter;
      const key = `bundle:${bundle.id}`;
      let hit = this.hits.get(key);
      if (!hit) hit = this.makeHit({ kind: 'bundle', id: bundle.id }, 0, 0, 0, 1, 1, 1);
      hit.position.copy(view.group.position);
      hit.scale.set(0.25, Math.max(0.1, view.thick + 0.055), 0.13);
      hit.layers.set(1);
      seenHits.add(key);
    }

    for (const [id, view] of this.bundleViews) {
      if (seenBundles.has(id)) continue;
      this.scene.remove(view.group);
      this.bundleViews.delete(id);
    }

    // Loose stacks
    const stacks = new Map<string, LooseBill[]>();
    for (const bill of state.loose) {
      const list = stacks.get(bill.stackId) ?? [];
      list.push(bill);
      stacks.set(bill.stackId, list);
    }
    for (const [stackId, bills] of stacks) {
      let view = this.looseViews.get(stackId);
      if (!view) {
        view = this.makeLooseView(stackId, bills);
        this.looseViews.set(stackId, view);
      }
      seenLoose.add(stackId);
      this.rebuildLooseView(view, bills);
      const zone = bills[0].place.zone;
      if (zone === 'hand') {
        view.group.visible = true;
        continue;
      }
      if (zone === 'job') {
        view.group.visible = false;
        continue;
      }
      view.group.visible = true;
      view.group.quaternion.identity();
      const spot = zone === 'staging' ? this.stagingSpot(bills[0].place.spot ?? 0) : this.inspectionSpot(bills[0].place.spot ?? 0);
      view.group.position.set(spot.x, tableY + view.thick / 2 + 0.001, spot.z);
      view.group.rotation.y = 0;
      const key = `loose:${stackId}`;
      let hit = this.hits.get(key);
      if (!hit) hit = this.makeHit({ kind: 'loose', stackId }, 0, 0, 0, 1, 1, 1);
      hit.position.copy(view.group.position);
      hit.scale.set(0.24, Math.max(0.08, view.thick + 0.055), 0.123);
      hit.layers.set(1);
      seenHits.add(key);
    }
    for (const [id, view] of this.looseViews) {
      if (seenLoose.has(id)) continue;
      this.scene.remove(view.group);
      this.looseViews.delete(id);
    }

    // Disable world hits for held items and remove orphan bundle/loose/bag hits
    const heldBundleId = state.held?.kind === 'bundle' ? state.held.id : null;
    const heldStackId = state.held?.kind === 'loose' ? state.held.stackId : null;
    if (heldBundleId) {
      const h = this.hits.get(`bundle:${heldBundleId}`);
      if (h) h.layers.set(0);
    }
    if (heldStackId) {
      const h = this.hits.get(`loose:${heldStackId}`);
      if (h) h.layers.set(0);
    }
    for (const [key, hit] of this.hits) {
      if (!key.startsWith('bundle:') && !key.startsWith('loose:') && !key.startsWith('bag:')) continue;
      const target = hit.userData.target as InteractTarget;
      if (target.kind === 'bundle') {
        if (!state.bundles.some((b) => b.id === target.id) || heldBundleId === target.id) {
          if (!state.bundles.some((b) => b.id === target.id)) {
            this.hitRoot.remove(hit);
            this.hits.delete(key);
          } else hit.layers.set(0);
        }
      } else if (target.kind === 'loose') {
        if (!stacks.has(target.stackId) || heldStackId === target.stackId) {
          if (!stacks.has(target.stackId)) {
            this.hitRoot.remove(hit);
            this.hits.delete(key);
          } else hit.layers.set(0);
        }
      } else if (target.kind === 'bag') {
        if (!state.bags.some((b) => b.id === target.id)) {
          this.hitRoot.remove(hit);
          this.hits.delete(key);
        }
      }
    }

    // Cash bags on the cart
    const seenBags = new Set<string>();
    for (const bag of state.bags) {
      seenBags.add(bag.id);
      let view = this.bagViews.get(bag.id);
      if (!view) {
        view = this.makeBagView(bag.id, bag.slot);
        this.bagViews.set(bag.id, view);
      }
      const spot = BAG_SPOTS[bag.slot % BAG_SPOTS.length];
      view.group.position.set(spot.x, spot.y + 0.17, spot.z);
      view.group.rotation.y = 0.2 + bag.slot * 0.5;
      view.group.visible = true;
      const key = `bag:${bag.id}`;
      let hit = this.hits.get(key);
      if (!hit) hit = this.makeHit({ kind: 'bag', id: bag.id }, 0, 0, 0, 1, 1, 1);
      hit.position.set(spot.x, spot.y + 0.17, spot.z);
      hit.scale.set(0.5, 0.42, 0.44);
      hit.layers.set(1);
      seenHits.add(key);
    }
    for (const [id, view] of this.bagViews) {
      if (seenBags.has(id)) continue;
      this.scene.remove(view.group);
      this.bagViews.delete(id);
      const key = `bag:${id}`;
      const hit = this.hits.get(key);
      if (hit) {
        this.hitRoot.remove(hit);
        this.hits.delete(key);
      }
    }

    // Tray stacks
    for (const layout of SLOT_LAYOUT) {
      const slot = state.slots[layout.index];
      const sv = this.slotViews[layout.index];
      if (slot.count <= 0) {
        sv.group.visible = false;
        continue;
      }
      sv.group.visible = true;
      const thick = bundleThickness(slot.count);
      sv.base.scale.set(NOTE_LEN, thick, NOTE_WID);
      sv.uv.position.y = thick / 2 + 0.002;
      sv.group.position.set(layout.x, TRAY_FLOOR_Y + thick / 2, layout.z);
    }
  }

  private stagingSpot(index: number): { x: number; z: number } {
    const s = [-2.06, -1.72];
    const zs = [-2.04, -1.65, -1.26];
    const i = clamp(index, 0, 5);
    return { x: s[i % 2], z: zs[Math.floor(i / 2)] };
  }

  private inspectionSpot(index: number): { x: number; z: number } {
    const s = [1.72, 2.06];
    const zs = [-2.04, -1.65, -1.26];
    const i = clamp(index, 0, 5);
    return { x: s[i % 2], z: zs[Math.floor(i / 2)] };
  }

  // ---------------- Held item spring-damper ----------------

  private updateHeld(state: GameState, cam: FrameCamera, dt: number): void {
    const heldKey = state.held ? (state.held.kind === 'bundle' ? `b:${state.held.id}` : `l:${state.held.stackId}`) : null;
    if (heldKey !== this.heldKey) {
      this.heldKey = heldKey;
      this.heldSpin = 0;
      this.inspectYaw = 0;
      this.inspectPitch = 0;
      this.springVel.set(0, 0, 0);
      if (heldKey) {
        this.computeHeldTarget(cam, true);
        this.springPos.copy(this.desiredPos);
        this.springQuat.copy(this.desiredQuat);
      }
    }
    if (!heldKey) {
      this.inspectBlend += (0 - this.inspectBlend) * Math.min(1, dt * 12);
      return;
    }

    this.inspectBlend += ((cam.inspecting ? 1 : 0) - this.inspectBlend) * Math.min(1, dt * 11);
    if (!cam.inspecting) {
      const k = Math.min(1, dt * 8);
      this.inspectYaw += (0 - this.inspectYaw) * k;
      this.inspectPitch += (0 - this.inspectPitch) * k;
    }

    this.computeHeldTarget(cam, false);

    // Semi-implicit spring-damper integrated in small substeps for stability at low FPS.
    const stiffness = 185;
    const damping = 24;
    let remaining = Math.min(dt, 0.05);
    while (remaining > 0) {
      const h = Math.min(remaining, 1 / 120);
      remaining -= h;
      this.tmpV.copy(this.desiredPos).sub(this.springPos).multiplyScalar(stiffness);
      this.tmpV.addScaledVector(this.springVel, -damping);
      this.springVel.addScaledVector(this.tmpV, h);
      this.springPos.addScaledVector(this.springVel, h);
    }
    this.springQuat.slerp(this.desiredQuat, 1 - Math.exp(-15 * dt));

    const view = state.held?.kind === 'bundle' ? this.bundleViews.get(state.held.id) : state.held?.kind === 'loose' ? this.looseViews.get(state.held.stackId) : null;
    if (view) {
      view.group.position.copy(this.springPos);
      view.group.quaternion.copy(this.springQuat);
    }
  }

  private computeHeldTarget(cam: FrameCamera, snap: boolean): void {
    const b = 1 - (1 - this.inspectBlend) * (1 - this.inspectBlend) * (1 - this.inspectBlend);
    const lx = THREE.MathUtils.lerp(0.36, 0.0, b);
    const ly = THREE.MathUtils.lerp(-0.3, -0.015, b);
    const lz = THREE.MathUtils.lerp(-0.66, -0.52, b);
    this.tmpV.set(lx, ly, lz);
    this.camera.localToWorld(this.tmpV);
    this.desiredPos.copy(this.tmpV);

    if (this.inspectBlend > 0.45) {
      // Inspection pose: face the note toward the camera, readable via double-sided paper.
      const spin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), this.inspectYaw * 0.85 + this.heldSpin);
      const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2 + 0.08 + this.inspectPitch * 0.8);
      this.desiredQuat.copy(this.camera.quaternion).multiply(spin).multiply(tilt);
    } else {
      this.euler.set(0.6, -0.55 + this.heldSpin + this.inspectYaw, 0.08, 'YXZ');
      this.desiredQuat.copy(this.camera.quaternion).multiply(this.tmpQ.setFromEuler(this.euler));
    }
    void snap;
  }

  // ---------------- Hits / raycast / highlight ----------------

  raycast(maxDistance = MAX_INTERACT_DIST): HoverHit | null {
    if (this.contextLost) return null;
    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera);
    this.raycaster.layers.set(1);
    this.raycaster.far = maxDistance;
    const inter = this.raycaster.intersectObjects(this.hitRoot.children, false);
    for (const h of inter) {
      if (h.distance > maxDistance) continue;
      const t = h.object.userData.target as InteractTarget | undefined;
      if (t) return { target: t, distance: h.distance };
    }
    return null;
  }

  setHover(target: InteractTarget | null, color = 0xffc46b): void {
    if (!target) {
      this.highlight.visible = false;
      return;
    }
    const hit = this.hits.get(targetKeyOf(target));
    if (!hit || hit.layers.mask !== 2) {
      this.highlight.visible = false;
      return;
    }
    this.highlight.visible = true;
    this.highlight.position.copy(hit.position);
    this.highlight.scale.copy(hit.scale).multiplyScalar(1.05);
    this.highlight.quaternion.copy(hit.quaternion);
    this.highlightMat.color.setHex(color);
  }

  // ---------------- Displays / environmental effects ----------------

  private syncDisplays(state: GameState, dt: number): void {
    // Detect completion of strapper jobs for display flashes
    if (this.prevJob && this.prevJob.station === 'strapper' && !state.job) {
      const rejected = state.economy.rejectedScans > this.prevRejectedScans;
      if (rejected) {
        this.rejectFlash = 1.7;
        this.shake = 0.6;
        this.particles.burst(
          { x: ANCHORS.strapper.x, y: 1.35, z: -3.15 },
          18,
          { speed: [0.4, 1.3], up: [0.3, 1.6], spreadX: 0.5, colors: [0xff5f6d, 0xff9a5c, 0xffd0d5], life: [0.3, 0.65], gravity: 4 },
        );
      } else {
        this.okFlash = 1.9;
        this.lastOkValue = this.prevJob.value;
        this.lastOkCurrency = this.prevJob.currency;
        this.particles.burst(
          { x: ANCHORS.strapper.x - 0.36, y: 1.1, z: -3.12 },
          26,
          { speed: [0.35, 1.2], up: [0.4, 1.8], spreadX: 0.45, colors: [0x69f0b0, 0xffd36e, 0xffffff], life: [0.4, 0.8], gravity: 2.4 },
        );
      }
    }
    this.prevRejectedScans = state.economy.rejectedScans;
    this.prevJob = state.job
      ? {
          station: state.job.station,
          value: state.job.value,
          count: state.job.count,
          currency: state.job.currency,
          denomination: state.job.denomination,
        }
      : null;

    this.okFlash = Math.max(0, this.okFlash - dt);
    this.rejectFlash = Math.max(0, this.rejectFlash - dt);
    this.shake = Math.max(0, this.shake - dt * 2.4);

    const job = state.job;
    const env = this.env;

    // Machine displays
    let display: MachineDisplay;
    if (job?.station === 'strapper') {
      const symbol = CURRENCY_META[job.currency].symbol;
      if (job.banding) {
        display = {
          line1: 'BANDING STACK',
          line2: formatValue(job.currency, job.value),
          accent: '#ffb454',
          status: 'busy',
        };
      } else {
        display = {
          line1: `COUNTING · ${job.count} × ${symbol}${job.denomination}`,
          line2: formatValue(job.currency, Math.round((job.value * job.elapsed) / Math.max(0.01, job.duration))),
          accent: '#5fd8ff',
          status: 'busy',
        };
      }
    } else if (job?.station === 'wash') {
      display = {
        line1: 'WASH CYCLE RUNNING',
        line2: `${Math.round((job.elapsed / job.duration) * 100)}%`,
        accent: '#5fd8ff',
        status: 'busy',
      };
    } else if (job?.station === 'shredder') {
      display = { line1: 'DESTROYING', line2: 'SHRED', accent: '#ff6b6b', status: 'busy' };
    } else if (this.rejectFlash > 0) {
      display = { line1: 'REJECTED · CONTAMINATED', line2: 'VALUE 0', accent: '#ff5f6d', status: 'reject' };
    } else if (this.okFlash > 0) {
      display = { line1: 'VERIFIED & STRAPPED', line2: formatValue(this.lastOkCurrency, this.lastOkValue), accent: '#69f0b0', status: 'ok' };
    } else {
      display = { line1: 'COUNTER / STRAPPER', line2: 'READY', accent: '#ffb454', status: 'idle' };
    }
    const sig = `${display.line1}|${display.line2}|${display.accent}|${display.status}`;
    if (sig !== this.displaySig) {
      this.displaySig = sig;
      env.strapperCtx.drawImage(makeMachineDisplay(display), 0, 0);
      env.strapperTexture.needsUpdate = true;
    }

    // Tray LCDs
    for (const layout of SLOT_LAYOUT) {
      const slot = state.slots[layout.index];
      const tsig = `${slot.count}`;
      if (this.slotSigs[layout.index] !== tsig) {
        this.slotSigs[layout.index] = tsig;
        env.trayCtxs[layout.index].drawImage(makeTrayLabel(layout.currency, layout.denomination, slot.count), 0, 0);
        env.trayTextures[layout.index].needsUpdate = true;
      }
    }

    // Wall contract board (2 Hz for timer, immediate on changes)
    this.boardClock += dt;
    const c = state.contract;
    let boardSig = `${state.phase}|${state.contractOrdinal}|${state.economy.reputation}`;
    if (c) {
      boardSig += `|${c.timeLeft.toFixed(1)}|${Object.values(c.delivered).join(',')}|${state.phaseTimer.toFixed(1)}`;
    }
    if (state.boardDirty || boardSig !== this.boardSig) {
      state.boardDirty = false;
      this.boardSig = boardSig;
      env.boardCtx.drawImage(makeBoardCanvas(c, state.phase, state.phaseTimer, state.economy.reputation), 0, 0);
      env.boardTexture.needsUpdate = true;
    }

    // LEDs, rollers and faucet
    const isStrap = job?.station === 'strapper';
    const isWash = job?.station === 'wash';
    const isShred = job?.station === 'shredder';
    env.strapperLedMats.green.color.setHex(!isStrap && this.rejectFlash <= 0 ? 0x69f0b0 : 0x173a29);
    env.strapperLedMats.amber.color.setHex(isStrap ? 0xffb454 : 0x4a3616);
    env.strapperLedMats.red.color.setHex(this.rejectFlash > 0 ? 0xff5f6d : 0x451a1d);
    env.washLedMat.color.setHex(isWash ? 0x7fe9ff : 0x1c5c68);
    env.shredLedMat.color.setHex(isShred ? 0xff5f6d : 0x6a2428);
    env.faucetStream.visible = isWash;
    if (isWash) {
      const k = Math.sin(performance.now() * 0.03) * 0.025;
      env.faucetStream.scale.set(1 + k, 1 + k * 4, 1 + k);
    }
    for (const roller of env.strapperRollers) {
      if (isStrap) roller.rotation.x -= dt * (job?.banding ? 3.5 : 14);
    }
    for (const roller of env.shredRollers) {
      if (isShred) roller.rotation.x += dt * 22;
    }
    env.washWaterMat.emissiveIntensity = 0.65 + Math.sin(performance.now() * 0.004) * 0.12 + (isWash ? 0.35 : 0);
  }

  private updateUv(state: GameState, dt: number): void {
    const target = state.uvOn ? 1 : 0;
    this.uvBlend += (target - this.uvBlend) * Math.min(1, dt * 8);
    const u = this.uvBlend;
    const env = this.env;
    env.uvCone.visible = u > 0.015;
    env.uvConeMat.opacity = 0.115 * u;
    env.uvTubeMat.emissiveIntensity = 0.05 + 3.2 * u;
    env.uvGlowMat.color.setRGB(0.055 + 0.55 * u, 0.06 + 0.32 * u, 0.09 + 0.95 * u);
    env.uvLight.intensity = 18 * u;
    env.uvSpot.intensity = 46 * u;
    env.hemi.color.copy(this.hemiBase).lerp(this.hemiUv, u);
    env.hemi.intensity = THREE.MathUtils.lerp(this.baseHemi, 0.3, u);
    env.tableSpot.intensity = THREE.MathUtils.lerp(this.baseTableSpot, 26, u);
    for (const f of env.tableFills) f.intensity = THREE.MathUtils.lerp(this.baseTableFill, 1.6, u);
    env.aisleFills[0].intensity = THREE.MathUtils.lerp(this.baseAisle[0], 5, u);
    env.aisleFills[1].intensity = THREE.MathUtils.lerp(this.baseAisle[1], 3.2, u);
    for (let i = 0; i < env.stationFills.length; i += 1) {
      env.stationFills[i].intensity = THREE.MathUtils.lerp(this.baseStations[i] ?? 0, (this.baseStations[i] ?? 0) * 0.22, u);
    }
    env.neonLight.intensity = this.baseNeon + Math.sin(performance.now() * 0.009) * 0.35;

    const show = u > 0.02;
    const uvOpacity = clamp(u * 1.25, 0, 1);
    for (const view of this.bundleViews.values()) {
      view.uv.visible = show && view.group.visible;
      (view.uv.material as THREE.MeshBasicMaterial).opacity = uvOpacity;
    }
    for (const view of this.looseViews.values()) {
      view.uv.visible = show && view.group.visible;
      (view.uv.material as THREE.MeshBasicMaterial).opacity = uvOpacity;
    }
    for (const sv of this.slotViews) {
      sv.uv.visible = show && sv.group.visible;
      (sv.uv.material as THREE.MeshBasicMaterial).opacity = uvOpacity;
    }
  }

  private updateFx(dt: number): void {
    this.particles.update(dt);
    if (this.capsuleT >= 0) {
      this.capsuleT += dt / 0.95;
      if (this.capsuleT >= 1) {
        this.capsuleT = -1;
        this.capsule.visible = false;
      } else {
        const t = this.capsuleT;
        const p0 = new THREE.Vector3(4.98, 1.3, -1.5);
        const p1 = new THREE.Vector3(5.26, 1.45, -1.5);
        const p2 = new THREE.Vector3(5.34, 2.35, -1.5);
        const p3 = new THREE.Vector3(5.34, 3.15, -1.5);
        const p4 = new THREE.Vector3(5.0, 3.15, -1.25);
        const curve = new THREE.CatmullRomCurve3([p0, p1, p2, p3, p4]);
        curve.getPoint(t, this.capsule.position);
        this.capsule.visible = true;
        this.capsule.scale.setScalar(1 - Math.max(0, t - 0.82) * 2.6);
      }
    }
    this.dust.rotation.y = Math.sin(performance.now() * 0.00004) * 0.02;
    this.dust.position.y = Math.sin(performance.now() * 0.00016) * 0.03;
  }

  handleSimEvent(ev: SimEvent): void {
    if (ev.type !== 'fx') return;
    switch (ev.name) {
      case 'wash-burst':
        this.particles.burst(
          { x: ANCHORS.wash.x, y: 1.0, z: -3.55 },
          72,
          {
            speed: [0.25, 1.15],
            up: [0.9, 2.7],
            spreadX: 0.55,
            colors: [0xd9fbff, 0x8fe8ff, 0x4fc3e8, 0xffffff],
            life: [0.5, 1.15],
            gravity: 3.6,
            drag: 1.1,
          },
        );
        break;
      case 'clean':
        this.particles.burst(
          { x: ANCHORS.wash.x, y: 1.05, z: -3.55 },
          34,
          { speed: [0.2, 0.7], up: [0.6, 1.8], spreadX: 0.5, colors: [0xc8fff4, 0xffffff, 0x7fe9ff], life: [0.4, 0.8], gravity: 2.2 },
        );
        break;
      case 'strap-ok':
        this.particles.burst(
          { x: ANCHORS.strapper.x - 0.36, y: 1.1, z: -3.12 },
          24,
          { speed: [0.35, 1.15], up: [0.4, 1.7], spreadX: 0.45, colors: [0x69f0b0, 0xffd36e, 0xffffff], life: [0.4, 0.8], gravity: 2.4 },
        );
        break;
      case 'strap-reject':
        this.shake = 0.6;
        this.particles.burst(
          { x: ANCHORS.strapper.x, y: 1.35, z: -3.15 },
          18,
          { speed: [0.4, 1.3], up: [0.3, 1.6], spreadX: 0.5, colors: [0xff5f6d, 0xff9a5c, 0xffd0d5], life: [0.3, 0.65], gravity: 4 },
        );
        break;
      case 'shred':
        this.particles.burst(
          { x: ANCHORS.shredder.x, y: 1.18, z: ANCHORS.shredder.z },
          26,
          {
            speed: [0.2, 0.9],
            up: [0.5, 1.6],
            spreadX: 0.34,
            colors: [0xe8e4d5, 0xb8b29e, 0xff8a92, 0x9aa4b2],
            life: [0.45, 0.95],
            gravity: 3.3,
            drag: 2.2,
          },
        );
        break;
      case 'chute':
        this.particles.burst(
          { x: 4.92, y: 1.3, z: -1.5 },
          44,
          { speed: [0.4, 1.5], up: [0.1, 1.5], spreadX: 0.5, colors: [0x69f0b0, 0x5fd8ff, 0xffd36e, 0xffffff], life: [0.4, 0.9], gravity: 1.5 },
        );
        this.capsuleT = 0;
        this.capsule.visible = true;
        break;
      case 'split':
        this.particles.burst(
          { x: this.springPos.x + this.camera.getWorldDirection(new THREE.Vector3()).x * 0.4, y: this.springPos.y, z: this.springPos.z + this.camera.getWorldDirection(new THREE.Vector3()).z * 0.4 },
          14,
          { speed: [0.15, 0.55], up: [0.2, 0.8], spreadX: 0.22, colors: [0xffe0a0, 0xffffff, 0x8fe8ff], life: [0.3, 0.6], gravity: 1.6 },
        );
        break;
      default:
        break;
    }
  }

  // ---------------- Main frame ----------------

  render(state: GameState, cam: FrameCamera, dt: number): void {
    if (this.disposed || this.contextLost) return;
    const step = Math.min(Math.max(dt, 0), 0.05);
    this.syncItems(state);
    this.updateCamera(cam, step);
    this.updateHeld(state, cam, step);
    this.updateUv(state, step);
    this.syncDisplays(state, step);
    this.updateFx(step);
    this.renderer.render(this.scene, this.camera);
  }

  getStats(): { calls: number; triangles: number; geometries: number; textures: number; pixelRatio: number; particles: number } {
    return {
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
      pixelRatio: this.renderer.getPixelRatio(),
      particles: this.particles.aliveCount,
    };
  }

  setHoverColor(color: number): void {
    this.highlightMat.color.setHex(color);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.resizeObserver.disconnect();
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.env.dispose();
    this.textures.dispose();
    for (const g of [this.atlasBoxGeo, this.overlayGeo, this.bandGeo, this.looseGeo, this.hitGeo, this.bagHitGeo, ...this.ownedGeometries]) g.dispose();
    for (const m of [this.bagMat, this.bagKnotMat, this.bagTagMat, this.hitMat, this.emptyMat, ...this.ownedMaterials]) m.dispose();
    for (const t of this.ownedTextures) t.dispose();
    this.renderer.dispose();
    if (this.canvas.parentElement === this.container) this.container.removeChild(this.canvas);
  }
}

export { QUALITY_PRESETS };
