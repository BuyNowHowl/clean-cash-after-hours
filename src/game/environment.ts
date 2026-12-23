import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  ANCHORS,
  CURRENCY_META,
  ROOM,
  SLOT_LAYOUT,
  STAGING_SPOTS,
  TABLE,
  type Currency,
} from './state';
import {
  ProceduralTextures,
  canvasTexture,
  makeCanvas,
  type Quality,
  type QualityPreset,
} from './textures';
import {
  makeBoardCanvas,
  makeCautionCanvas,
  makeDoorCanvas,
  makeMachineDisplay,
  makeNeonCanvas,
  makePosterCanvas,
  makeStationSign,
  makeTrayLabel,
} from './signs';

export type FocusTarget = 'table' | 'wash' | 'strapper' | 'shredder' | 'chute' | 'cart' | 'uvlamp';

export interface FocusPose {
  pos: THREE.Vector3;
  look: THREE.Vector3;
}

export const FOCUS_POSES: Record<FocusTarget, FocusPose> = {
  table: { pos: new THREE.Vector3(0, 1.74, 0.55), look: new THREE.Vector3(0, 0.93, -1.72) },
  wash: { pos: new THREE.Vector3(-3.85, 1.72, -1.62), look: new THREE.Vector3(-3.85, 1.42, -3.95) },
  strapper: { pos: new THREE.Vector3(3.85, 1.72, -1.64), look: new THREE.Vector3(3.85, 1.36, -3.95) },
  shredder: { pos: new THREE.Vector3(3.85, 1.62, 0.18), look: new THREE.Vector3(3.85, 0.98, -1.35) },
  chute: { pos: new THREE.Vector3(2.95, 1.66, -1.5), look: new THREE.Vector3(5.4, 1.72, -1.5) },
  cart: { pos: new THREE.Vector3(-3.35, 1.64, 0.34), look: new THREE.Vector3(-3.35, 0.98, -1.45) },
  uvlamp: { pos: new THREE.Vector3(0, 1.74, 0.55), look: new THREE.Vector3(0, 2.15, -1.67) },
};

export const BAG_SPOTS: Array<{ x: number; y: number; z: number }> = [
  { x: -3.52, y: 0.82, z: -1.63 },
  { x: -3.2, y: 0.82, z: -1.54 },
  { x: -3.47, y: 0.82, z: -1.24 },
];

export interface EnvironmentHandles {
  hemi: THREE.HemisphereLight;
  tableSpot: THREE.SpotLight;
  tableFills: THREE.PointLight[];
  aisleFills: THREE.PointLight[];
  stationFills: THREE.PointLight[];
  uvLight: THREE.PointLight;
  uvSpot: THREE.SpotLight;
  uvCone: THREE.Mesh;
  uvConeMat: THREE.MeshBasicMaterial;
  uvTubeMat: THREE.MeshStandardMaterial;
  uvGlowMat: THREE.MeshBasicMaterial;
  neonMat: THREE.MeshBasicMaterial;
  neonLight: THREE.PointLight;
  trayCanvases: HTMLCanvasElement[];
  trayCtxs: CanvasRenderingContext2D[];
  trayTextures: THREE.CanvasTexture[];
  trayCanvasCache: string[];
  boardCanvas: HTMLCanvasElement;
  boardCtx: CanvasRenderingContext2D;
  boardTexture: THREE.CanvasTexture;
  strapperCanvas: HTMLCanvasElement;
  strapperCtx: CanvasRenderingContext2D;
  strapperTexture: THREE.CanvasTexture;
  washWaterMat: THREE.MeshStandardMaterial;
  washWater: THREE.Mesh;
  faucetStream: THREE.Mesh;
  strapperRollers: THREE.Mesh[];
  strapperLedMats: Record<'green' | 'amber' | 'red', THREE.MeshBasicMaterial>;
  washLedMat: THREE.MeshBasicMaterial;
  shredLedMat: THREE.MeshBasicMaterial;
  shredRollers: THREE.Mesh[];
  chuteGlowMat: THREE.MeshBasicMaterial;
  dispose(): void;
}

/** Collects static geometry by material and merges it into a handful of draw calls. */
class StaticBatcher {
  private readonly buckets = new Map<
    string,
    { material: THREE.Material; geos: THREE.BufferGeometry[]; cast: boolean; receive: boolean }
  >();

  addBox(
    key: string,
    material: THREE.Material,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    opts: { rx?: number; ry?: number; rz?: number; uv?: [number, number]; cast?: boolean; receive?: boolean } = {},
  ): void {
    const geo = new THREE.BoxGeometry(w, h, d);
    if (opts.uv) this.scaleUV(geo, opts.uv[0], opts.uv[1]);
    this.push(key, material, geo, x, y, z, opts);
  }

  addGeo(
    key: string,
    material: THREE.Material,
    geo: THREE.BufferGeometry,
    x: number,
    y: number,
    z: number,
    opts: { rx?: number; ry?: number; rz?: number; uv?: [number, number]; cast?: boolean; receive?: boolean } = {},
  ): void {
    if (opts.uv) this.scaleUV(geo, opts.uv[0], opts.uv[1]);
    this.push(key, material, geo, x, y, z, opts);
  }

  addCylinder(
    key: string,
    material: THREE.Material,
    rTop: number,
    rBottom: number,
    height: number,
    radialSegments: number,
    x: number,
    y: number,
    z: number,
    opts: { rx?: number; ry?: number; rz?: number; open?: boolean; uv?: [number, number]; cast?: boolean; receive?: boolean } = {},
  ): void {
    const geo = new THREE.CylinderGeometry(rTop, rBottom, height, radialSegments, 1, opts.open ?? false);
    if (opts.uv) this.scaleUV(geo, opts.uv[0], opts.uv[1]);
    this.push(key, material, geo, x, y, z, opts);
  }

  addTorus(
    key: string,
    material: THREE.Material,
    radius: number,
    tube: number,
    radialSegments: number,
    tubularSegments: number,
    arc: number,
    x: number,
    y: number,
    z: number,
    opts: { rx?: number; ry?: number; rz?: number; cast?: boolean; receive?: boolean } = {},
  ): void {
    const geo = new THREE.TorusGeometry(radius, tube, radialSegments, tubularSegments, arc);
    this.push(key, material, geo, x, y, z, opts);
  }

  private scaleUV(geo: THREE.BufferGeometry, ru: number, rv: number): void {
    const uv = geo.getAttribute('uv');
    if (!uv) return;
    for (let i = 0; i < uv.count; i += 1) {
      uv.setXY(i, uv.getX(i) * ru, uv.getY(i) * rv);
    }
    uv.needsUpdate = true;
  }

  private push(
    key: string,
    material: THREE.Material,
    geo: THREE.BufferGeometry,
    x: number,
    y: number,
    z: number,
    opts: { rx?: number; ry?: number; rz?: number; cast?: boolean; receive?: boolean },
  ): void {
    const cast = opts.cast ?? false;
    const receive = opts.receive ?? true;
    const fullKey = `${key}:${cast ? 1 : 0}${receive ? 1 : 0}`;
    let bucket = this.buckets.get(fullKey);
    if (!bucket) {
      bucket = { material, geos: [], cast, receive };
      this.buckets.set(fullKey, bucket);
    }
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(opts.rx ?? 0, opts.ry ?? 0, opts.rz ?? 0, 'XYZ'));
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
    geo.applyMatrix4(m);
    bucket.geos.push(geo);
  }

  build(scene: THREE.Scene): void {
    for (const bucket of this.buckets.values()) {
      if (bucket.geos.length === 0) continue;
      const merged = mergeGeometries(bucket.geos, false);
      for (const g of bucket.geos) g.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, bucket.material);
      mesh.castShadow = bucket.cast;
      mesh.receiveShadow = bucket.receive;
      mesh.name = 'static-batch';
      scene.add(mesh);
    }
    this.buckets.clear();
  }
}

function makePlaneSign(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  opts: { basic?: boolean; transparent?: boolean; additive?: boolean; aniso?: number; emissive?: number } = {},
): { mesh: THREE.Mesh; texture: THREE.CanvasTexture; material: THREE.Material } {
  const texture = canvasTexture(canvas, { srgb: true, anisotropy: opts.aniso ?? 4 });
  let material: THREE.Material;
  if (opts.basic) {
    material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: opts.transparent ?? false,
      blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: !opts.transparent && !opts.additive,
      toneMapped: false,
    });
  } else {
    material = new THREE.MeshStandardMaterial({
      map: texture,
      roughness: 0.72,
      metalness: 0.05,
      emissive: 0xffffff,
      emissiveMap: texture,
      emissiveIntensity: opts.emissive ?? 0.12,
    });
  }
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
  return { mesh, texture, material };
}

/**
 * Builds the entire static backroom: architecture, furniture, signage, lighting and
 * dynamic display surfaces. Repeated geometry is merged by material, keeping draw calls low.
 */
export function buildEnvironment(
  scene: THREE.Scene,
  tex: ProceduralTextures,
  quality: QualityPreset,
  maxAnisotropy: number,
): EnvironmentHandles {
  const batch = new StaticBatcher();
  const aniso = Math.max(1, Math.min(maxAnisotropy, quality.anisotropy));
  const W = ROOM.halfW;
  const D = ROOM.halfD;
  const H = ROOM.height;
  const disposableTextures: THREE.Texture[] = [];
  const disposableMaterials: THREE.Material[] = [];
  const disposableGeometries: THREE.BufferGeometry[] = [];
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposableMaterials.push(m);
    return m;
  };

  // ---------- Materials ----------
  const floorMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: tex.getFloor(),
      roughnessMap: tex.getFloorRoughness(),
      roughness: 0.82,
      metalness: 0.16,
      color: 0xd7dde6,
    }),
  );
  const ceilingMat = trackMat(
    new THREE.MeshStandardMaterial({ map: tex.getCeiling(), roughness: 0.94, metalness: 0.05, color: 0x9fa4ad }),
  );
  const wallUpperMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: tex.getWall(),
      roughnessMap: tex.getWallRoughness(),
      roughness: 0.95,
      metalness: 0.02,
      color: 0x8b929d,
    }),
  );
  const tileMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: tex.getTileWall(),
      roughnessMap: tex.getTileWallRoughness(),
      roughness: 0.55,
      metalness: 0.18,
      color: 0xa6acb6,
    }),
  );
  const trimMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x171b20, roughness: 0.5, metalness: 0.55 }));
  const darkMetalMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: tex.getMetal(),
      roughnessMap: tex.getMetalRoughness(),
      normalMap: tex.getMetalNormal(),
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.62,
      metalness: 0.72,
      color: 0x777f8c,
    }),
  );
  const worktopMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: tex.getMetal(),
      roughnessMap: tex.getMetalRoughness(),
      roughness: 0.68,
      metalness: 0.45,
      color: 0x69717e,
    }),
  );
  const steelMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: tex.getMetal(),
      roughnessMap: tex.getMetalRoughness(),
      normalMap: tex.getMetalNormal(),
      normalScale: new THREE.Vector2(0.25, 0.25),
      roughness: 0.34,
      metalness: 0.86,
      color: 0xd0d6df,
    }),
  );
  const brassMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: tex.getMetal(),
      roughnessMap: tex.getMetalRoughness(),
      roughness: 0.3,
      metalness: 0.88,
      color: 0xc99552,
    }),
  );
  const rubberMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: tex.getRubber(),
      roughnessMap: tex.getRubberRoughness(),
      roughness: 0.93,
      metalness: 0.0,
      color: 0xcfd3da,
    }),
  );
  const darkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x0d1014, roughness: 0.62, metalness: 0.35 }));
  const panelMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1c2128, roughness: 0.56, metalness: 0.42 }));
  const greenMetalMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x16241f, roughness: 0.58, metalness: 0.4 }));
  const cardboardMat = trackMat(
    new THREE.MeshStandardMaterial({ map: tex.getFabric(), color: 0xb08a5c, roughness: 0.95, metalness: 0.0 }),
  );
  const cardboardDarkMat = trackMat(
    new THREE.MeshStandardMaterial({ map: tex.getFabric(), color: 0x6d6251, roughness: 0.95, metalness: 0.0 }),
  );
  const oliveMat = trackMat(
    new THREE.MeshStandardMaterial({ map: tex.getFabric(), color: 0x66715c, roughness: 0.96, metalness: 0.0 }),
  );
  const shadeMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: tex.getMetal(),
      roughnessMap: tex.getMetalRoughness(),
      roughness: 0.5,
      metalness: 0.7,
      color: 0x4d5560,
      side: THREE.DoubleSide,
    }),
  );
  const warmEmissiveMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xffd9a6, toneMapped: false }),
  );
  const dimAccentMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x274855, toneMapped: false }));
  const yellowLineMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xb98a24, toneMapped: false }));
  const glassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x9fdcff,
      transparent: true,
      opacity: 0.2,
      roughness: 0.05,
      metalness: 0.1,
      emissive: 0x1c5f7c,
      emissiveIntensity: 0.55,
      depthWrite: false,
    }),
  );

  // ---------- Shell ----------
  // Floor + ceiling slabs
  batch.addBox('floor', floorMat, W * 2 + 0.3, 0.1, D * 2 + 0.3, 0, -0.05, 0, { uv: [2.8, 2.2], receive: true });
  batch.addBox('ceiling', ceilingMat, W * 2 + 0.3, 0.1, D * 2 + 0.3, 0, H + 0.05, 0, { uv: [2.4, 1.9], receive: true });
  // Ceiling beams and ducting
  for (const z of [-2.9, 0, 2.9]) {
    batch.addBox('beam', trimMat, W * 2, 0.14, 0.18, 0, H - 0.07, z, { uv: [8, 1] });
  }
  batch.addBox('duct', darkMetalMat, 8.8, 0.28, 0.38, 0, H - 0.26, 1.25, { uv: [6, 0.6], cast: false });
  for (let i = 0; i < 7; i += 1) {
    batch.addBox('duct-vent', darkMat, 0.06, 0.2, 0.39, -3.3 + i * 0.16, H - 0.26, 1.25);
  }
  for (const x of [-3.4, 0, 3.4]) {
    batch.addBox('duct-hanger', trimMat, 0.04, 0.34, 0.46, x, H - 0.14, 1.25);
  }
  // Back wall pipes
  for (const [y, z, r, matKey, mat] of [
    [3.1, -4.2, 0.055, 'pipe-dark', darkMetalMat],
    [2.98, -4.24, 0.035, 'pipe-copper', brassMat],
  ] as const) {
    batch.addCylinder(matKey, mat, r, r, W * 2, 10, 0, y, z, { rz: Math.PI / 2, uv: [10, 1] });
    for (const x of [-4.2, -1.4, 1.4, 4.2]) {
      batch.addBox(`${matKey}-bracket`, trimMat, 0.06, 0.16, 0.14, x, y - 0.03, z - 0.03, { ry: 0 });
    }
  }
  // Walls: 1.18 m tiled wainscot + charcoal concrete upper wall
  const wainscot = 1.18;
  const upperH = H - wainscot;
  // Back
  batch.addBox('wall-upper', wallUpperMat, W * 2 + 0.3, upperH, 0.15, 0, wainscot + upperH / 2, -D - 0.075, { uv: [4.6, 1.05] });
  batch.addBox('wall-tile', tileMat, W * 2 + 0.3, wainscot, 0.17, 0, wainscot / 2, -D - 0.065, { uv: [7.2, 1.05] });
  batch.addBox('wall-trim', trimMat, W * 2, 0.065, 0.055, 0, wainscot, -D + 0.025);
  // Front
  batch.addBox('wall-upper', wallUpperMat, W * 2 + 0.3, upperH, 0.15, 0, wainscot + upperH / 2, D + 0.075, { uv: [4.6, 1.05] });
  batch.addBox('wall-tile', tileMat, W * 2 + 0.3, wainscot, 0.17, 0, wainscot / 2, D + 0.065, { uv: [7.2, 1.05] });
  batch.addBox('wall-trim', trimMat, W * 2, 0.065, 0.055, 0, wainscot, D - 0.025);
  // Left / right
  for (const side of [-1, 1]) {
    const cx = side * (W + 0.075);
    batch.addBox('wall-upper', wallUpperMat, 0.15, upperH, D * 2 + 0.3, cx, wainscot + upperH / 2, 0, { uv: [3.6, 1.05] });
    batch.addBox('wall-tile', tileMat, 0.17, wainscot, D * 2 + 0.3, side * (W + 0.065), wainscot / 2, 0, { uv: [5.6, 1.05] });
    batch.addBox('wall-trim', trimMat, 0.055, 0.065, D * 2, side * (W - 0.025), wainscot, 0);
  }
  // Baseboards
  for (const side of [-1, 1]) {
    batch.addBox('baseboard', trimMat, W * 2, 0.1, 0.04, 0, 0.05, side * (D - 0.02));
    batch.addBox('baseboard', trimMat, 0.04, 0.1, D * 2, side * (W - 0.02), 0.05, 0);
  }
  // Linear ceiling lights (emissive strips) over aisles
  for (const x of [-3.2, 3.2]) {
    for (const z of [-1.2, 1.8]) {
      batch.addBox('strip-housing', trimMat, 0.28, 0.08, 1.8, x, H - 0.2, z);
      batch.addBox('strip-glow', warmEmissiveMat, 0.18, 0.03, 1.65, x, H - 0.25, z);
    }
  }
  // Anti-fatigue mat + floor marking lines
  batch.addBox('floor-mat', rubberMat, 4.0, 0.016, 0.78, 0, 0.008, -0.38, { uv: [4.6, 0.9], receive: true });
  for (const z of [-0.08, -0.74]) {
    batch.addBox('floor-line', yellowLineMat, 4.3, 0.006, 0.035, 0, 0.006, z, { receive: false });
  }
  for (const x of [-2.15, 2.15]) {
    batch.addBox('floor-line', yellowLineMat, 0.035, 0.006, 0.7, x, 0.006, -0.4, { receive: false });
  }

  // ---------- Pendant lamps ----------
  for (const x of [-1.28, 0, 1.28]) {
    batch.addCylinder('lamp-cord', darkMat, 0.012, 0.012, 0.62, 6, x, H - 0.31, -1.45);
    // open cone shade
    const shadeGeo = new THREE.CylinderGeometry(0.075, 0.27, 0.26, 20, 1, true);
    batch.addGeo('lamp-shade', shadeMat, shadeGeo, x, 2.7, -1.45, {});
    batch.addGeo(
      'lamp-bulb',
      warmEmissiveMat,
      new THREE.SphereGeometry(0.055, 12, 8),
      x,
      2.62,
      -1.45,
      { receive: false },
    );
  }

  // ---------- Sorting table ----------
  const tableCx = TABLE.centerX;
  const tableCz = TABLE.centerZ;
  const topY = TABLE.topY;
  // top slab and rubber work surface
  batch.addBox('table-top', worktopMat, TABLE.width, 0.09, TABLE.depth, tableCx, topY - 0.055, tableCz, {
    uv: [4, 1.2],
    cast: true,
  });
  batch.addBox('table-rubber', rubberMat, TABLE.width - 0.16, 0.012, TABLE.depth - 0.12, tableCx, topY - 0.006, tableCz, {
    uv: [6.5, 2.0],
    cast: false,
  });
  // legs and frame
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      batch.addBox('table-leg', trimMat, 0.085, 0.85, 0.085, tableCx + sx * 2.24, 0.425, tableCz + sz * 0.62, { cast: true });
    }
  }
  batch.addBox('table-apron', trimMat, 4.56, 0.14, 0.06, tableCx, 0.8, tableCz + 0.68, { cast: true });
  batch.addBox('table-shelf', darkMetalMat, 4.4, 0.045, 1.12, tableCx, 0.28, tableCz, { uv: [4, 1], cast: true });
  batch.addBox('table-brace', trimMat, 4.3, 0.06, 0.05, tableCx, 0.77, tableCz - 0.68);
  // lower shelf stored crates
  batch.addBox('table-crate', cardboardDarkMat, 0.62, 0.3, 0.46, -1.55, 0.455, -1.72, { ry: 0.08, uv: [1, 1], cast: true });
  batch.addBox('table-crate2', oliveMat, 0.52, 0.24, 0.4, 1.4, 0.42, -1.62, { ry: -0.06, cast: true });
  batch.addBox('table-crate3', cardboardMat, 0.4, 0.22, 0.36, 0.42, 0.41, -1.68, { ry: 0.18, cast: true });

  // Staging mat (left) and inspection mat (right)
  const matY = topY + 0.004;
  batch.addBox('pad-staging', greenMetalMat, 0.72, 0.008, 1.18, -1.89, matY, -1.65, { receive: true });
  batch.addBox('pad-inspect', panelMat, 0.72, 0.008, 1.18, 1.89, matY, -1.65, { receive: true });
  const addPadTrim = (x: number, colorKey: 'teal' | 'violet') => {
    const mat = colorKey === 'teal' ? glowTealMat : glowVioletMat;
    batch.addBox('pad-trim', mat, 0.72, 0.003, 0.018, x, matY + 0.006, -2.235, { receive: false });
    batch.addBox('pad-trim', mat, 0.72, 0.003, 0.018, x, matY + 0.006, -1.065, { receive: false });
    batch.addBox('pad-trim', mat, 0.018, 0.003, 1.18, x - 0.35, matY + 0.006, -1.65, { receive: false });
    batch.addBox('pad-trim', mat, 0.018, 0.003, 1.18, x + 0.35, matY + 0.006, -1.65, { receive: false });
  };
  addPadTrim(-1.89, 'teal');
  addPadTrim(1.89, 'violet');
  // Spot pips on mats (6 each)
  for (const s of STAGING_SPOTS) {
    const pipMat = glowTealMat;
    batch.addBox('pad-pip', pipMat, 0.06, 0.002, 0.012, s.x - 0.195, matY + 0.006, s.z - 0.07, { receive: false });
    batch.addBox('pad-pip', pipMat, 0.06, 0.002, 0.012, s.x + 0.195, matY + 0.006, s.z - 0.07, { receive: false });
  }
  for (const s of STAGING_SPOTS) {
    const x = -s.x;
    batch.addBox('pad-pip', glowVioletMat, 0.06, 0.002, 0.012, x - 0.195, matY + 0.006, s.z - 0.07, { receive: false });
    batch.addBox('pad-pip', glowVioletMat, 0.06, 0.002, 0.012, x + 0.195, matY + 0.006, s.z - 0.07, { receive: false });
  }

  // ---------- Tray slots ----------
  const trayCanvases: HTMLCanvasElement[] = [];
  const trayCtxs: CanvasRenderingContext2D[] = [];
  const trayTextures: THREE.CanvasTexture[] = [];
  const trayCanvasCache: string[] = [];
  for (const layout of SLOT_LAYOUT) {
    const meta = CURRENCY_META[layout.currency];
    const accentMat =
      layout.currency === 'USD' ? glowGreenMat : layout.currency === 'EUR' ? glowBlueMat : glowRedMat;
    const tx = layout.x;
    const tz = layout.z;
    const baseY = topY + 0.011;
    batch.addBox('tray-base', panelMat, 0.5, 0.022, 0.3, tx, baseY, tz, { cast: false });
    // raised rim strips
    batch.addBox('tray-rim', darkMetalMat, 0.5, 0.038, 0.018, tx, baseY + 0.02, tz - 0.141, {});
    batch.addBox('tray-rim', darkMetalMat, 0.5, 0.024, 0.018, tx, baseY + 0.013, tz + 0.141, {});
    batch.addBox('tray-rim', darkMetalMat, 0.018, 0.038, 0.3, tx - 0.241, baseY + 0.02, tz, {});
    batch.addBox('tray-rim', darkMetalMat, 0.018, 0.038, 0.3, tx + 0.241, baseY + 0.02, tz, {});
    // accent light along front lip
    batch.addBox('tray-accent', accentMat, 0.44, 0.01, 0.012, tx, baseY + 0.026, tz + 0.15, { receive: false });
    // inner felt pad
    batch.addBox('tray-felt', feltMat, 0.455, 0.004, 0.255, tx, baseY + 0.014, tz, { receive: true });
    void meta;
    // dynamic LCD label
    const canvas = makeCanvas(320, 110);
    const ctx = canvas.getContext('2d')!;
    const texture = canvasTexture(canvas, { srgb: true, anisotropy: aniso, mipmaps: true });
    const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
    disposableTextures.push(texture);
    disposableMaterials.push(material);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.103), material);
    plane.position.set(tx, topY + 0.05, tz + 0.19);
    plane.rotation.x = -0.6;
    scene.add(plane);
    trayCanvases.push(canvas);
    trayCtxs.push(ctx);
    trayTextures.push(texture);
    trayCanvasCache.push('');
  }

  // Standing mini signs on the table
  const intakeSign = makePlaneSign(makeStationSign({ title: 'INTAKE', subtitle: 'OPEN BAGS · STAGE HERE', accent: '#57d6a0', width: 384, height: 110 }), 0.62, 0.178, { emissive: 0.35, aniso });
  intakeSign.mesh.position.set(-1.89, topY + 0.085, -0.995);
  intakeSign.mesh.rotation.x = -0.85;
  scene.add(intakeSign.mesh);
  disposableTextures.push(intakeSign.texture);
  const inspectSign = makePlaneSign(makeStationSign({ title: 'INSPECT PAD', subtitle: 'SPLITS & UV CHECKS', accent: '#a47bff', width: 384, height: 110 }), 0.62, 0.178, { emissive: 0.35, aniso });
  inspectSign.mesh.position.set(1.89, topY + 0.085, -0.995);
  inspectSign.mesh.rotation.x = -0.85;
  scene.add(inspectSign.mesh);
  disposableTextures.push(inspectSign.texture);

  // Decorative items in the gaps between trays and mats
  // label roll + pen cup next to inspection pad
  batch.addCylinder('pen-cup', darkMat, 0.045, 0.04, 0.1, 12, 1.16, topY + 0.05, -2.18, { cast: true });
  batch.addCylinder('pen', brassMat, 0.006, 0.006, 0.15, 6, 1.16, topY + 0.11, -2.18, { rz: 0.15 });
  batch.addCylinder('label-roll', cardboardDarkMat, 0.055, 0.055, 0.045, 14, -1.18, topY + 0.023, -2.2, {});
  batch.addCylinder('label-roll-inner', darkMat, 0.02, 0.02, 0.047, 10, -1.18, topY + 0.023, -2.2, {});
  // small UV controller box
  batch.addBox('uv-ctrl', panelMat, 0.2, 0.07, 0.14, 1.17, topY + 0.035, -1.2, { ry: -0.2, cast: true });
  batch.addBox('uv-ctrl-btn', glowVioletMat, 0.06, 0.014, 0.06, 1.17, topY + 0.077, -1.2, { ry: -0.2, receive: false });

  // ---------- UV inspection lamp (above table) ----------
  const uvLampY = 2.34;
  const uvLampZ = -1.67;
  for (const x of [-0.56, 0.56]) {
    batch.addCylinder('uv-rod', darkMat, 0.012, 0.012, H - uvLampY, 6, x, uvLampY + (H - uvLampY) / 2, uvLampZ);
  }
  batch.addBox('uv-housing', darkMat, 1.32, 0.075, 0.2, 0, uvLampY + 0.045, uvLampZ, { cast: true });
  const uvTubeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2a2e3a,
      emissive: 0x7a4dff,
      emissiveIntensity: 0.05,
      roughness: 0.3,
      metalness: 0.2,
    }),
  );
  const uvTubeGeo = new THREE.CylinderGeometry(0.028, 0.028, 1.16, 12);
  const uvTube = new THREE.Mesh(uvTubeGeo, uvTubeMat);
  uvTube.rotation.z = Math.PI / 2;
  uvTube.position.set(0, uvLampY - 0.005, uvLampZ);
  scene.add(uvTube);
  disposableGeometries.push(uvTubeGeo);
  const uvGlowMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x0e1018, toneMapped: false }));
  const uvEndGeo = new THREE.BoxGeometry(0.04, 0.05, 0.16);
  for (const x of [-0.61, 0.61]) {
    const cap = new THREE.Mesh(uvEndGeo, uvGlowMat);
    cap.position.set(x, uvLampY + 0.003, uvLampZ);
    scene.add(cap);
  }
  disposableGeometries.push(uvEndGeo);

  const uvConeMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x7c4dff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    }),
  );
  const uvConeGeo = new THREE.ConeGeometry(1.42, 1.34, 40, 1, true);
  const uvCone = new THREE.Mesh(uvConeGeo, uvConeMat);
  uvCone.position.set(0, uvLampY - 0.012 - 0.67, uvLampZ);
  uvCone.visible = false;
  uvCone.renderOrder = 5;
  scene.add(uvCone);
  disposableGeometries.push(uvConeGeo);
  // UV lamp wall-style mini sign on the back wall strip?  Small label under lamp housing.
  const uvMiniTex = canvasTexture(
    makeStationSign({ title: 'UV-A', subtitle: 'BLACKLIGHT', accent: '#a47bff', width: 256, height: 80 }),
    { srgb: true, anisotropy: 2 },
  );
  const uvMiniMat = new THREE.MeshBasicMaterial({ map: uvMiniTex, toneMapped: false });
  const uvMini = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.106), uvMiniMat);
  uvMini.position.set(0, uvLampY + 0.05, uvLampZ + 0.105);
  scene.add(uvMini);
  disposableTextures.push(uvMiniTex);
  disposableMaterials.push(uvMiniMat);

  // ---------- Supply cart (left) ----------
  const cartX = ANCHORS.supplyCart.x;
  const cartZ = ANCHORS.supplyCart.z;
  batch.addBox('cart-top', worktopMat, 0.82, 0.05, 0.68, cartX, 0.78, cartZ, { uv: [1, 1], cast: true });
  batch.addBox('cart-shelf', darkMetalMat, 0.74, 0.035, 0.6, cartX, 0.34, cartZ, { uv: [1, 1], cast: true });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      batch.addBox('cart-leg', trimMat, 0.045, 0.72, 0.045, cartX + sx * 0.36, 0.41, cartZ + sz * 0.29, { cast: true });
      batch.addCylinder('cart-wheel', darkMat, 0.065, 0.065, 0.045, 12, cartX + sx * 0.36, 0.065, cartZ + sz * 0.29, {
        rz: Math.PI / 2,
      });
    }
  }
  batch.addBox('cart-rail', trimMat, 0.84, 0.04, 0.04, cartX, 0.95, cartZ - 0.33);
  batch.addBox('cart-rail', trimMat, 0.04, 0.04, 0.66, cartX - 0.4, 0.95, cartZ);
  batch.addBox('cart-rail', trimMat, 0.04, 0.04, 0.66, cartX + 0.4, 0.95, cartZ);
  for (const sx of [-1, 1]) {
    batch.addBox('cart-rail-post', trimMat, 0.04, 0.18, 0.04, cartX + sx * 0.4, 0.86, cartZ - 0.31);
    batch.addBox('cart-rail-post', trimMat, 0.04, 0.18, 0.04, cartX + sx * 0.4, 0.86, cartZ + 0.31);
  }
  // supply sign mounted on rear rail
  const supplySign = makePlaneSign(
    makeStationSign({ title: 'SUPPLY CART', subtitle: 'OPEN BAGS · RESUPPLY WHEN EMPTY', accent: '#ffb454', width: 512, height: 128 }),
    0.78,
    0.195,
    { emissive: 0.35, aniso },
  );
  supplySign.mesh.position.set(cartX, 1.06, cartZ - 0.345);
  supplySign.mesh.rotation.x = -0.12;
  scene.add(supplySign.mesh);
  disposableTextures.push(supplySign.texture);
  // stacked spare bags / box on lower shelf
  batch.addBox('cart-spare', oliveMat, 0.5, 0.2, 0.4, cartX - 0.05, 0.46, cartZ, { ry: 0.1, cast: true });

  // ---------- Wash station (back-left) ----------
  const wx = ANCHORS.wash.x;
  const wz = ANCHORS.wash.z;
  batch.addBox('wash-cabinet', panelMat, 1.58, 0.84, 1.24, wx, 0.42, -3.64, { cast: true });
  batch.addBox('wash-door', darkMat, 1.44, 0.66, 0.03, wx, 0.42, -3.01, {});
  batch.addBox('wash-handle', steelMat, 0.28, 0.025, 0.035, wx, 0.6, -2.99, {});
  batch.addBox('wash-top', worktopMat, 1.72, 0.06, 1.3, wx, 0.89, -3.62, { uv: [2, 1.3], cast: true });
  batch.addBox('wash-backsplash', tileMat, 1.72, 0.62, 0.055, wx, 1.24, -4.27, { uv: [2.4, 0.9] });
  // basin rim
  batch.addBox('basin-rim', steelMat, 0.82, 0.05, 0.07, wx, 0.955, -3.88, {});
  batch.addBox('basin-rim', steelMat, 0.82, 0.05, 0.07, wx, 0.955, -3.27, {});
  batch.addBox('basin-rim', steelMat, 0.07, 0.05, 0.56, wx - 0.375, 0.955, -3.575, {});
  batch.addBox('basin-rim', steelMat, 0.07, 0.05, 0.56, wx + 0.375, 0.955, -3.575, {});
  batch.addBox('basin-inner', darkMat, 0.69, 0.025, 0.5, wx, 0.92, -3.575, {});
  const washWaterMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1a7188,
      roughness: 0.08,
      metalness: 0.35,
      emissive: 0x0d4454,
      emissiveIntensity: 0.7,
      transparent: true,
      opacity: 0.9,
    }),
  );
  const washWater = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.5), washWaterMat);
  washWater.rotation.x = -Math.PI / 2;
  washWater.position.set(wx, 0.945, -3.575);
  scene.add(washWater);
  disposableGeometries.push(washWater.geometry);
  // faucet
  batch.addCylinder('faucet', steelMat, 0.04, 0.045, 0.5, 14, wx, 1.19, -4.04, {});
  batch.addCylinder('faucet', steelMat, 0.035, 0.035, 0.36, 12, wx, 1.44, -3.87, { rx: Math.PI / 2 });
  batch.addCylinder('faucet', steelMat, 0.035, 0.028, 0.14, 12, wx, 1.37, -3.69, {});
  batch.addCylinder('faucet-knob', brassMat, 0.055, 0.055, 0.035, 12, wx + 0.18, 1.0, -4.04, {});
  batch.addBox('faucet-lever', brassMat, 0.16, 0.025, 0.03, wx + 0.24, 1.03, -4.04, { rz: 0.25 });
  // soap bottles + towel stack
  batch.addCylinder('soap', glowTealMat, 0.045, 0.05, 0.18, 12, wx - 0.66, 1.01, -3.24, {});
  batch.addBox('soap-pump', steelMat, 0.03, 0.07, 0.09, wx - 0.66, 1.125, -3.24, {});
  batch.addCylinder('soap2', glowVioletMat, 0.04, 0.045, 0.15, 12, wx - 0.54, 0.995, -3.2, {});
  batch.addBox('towel', cardboardMat, 0.32, 0.045, 0.24, wx + 0.65, 0.975, -3.22, { ry: 0.12 });
  batch.addBox('towel2', cardboardMat, 0.3, 0.04, 0.22, wx + 0.65, 1.018, -3.22, { ry: -0.05 });
  // LED bar on backsplash
  const washLedMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x1c5c68, toneMapped: false }));
  batch.addBox('wash-led', washLedMat, 1.1, 0.03, 0.02, wx, 1.4, -4.235, { receive: false });

  // faucet stream (dynamic)
  const faucetStreamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xc9f6ff,
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  const faucetStream = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.022, 0.41, 8, 1, true), faucetStreamMat);
  faucetStream.position.set(wx, 1.165, -3.69);
  faucetStream.visible = false;
  scene.add(faucetStream);
  disposableGeometries.push(faucetStream.geometry);

  // ---------- Counter & Strapper (back-right) ----------
  const sx = ANCHORS.strapper.x;
  batch.addBox('strap-body', panelMat, 1.46, 1.1, 0.94, sx, 0.55, -3.74, { cast: true });
  batch.addBox('strap-base', darkMat, 1.56, 0.08, 1.02, sx, 0.04, -3.74, {});
  batch.addBox('strap-hood', darkMetalMat, 1.38, 0.62, 0.42, sx, 1.58, -3.98, { uv: [1.6, 1], cast: true });
  batch.addBox('strap-hood-top', darkMat, 1.44, 0.05, 0.5, sx, 1.91, -3.96, {});
  // front fascia bezel around display
  batch.addBox('strap-bezel', trimMat, 1.14, 0.52, 0.05, sx, 1.6, -3.745, { rx: -0.1 });
  // side vents
  for (let i = 0; i < 5; i += 1) {
    batch.addBox('strap-vent', darkMat, 0.025, 0.035, 0.42, sx - 0.74, 0.48 + i * 0.07, -3.72, {});
    batch.addBox('strap-vent', darkMat, 0.025, 0.035, 0.42, sx + 0.74, 0.48 + i * 0.07, -3.72, {});
  }
  // feed slot and output cradle
  batch.addBox('strap-slot', darkMat, 0.48, 0.14, 0.08, sx - 0.36, 1.02, -3.255, {});
  batch.addBox('strap-slot-lip', steelMat, 0.56, 0.02, 0.12, sx - 0.36, 0.94, -3.22, {});
  batch.addBox('strap-output', darkMetalMat, 0.56, 0.035, 0.36, sx + 0.38, 0.94, -3.14, { uv: [1, 1] });
  batch.addBox('strap-output-lip', steelMat, 0.56, 0.06, 0.025, sx + 0.38, 0.97, -2.955, {});
  batch.addBox('strap-output-lip2', steelMat, 0.025, 0.06, 0.36, sx + 0.11, 0.97, -3.14, {});
  batch.addBox('strap-output-lip3', steelMat, 0.025, 0.06, 0.36, sx + 0.65, 0.97, -3.14, {});
  // lower panel + warning strip
  batch.addBox('strap-panel', darkMat, 1.2, 0.42, 0.03, sx, 0.52, -3.255, {});
  batch.addBox('strap-warning', yellowLineMat, 0.75, 0.025, 0.01, sx, 0.72, -3.235, { receive: false });
  // control buttons and indicator lamps
  const strapperLedMats: Record<'green' | 'amber' | 'red', THREE.MeshBasicMaterial> = {
    green: trackMat(new THREE.MeshBasicMaterial({ color: 0x173a29, toneMapped: false })),
    amber: trackMat(new THREE.MeshBasicMaterial({ color: 0x4a3616, toneMapped: false })),
    red: trackMat(new THREE.MeshBasicMaterial({ color: 0x451a1d, toneMapped: false })),
  };
  batch.addCylinder('strap-led-base', steelMat, 0.055, 0.055, 0.035, 16, sx + 0.34, 1.07, -3.255, { rx: Math.PI / 2 });
  batch.addCylinder('strap-led-base', steelMat, 0.055, 0.055, 0.035, 16, sx + 0.5, 1.07, -3.255, { rx: Math.PI / 2 });
  batch.addCylinder('strap-led-base', steelMat, 0.055, 0.055, 0.035, 16, sx + 0.66, 1.07, -3.255, { rx: Math.PI / 2 });
  const ledGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.02, 16);
  for (const [i, mat] of [strapperLedMats.green, strapperLedMats.amber, strapperLedMats.red].entries()) {
    const led = new THREE.Mesh(ledGeo, mat);
    led.rotation.x = Math.PI / 2;
    led.position.set(sx + 0.34 + i * 0.16, 1.07, -3.228);
    scene.add(led);
  }
  disposableGeometries.push(ledGeo);
  // little physical push buttons
  for (let i = 0; i < 4; i += 1) {
    batch.addCylinder('strap-btn', trimMat, 0.03, 0.03, 0.025, 12, sx + 0.36 + i * 0.09, 0.9, -3.26, { rx: Math.PI / 2 });
  }
  // display canvas
  const strapperCanvas = makeCanvas(640, 240);
  const strapperCtx = strapperCanvas.getContext('2d')!;
  const strapperTexture = canvasTexture(strapperCanvas, { srgb: true, anisotropy: aniso, mipmaps: false });
  const strapperMat = new THREE.MeshBasicMaterial({ map: strapperTexture, toneMapped: false });
  disposableTextures.push(strapperTexture);
  disposableMaterials.push(strapperMat);
  const strapperPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.02, 0.3825), strapperMat);
  strapperPlane.position.set(sx, 1.6, -3.708);
  strapperPlane.rotation.x = -0.1;
  scene.add(strapperPlane);

  // spinning rollers inside the feed slot
  const strapperRollers: THREE.Mesh[] = [];
  const rollerGeo = new THREE.CylinderGeometry(0.038, 0.038, 0.38, 12);
  disposableGeometries.push(rollerGeo);
  for (let i = 0; i < 2; i += 1) {
    const roller = new THREE.Mesh(rollerGeo, steelMat);
    roller.rotation.z = Math.PI / 2;
    roller.position.set(sx - 0.36, 1.0 + i * 0.065, -3.2);
    scene.add(roller);
    strapperRollers.push(roller);
  }

  // ---------- Shredder (right of table) ----------
  const shx = ANCHORS.shredder.x;
  const shz = ANCHORS.shredder.z;
  batch.addBox('shred-body', panelMat, 0.6, 0.98, 0.56, shx, 0.5, shz, { cast: true });
  batch.addBox('shred-head', darkMetalMat, 0.66, 0.16, 0.6, shx, 1.06, shz, { uv: [1, 1], cast: true });
  batch.addBox('shred-hopper', darkMat, 0.42, 0.035, 0.3, shx, 1.16, shz + 0.02, { rx: -0.16 });
  batch.addBox('shred-slot', darkMat, 0.36, 0.05, 0.1, shx, 1.15, shz - 0.14, {});
  batch.addBox('shred-stripe', strapperLedMats.red, 0.5, 0.035, 0.02, shx, 0.36, shz + 0.285, { receive: false });
  batch.addBox('shred-window', glassMat, 0.34, 0.26, 0.02, shx, 0.62, shz + 0.285, {});
  batch.addBox('shred-label-base', darkMat, 0.5, 0.18, 0.025, shx, 0.9, shz + 0.288, {});
  const shredLedMat = strapperLedMats.red;
  const shredRollers: THREE.Mesh[] = [];
  const shredRollerGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.32, 10);
  disposableGeometries.push(shredRollerGeo);
  for (let i = 0; i < 2; i += 1) {
    const r = new THREE.Mesh(shredRollerGeo, steelMat);
    r.rotation.z = Math.PI / 2;
    r.position.set(shx, 1.175, shz - 0.12 + i * 0.07);
    scene.add(r);
    shredRollers.push(r);
  }
  // shred sign on front
  const shredSign = makePlaneSign(
    makeStationSign({ title: 'SHRED', subtitle: 'FAKES · DYE · REJECTS', accent: '#ff6b6b', width: 384, height: 120 }),
    0.46,
    0.144,
    { basic: true, aniso },
  );
  shredSign.mesh.position.set(shx, 0.9, shz + 0.303);
  scene.add(shredSign.mesh);
  disposableTextures.push(shredSign.texture);
  disposableMaterials.push(shredSign.material);

  // ---------- Delivery chute (right wall) ----------
  const chX = W - 0.025;
  const chY = 1.28;
  const chZ = -1.5;
  batch.addBox('chute-plate', darkMetalMat, 0.08, 1.78, 1.24, chX, 1.3, chZ, { uv: [1.4, 2], cast: false });
  batch.addBox('chute-frame-l', brassMat, 0.1, 1.86, 0.09, chX - 0.03, 1.3, chZ - 0.6, {});
  batch.addBox('chute-frame-r', brassMat, 0.1, 1.86, 0.09, chX - 0.03, 1.3, chZ + 0.6, {});
  batch.addBox('chute-frame-t', brassMat, 0.1, 0.09, 1.24, chX - 0.03, 2.18, chZ, {});
  batch.addBox('chute-frame-b', brassMat, 0.1, 0.09, 1.24, chX - 0.03, 0.42, chZ, {});
  // dark opening + brass ring
  batch.addCylinder('chute-hole', darkMat, 0.33, 0.33, 0.14, 28, chX - 0.09, chY, chZ, { rz: Math.PI / 2 });
  batch.addTorus('chute-ring', brassMat, 0.35, 0.07, 14, 32, Math.PI * 2, chX - 0.17, chY, chZ, { ry: Math.PI / 2 });
  // inner glow ring (separate emissive)
  const chuteGlowMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x1d7a73, toneMapped: false }));
  const chuteGlow = new THREE.Mesh(new THREE.TorusGeometry(0.275, 0.018, 8, 30), chuteGlowMat);
  chuteGlow.rotation.y = Math.PI / 2;
  chuteGlow.position.set(chX - 0.165, chY, chZ);
  scene.add(chuteGlow);
  disposableGeometries.push(chuteGlow.geometry);
  // loading shelf under opening
  batch.addBox('chute-shelf', steelMat, 0.52, 0.055, 0.78, chX - 0.35, 0.78, chZ, { uv: [1, 1], cast: true });
  batch.addBox('chute-shelf-lip', darkMetalMat, 0.04, 0.09, 0.78, chX - 0.6, 0.82, chZ, {});
  batch.addBox('chute-shelf-brace', trimMat, 0.36, 0.04, 0.06, chX - 0.24, 0.68, chZ - 0.28, { rz: -0.6 });
  batch.addBox('chute-shelf-brace', trimMat, 0.36, 0.04, 0.06, chX - 0.24, 0.68, chZ + 0.28, { rz: -0.6 });
  // pneumatic tube up to ceiling
  const tubeMat = glassMat;
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 1.18, 18, 1, true), tubeMat);
  tube.position.set(chX - 0.22, 2.8, chZ);
  scene.add(tube);
  disposableGeometries.push(tube.geometry);
  batch.addCylinder('chute-pipe-inner', brassMat, 0.07, 0.07, 1.24, 14, chX - 0.22, 2.8, chZ, {});
  batch.addCylinder('chute-collar', brassMat, 0.19, 0.19, 0.08, 20, chX - 0.22, 2.19, chZ, {});
  batch.addCylinder('chute-collar', brassMat, 0.19, 0.19, 0.08, 20, chX - 0.22, 3.35, chZ, {});
  batch.addBox('chute-clamp', trimMat, 0.34, 0.05, 0.12, chX - 0.1, 2.86, chZ, {});
  // decorative side pipe
  batch.addCylinder('side-pipe', darkMetalMat, 0.055, 0.055, 2.9, 10, chX - 0.03, 1.6, chZ + 0.78, { uv: [1, 6] });
  // sign above chute, facing into room (-X)
  const chuteSign = makePlaneSign(
    makeStationSign({ title: 'DELIVERY', subtitle: 'DROPPED BUNDLES · EXACT MIX', accent: '#69f0b0', width: 512, height: 150, align: 'center' }),
    1.25,
    0.366,
    { basic: true, aniso },
  );
  chuteSign.mesh.position.set(chX - 0.075, 2.38, chZ);
  chuteSign.mesh.rotation.y = -Math.PI / 2;
  scene.add(chuteSign.mesh);
  disposableTextures.push(chuteSign.texture);
  disposableMaterials.push(chuteSign.material);

  // ---------- Contract board (back wall) ----------
  batch.addBox('board-frame', darkMetalMat, 2.86, 1.24, 0.09, 0, 2.48, -D + 0.055, { uv: [3, 1.4], cast: false });
  batch.addBox('board-accent', glowAmberMat, 0.045, 1.05, 0.02, -1.48, 2.48, -D + 0.105, { receive: false });
  const boardCanvas = makeCanvas(1024, 432);
  const boardCtx = boardCanvas.getContext('2d')!;
  const boardTexture = canvasTexture(boardCanvas, { srgb: true, anisotropy: aniso, mipmaps: false });
  const boardMat = new THREE.MeshBasicMaterial({ map: boardTexture, toneMapped: false });
  disposableTextures.push(boardTexture);
  disposableMaterials.push(boardMat);
  const boardPlane = new THREE.Mesh(new THREE.PlaneGeometry(2.66, 1.122), boardMat);
  boardPlane.position.set(0, 2.48, -D + 0.104);
  scene.add(boardPlane);

  // ---------- Back-wall signage & decor ----------
  const washSign = makePlaneSign(
    makeStationSign({ title: 'WASH STATION', subtitle: 'RINSE GRIME · FLAG FAKES', accent: '#5fd8ff', icon: 'wash', width: 640, height: 190 }),
    1.78,
    0.528,
    { basic: true, aniso },
  );
  washSign.mesh.position.set(-3.95, 2.7, -D + 0.1);
  scene.add(washSign.mesh);
  disposableTextures.push(washSign.texture);
  disposableMaterials.push(washSign.material);

  const strapSign = makePlaneSign(
    makeStationSign({ title: 'COUNT + STRAP', subtitle: 'VERIFY · BAND · REPEAT', accent: '#ffb454', icon: 'counter', width: 640, height: 176 }),
    1.62,
    0.445,
    { basic: true, aniso },
  );
  strapSign.mesh.position.set(3.95, 2.1, -D + 0.1);
  scene.add(strapSign.mesh);
  disposableTextures.push(strapSign.texture);
  disposableMaterials.push(strapSign.material);

  const poster = makePlaneSign(makePosterCanvas('#ffb454'), 0.86, 1.21, { emissive: 0.1, aniso });
  poster.mesh.position.set(-2.12, 2.3, -D + 0.045);
  scene.add(poster.mesh);
  disposableTextures.push(poster.texture);
  (poster.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.28;

  // Neon sign
  const neonTex = canvasTexture(makeNeonCanvas(), { srgb: true, anisotropy: aniso });
  const neonMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: neonTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  const neon = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 0.75), neonMat);
  neon.position.set(3.5, 2.78, -D + 0.09);
  scene.add(neon);
  disposableTextures.push(neonTex);

  // ---------- Front wall: staff door, boxes, caution ----------
  const doorX = 0.85;
  batch.addBox('door', greenMetalMat, 1.06, 2.12, 0.07, doorX, 1.06, D - 0.045, { cast: false });
  batch.addBox('door-frame-l', trimMat, 0.09, 2.24, 0.1, doorX - 0.575, 1.12, D - 0.06, {});
  batch.addBox('door-frame-r', trimMat, 0.09, 2.24, 0.1, doorX + 0.575, 1.12, D - 0.06, {});
  batch.addBox('door-frame-t', trimMat, 1.24, 0.09, 0.1, doorX, 2.26, D - 0.06, {});
  batch.addBox('door-panel', darkMat, 0.72, 0.72, 0.02, doorX, 1.5, D - 0.085, {});
  batch.addCylinder('door-handle', steelMat, 0.028, 0.028, 0.16, 10, doorX + 0.4, 1.05, D - 0.12, { rx: Math.PI / 2 });
  batch.addBox('door-exit', glowGreenMat, 0.42, 0.14, 0.03, doorX, 2.48, D - 0.07, { receive: false });
  const doorSign = makePlaneSign(makeDoorCanvas(), 0.72, 0.24, { emissive: 0.2, aniso });
  doorSign.mesh.position.set(doorX, 1.88, D - 0.09);
  doorSign.mesh.rotation.y = Math.PI;
  scene.add(doorSign.mesh);
  disposableTextures.push(doorSign.texture);
  const caution = makePlaneSign(makeCautionCanvas(), 1.55, 0.29, { basic: true, aniso });
  caution.mesh.position.set(-2.35, 2.42, D - 0.06);
  caution.mesh.rotation.y = Math.PI;
  scene.add(caution.mesh);
  disposableTextures.push(caution.texture);
  disposableMaterials.push(caution.material);

  // ---------- Left-wall shelving with boxes ----------
  for (const y of [0.42, 0.96, 1.5, 2.04]) {
    batch.addBox('shelf', darkMetalMat, 0.5, 0.04, 2.7, -W + 0.27, y, 1.55, { uv: [0.8, 3.2], cast: true });
  }
  for (const z of [0.22, 1.55, 2.88]) {
    for (const dx of [0.04, 0.48]) {
      batch.addBox('shelf-post', trimMat, 0.045, 2.1, 0.045, -W + 0.06 + dx, 1.05, z, {});
    }
  }
  const boxes: Array<[number, number, number, number, number, number, typeof cardboardMat, number]> = [
    [0.36, 0.3, 0.42, -W + 0.28, 0.59, 0.62, cardboardMat, 0.04],
    [0.32, 0.24, 0.36, -W + 0.27, 0.56, 1.15, cardboardDarkMat, -0.08],
    [0.38, 0.34, 0.46, -W + 0.27, 1.15, 0.58, oliveMat, 0.05],
    [0.34, 0.28, 0.4, -W + 0.27, 1.12, 2.12, cardboardMat, -0.03],
    [0.3, 0.22, 0.34, -W + 0.25, 1.63, 0.85, cardboardDarkMat, 0.1],
    [0.34, 0.26, 0.38, -W + 0.27, 1.65, 1.72, cardboardMat, -0.06],
    [0.3, 0.2, 0.42, -W + 0.27, 1.62, 2.48, oliveMat, 0.02],
    [0.34, 0.28, 0.4, -W + 0.26, 2.18, 1.42, cardboardMat, 0.08],
    [0.3, 0.2, 0.34, -W + 0.28, 2.14, 2.32, cardboardDarkMat, -0.05],
  ];
  for (const [w, h, d, x, y, z, mat, ry] of boxes) {
    batch.addBox('box', mat, w, h, d, x, y, z, { ry, cast: true });
    batch.addBox('box-tape', cardboardDarkMat, w + 0.005, 0.035, 0.07, x, y + h / 2 - 0.012, z, { ry });
  }
  // crates on the floor by the shelf
  batch.addBox('floor-crate', cardboardMat, 0.62, 0.5, 0.62, -5.0, 0.25, 3.35, { ry: 0.12, cast: true });
  batch.addBox('floor-crate2', oliveMat, 0.5, 0.36, 0.46, -4.8, 0.18, 2.72, { ry: -0.2, cast: true });

  // ---------- Right-wall lockers ----------
  for (let i = 0; i < 3; i += 1) {
    const z = 0.75 + i * 0.71;
    batch.addBox('locker', i === 1 ? greenMetalMat : panelMat, 0.44, 1.92, 0.68, W - 0.25, 0.96, z, { cast: true });
    batch.addBox('locker-door', darkMat, 0.03, 1.68, 0.58, W - 0.48, 0.98, z, {});
    for (let v = 0; v < 4; v += 1) {
      batch.addBox('locker-vent', trimMat, 0.035, 0.022, 0.32, W - 0.5, 1.62 + v * 0.055, z, {});
    }
    batch.addBox('locker-handle', steelMat, 0.04, 0.14, 0.035, W - 0.5, 1.02, z + 0.22, {});
  }
  // bench in front of lockers? small wall shelf above
  batch.addBox('locker-top', trimMat, 0.48, 0.05, 2.24, W - 0.25, 1.95, 1.46, {});
  batch.addBox('locker-radio', darkMat, 0.28, 0.2, 0.4, W - 0.28, 2.08, 1.1, { ry: 0.1, cast: true });
  batch.addBox('locker-radio-led', glowRedMat, 0.02, 0.03, 0.08, W - 0.43, 2.14, 1.04, { receive: false });

  // Clock on the left wall (simple, readable from spawn? decorative)
  const clockTex = canvasTexture(
    makeStationSign({ title: '03:17', subtitle: 'NIGHT SHIFT · NO QUESTIONS', accent: '#ffb454', width: 512, height: 140, align: 'center' }),
    { srgb: true, anisotropy: 2 },
  );
  const clockMat = new THREE.MeshBasicMaterial({ map: clockTex, toneMapped: false });
  const clock = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.3), clockMat);
  clock.position.set(-W + 0.035, 2.72, 1.55);
  clock.rotation.y = Math.PI / 2;
  scene.add(clock);
  disposableTextures.push(clockTex);
  disposableMaterials.push(clockMat);
  // Caution sign above supply cart on left wall
  const cartCaution = makePlaneSign(
    makeStationSign({ title: 'CASH INTAKE', subtitle: 'BAGS IN · BUNDLES OUT', accent: '#ffb454', icon: 'cart', width: 512, height: 150 }),
    1.28,
    0.375,
    { basic: true, aniso },
  );
  cartCaution.mesh.position.set(-W + 0.04, 2.28, -1.45);
  cartCaution.mesh.rotation.y = Math.PI / 2;
  scene.add(cartCaution.mesh);
  disposableTextures.push(cartCaution.texture);
  disposableMaterials.push(cartCaution.material);

  // Felt material is declared after reusable mats; define here to keep batch keys tidy.
  function createFeltMat(): THREE.MeshStandardMaterial {
    return trackMat(new THREE.MeshStandardMaterial({ color: 0x0e151b, roughness: 0.96, metalness: 0.0 }));
  }

  // Build all merged batches
  batch.build(scene);

  // ---------- Lights ----------
  const hemi = new THREE.HemisphereLight(0x93a4c6, 0x2a2119, 1.05);
  scene.add(hemi);

  const tableSpot = new THREE.SpotLight(0xffd3a0, 95, 10, 1.02, 0.62, 2);
  tableSpot.position.set(0, 2.58, -1.38);
  tableSpot.target.position.set(0, 0.92, -1.68);
  scene.add(tableSpot);
  scene.add(tableSpot.target);

  const tableFills: THREE.PointLight[] = [];
  for (const x of [-1.35, 1.35]) {
    const l = new THREE.PointLight(0xffc88c, 5.5, 4.2, 2);
    l.position.set(x, 2.48, -1.45);
    scene.add(l);
    tableFills.push(l);
  }
  const aisleFills: THREE.PointLight[] = [];
  const aisleA = new THREE.PointLight(0xffcb96, 20, 10, 2);
  aisleA.position.set(-2.6, 3.0, 1.9);
  scene.add(aisleA);
  const aisleB = new THREE.PointLight(0x8fbfff, 15, 10, 2);
  aisleB.position.set(3.0, 2.9, 1.9);
  scene.add(aisleB);
  aisleFills.push(aisleA, aisleB);

  // Local fills so the wash station, strapper, cart, shredder and chute stay readable in the dark room.
  const stationFills: THREE.PointLight[] = [];
  for (const [x, y, z, color, intensity, distance] of [
    [-3.45, 2.55, -2.75, 0xffd6a8, 26, 8.5], // wash corner
    [3.45, 2.55, -2.75, 0xffd0a0, 24, 8.5], // strapper corner
    [-3.3, 2.25, -0.85, 0xffcf9c, 10, 5.0], // supply cart
    [3.9, 2.35, -0.55, 0xffd2a6, 13, 5.5], // shredder + table right
    [4.75, 2.35, -1.5, 0x9fe6ff, 8, 4.2], // delivery chute
    [-4.5, 2.3, 0.8, 0xffcf9c, 8, 5.0], // left aisle wall / clock
  ] as const) {
    const l = new THREE.PointLight(color, intensity, distance, 2);
    l.position.set(x, y, z);
    scene.add(l);
    stationFills.push(l);
  }
  const neonLight = new THREE.PointLight(0xff4de0, 3.2, 5, 2);
  neonLight.position.set(3.4, 2.5, -3.7);
  scene.add(neonLight);
  const uvLight = new THREE.PointLight(0x8a5cff, 0, 6.5, 2);
  uvLight.position.set(0, 2.1, -1.67);
  scene.add(uvLight);
  const uvSpot = new THREE.SpotLight(0x9b6bff, 0, 6.5, 1.0, 0.7, 2);
  uvSpot.position.set(0, 2.3, -1.67);
  uvSpot.target.position.set(0, 0.93, -1.67);
  scene.add(uvSpot);
  scene.add(uvSpot.target);

  // ---------- Initial dynamic display draws ----------
  const initialDisplay = makeMachineDisplay({ line1: 'COUNTER / STRAPPER', line2: 'READY', accent: '#ffb454', status: 'idle' });
  strapperCtx.drawImage(initialDisplay, 0, 0);
  strapperTexture.needsUpdate = true;
  const initialBoard = makeBoardCanvas(null, 'boot', 0, 0);
  boardCtx.drawImage(initialBoard, 0, 0);
  boardTexture.needsUpdate = true;
  for (let i = 0; i < SLOT_LAYOUT.length; i += 1) {
    const l = SLOT_LAYOUT[i];
    trayCtxs[i].drawImage(makeTrayLabel(l.currency, l.denomination, 0), 0, 0);
    trayTextures[i].needsUpdate = true;
  }

  return {
    hemi,
    tableSpot,
    tableFills,
    aisleFills,
    stationFills,
    uvLight,
    uvSpot,
    uvCone,
    uvConeMat,
    uvTubeMat,
    uvGlowMat,
    neonMat,
    neonLight,
    trayCanvases,
    trayCtxs,
    trayTextures,
    trayCanvasCache,
    boardCanvas,
    boardCtx,
    boardTexture,
    strapperCanvas,
    strapperCtx,
    strapperTexture,
    washWaterMat,
    washWater,
    faucetStream,
    strapperRollers,
    strapperLedMats,
    washLedMat,
    shredLedMat,
    shredRollers,
    chuteGlowMat,
    dispose(): void {
      for (const t of disposableTextures) t.dispose();
      for (const m of disposableMaterials) m.dispose();
      for (const g of disposableGeometries) g.dispose();
    },
  };
}

// Reusable accent materials (needed before tray/pad construction). Kept module-scoped
// because they are simple unlit colors and shared by every environment instance.
const glowTealMat = new THREE.MeshBasicMaterial({ color: 0x2b7d73, toneMapped: false });
const glowVioletMat = new THREE.MeshBasicMaterial({ color: 0x6b4bc4, toneMapped: false });
const glowGreenMat = new THREE.MeshBasicMaterial({ color: 0x3a9d6c, toneMapped: false });
const glowBlueMat = new THREE.MeshBasicMaterial({ color: 0x3d7fc4, toneMapped: false });
const glowRedMat = new THREE.MeshBasicMaterial({ color: 0xc44a55, toneMapped: false });
const glowAmberMat = new THREE.MeshBasicMaterial({ color: 0xd89a42, toneMapped: false });
const feltMat = new THREE.MeshStandardMaterial({ color: 0x0e151b, roughness: 0.96, metalness: 0.0 });
