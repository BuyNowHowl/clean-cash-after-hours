import * as THREE from 'three';
import { CURRENCY_META, type Condition, type Currency, type DenomMeta } from './state';
import { hashString, mulberry32 } from './contracts';

export type Quality = 'low' | 'medium' | 'high';

export interface QualityPreset {
  id: Quality;
  label: string;
  blurb: string;
  dprCap: number;
  shadows: boolean;
  shadowMapSize: number;
  anisotropy: number;
  envSize: number;
  noteW: number;
  noteH: number;
  uvW: number;
  uvH: number;
  antialias: boolean;
}

export const QUALITY_PRESETS: Record<Quality, QualityPreset> = {
  low: {
    id: 'low',
    label: 'Low',
    blurb: 'Integrated GPUs · DPR 1 · no shadows · 512px textures',
    dprCap: 1,
    shadows: false,
    shadowMapSize: 512,
    anisotropy: 2,
    envSize: 512,
    noteW: 512,
    noteH: 256,
    uvW: 384,
    uvH: 192,
    antialias: false,
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    blurb: 'Recommended for MacBooks · DPR 1.5 · 1024 shadows · 768px textures',
    dprCap: 1.5,
    shadows: true,
    shadowMapSize: 1024,
    anisotropy: 4,
    envSize: 768,
    noteW: 768,
    noteH: 384,
    uvW: 512,
    uvH: 256,
    antialias: true,
  },
  high: {
    id: 'high',
    label: 'High',
    blurb: 'Apple Silicon / discrete GPUs · DPR 2 · 2048 shadows · 1024px textures',
    dprCap: 2,
    shadows: true,
    shadowMapSize: 2048,
    anisotropy: 8,
    envSize: 1024,
    noteW: 1024,
    noteH: 512,
    uvW: 640,
    uvH: 320,
    antialias: true,
  },
};

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export interface CanvasTextureOptions {
  srgb?: boolean;
  repeat?: boolean;
  anisotropy?: number;
  wrap?: boolean;
  mipmaps?: boolean;
}

export function canvasTexture(canvas: HTMLCanvasElement, opts: CanvasTextureOptions = {}): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  if (opts.wrap || opts.repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.anisotropy = opts.anisotropy ?? 4;
  tex.generateMipmaps = opts.mipmaps !== false;
  tex.minFilter = tex.generateMipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function denomMeta(currency: Currency, denomination: number): DenomMeta {
  const meta = CURRENCY_META[currency].denoms.find((d) => d.denomination === denomination);
  if (!meta) throw new Error(`Unknown denomination ${currency} ${denomination}`);
  return meta;
}

function addNoise(ctx: CanvasRenderingContext2D, w: number, h: number, rng: () => number, count: number, alpha: number, light = true): void {
  for (let i = 0; i < count; i += 1) {
    const x = rng() * w;
    const y = rng() * h;
    const s = 0.5 + rng() * 1.8;
    const v = light ? 255 : 0;
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha * (0.4 + rng() * 0.6)})`;
    ctx.fillRect(x, y, s, s);
  }
}

function drawGuilloche(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  color: string,
  lines: number,
  alpha: number,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(0.7, w / 1100);
  for (let l = 0; l < lines; l += 1) {
    ctx.globalAlpha = alpha * (0.45 + 0.55 * Math.abs(Math.sin(l * 1.7)));
    ctx.beginPath();
    const phase = (l / lines) * Math.PI * 2;
    const amp = h * (0.12 + 0.1 * (l % 3));
    for (let x = 0; x <= w; x += w / 64) {
      const t = (x / w) * Math.PI * 2;
      const y = h * 0.5 + Math.sin(t * 3 + phase) * amp + Math.sin(t * 7 + phase * 0.6) * amp * 0.35;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawEmblem(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, meta: DenomMeta, currency: Currency): void {
  ctx.save();
  // ornamental rosette behind the emblem
  ctx.strokeStyle = 'rgba(255,255,255,0.32)';
  ctx.lineWidth = Math.max(1, r * 0.035);
  for (let ring = 0; ring < 4; ring += 1) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * (1.15 + ring * 0.16), r * (0.92 + ring * 0.12), 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let i = 0; i < 24; i += 1) {
    const a = (i / 24) * Math.PI * 2;
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(a) * r * 1.38, cy + Math.sin(a) * r * 1.05, r * 0.17, r * 0.09, a, 0, Math.PI * 2);
    ctx.stroke();
  }
  // medallion disc
  const grad = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
  grad.addColorStop(0, 'rgba(255,255,255,0.38)');
  grad.addColorStop(0.65, 'rgba(255,255,255,0.14)');
  grad.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(cx, cy, r * 1.02, r * 0.86, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = Math.max(1.5, r * 0.04);
  ctx.stroke();

  // stylized bust / landmark silhouette
  ctx.fillStyle = 'rgba(8,14,20,0.62)';
  if (currency === 'EUR') {
    // colonnade / bank facade
    const baseY = cy + r * 0.44;
    ctx.fillRect(cx - r * 0.56, baseY, r * 1.12, r * 0.12);
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.64, baseY);
    ctx.lineTo(cx, cy - r * 0.5);
    ctx.lineTo(cx + r * 0.64, baseY);
    ctx.closePath();
    ctx.fill();
    for (let i = -2; i <= 2; i += 1) {
      ctx.fillRect(cx + i * r * 0.2 - r * 0.045, baseY - r * 0.02, r * 0.09, r * 0.44);
    }
  } else if (currency === 'PLN') {
    // skyline / towers
    const baseY = cy + r * 0.48;
    ctx.fillRect(cx - r * 0.58, baseY - r * 0.36, r * 0.25, r * 0.36);
    ctx.fillRect(cx - r * 0.24, baseY - r * 0.62, r * 0.22, r * 0.62);
    ctx.fillRect(cx + r * 0.04, baseY - r * 0.45, r * 0.2, r * 0.45);
    ctx.beginPath();
    ctx.moveTo(cx + r * 0.3, baseY);
    ctx.lineTo(cx + r * 0.44, baseY - r * 0.8);
    ctx.lineTo(cx + r * 0.58, baseY);
    ctx.closePath();
    ctx.fill();
  } else {
    // portrait bust
    ctx.beginPath();
    ctx.ellipse(cx, cy - r * 0.22, r * 0.25, r * 0.31, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.55, cy + r * 0.52);
    ctx.quadraticCurveTo(cx - r * 0.5, cy + r * 0.1, cx - r * 0.2, cy + r * 0.06);
    ctx.lineTo(cx + r * 0.2, cy + r * 0.06);
    ctx.quadraticCurveTo(cx + r * 0.5, cy + r * 0.1, cx + r * 0.55, cy + r * 0.52);
    ctx.closePath();
    ctx.fill();
  }
  // embossed highlight
  ctx.strokeStyle = 'rgba(255,255,255,0.34)';
  ctx.lineWidth = Math.max(1, r * 0.025);
  ctx.stroke();
  ctx.restore();
}

function drawNoteCanvas(currency: Currency, denomination: number, w: number, h: number): HTMLCanvasElement {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d')!;
  const cm = CURRENCY_META[currency];
  const dm = denomMeta(currency, denomination);
  const rng = mulberry32(hashString(`note:${currency}:${denomination}`));
  const r = h / 2; // base unit

  // base gradient
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, dm.primary);
  bg.addColorStop(0.38, dm.secondary);
  bg.addColorStop(0.62, dm.primary);
  bg.addColorStop(1, '#17232c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // large guilloche field bands
  ctx.save();
  const bandGrad = ctx.createLinearGradient(0, 0, w, 0);
  bandGrad.addColorStop(0, 'rgba(255,255,255,0.08)');
  bandGrad.addColorStop(0.5, 'rgba(255,255,255,0.2)');
  bandGrad.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = bandGrad;
  ctx.beginPath();
  ctx.moveTo(w * 0.5, 0);
  ctx.quadraticCurveTo(w * 0.62, h * 0.5, w * 0.5, h);
  ctx.lineTo(w * 0.94, h);
  ctx.quadraticCurveTo(w * 0.82, h * 0.5, w * 0.94, 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  drawGuilloche(ctx, w, h, dm.ink, 18, 0.2);
  ctx.save();
  ctx.globalAlpha = 0.35;
  ctx.translate(w * 0.25, h * 0.5);
  ctx.rotate(Math.PI / 2);
  drawGuilloche(ctx, w * 0.8, h * 0.7, dm.ink, 8, 0.25);
  ctx.restore();

  // outer border ornaments
  ctx.strokeStyle = dm.ink;
  ctx.lineWidth = Math.max(3, w * 0.007);
  ctx.strokeRect(w * 0.022, h * 0.045, w * 0.956, h * 0.91);
  ctx.strokeStyle = 'rgba(5,15,20,0.65)';
  ctx.lineWidth = Math.max(1.5, w * 0.003);
  ctx.strokeRect(w * 0.036, h * 0.074, w * 0.928, h * 0.852);
  ctx.setLineDash([w * 0.012, w * 0.008]);
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.strokeRect(w * 0.052, h * 0.108, w * 0.896, h * 0.784);
  ctx.setLineDash([]);

  // central lighter medallion backdrop
  const cx = w * 0.46;
  const cy = h * 0.51;
  const cxGrad = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 1.7);
  cxGrad.addColorStop(0, 'rgba(255,255,255,0.26)');
  cxGrad.addColorStop(0.6, 'rgba(255,255,255,0.11)');
  cxGrad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = cxGrad;
  ctx.beginPath();
  ctx.ellipse(cx, cy, w * 0.34, h * 0.43, 0, 0, Math.PI * 2);
  ctx.fill();

  drawEmblem(ctx, cx - r * 1.32, cy, r * 0.48, dm, currency);

  // big denomination numeral and currency mark
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(6,16,22,0.36)';
  ctx.font = `900 ${Math.round(r * 0.92)}px Georgia, "Times New Roman", serif`;
  ctx.fillText(String(denomination), cx + r * 0.32, cy + r * 0.08);
  ctx.fillStyle = dm.ink;
  ctx.fillText(String(denomination), cx + r * 0.3, cy + r * 0.04);
  ctx.font = `700 ${Math.round(r * 0.35)}px Georgia, "Times New Roman", serif`;
  ctx.fillStyle = dm.ink;
  ctx.fillText(cm.symbol, cx + r * 0.34, cy - r * 0.54);
  ctx.font = `700 ${Math.round(r * 0.135)}px "Helvetica Neue", Arial, sans-serif`;
  ctx.fillText(`${cm.code} · ${cm.name.toUpperCase()}`, cx + r * 0.36, cy + r * 0.54);

  // corner numerals
  const cornerSize = Math.round(r * 0.44);
  const drawCorner = (x: number, y: number, align: CanvasTextAlign) => {
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${cornerSize}px Georgia, "Times New Roman", serif`;
    ctx.fillStyle = 'rgba(5,14,20,0.4)';
    ctx.fillText(String(denomination), x + r * 0.035, y + r * 0.04);
    ctx.fillStyle = dm.ink;
    ctx.fillText(String(denomination), x, y);
    ctx.font = `700 ${Math.round(r * 0.15)}px "Helvetica Neue", Arial, sans-serif`;
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
  };
  drawCorner(w * 0.075, h * 0.275, 'left');
  drawCorner(w * 0.925, h * 0.275, 'right');
  drawCorner(w * 0.075, h * 0.74, 'left');
  drawCorner(w * 0.925, h * 0.74, 'right');
  ctx.font = `700 ${Math.round(r * 0.16)}px "Helvetica Neue", Arial, sans-serif`;
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.textAlign = 'left';
  ctx.fillText(cm.symbol, w * 0.075, h * 0.42);
  ctx.fillText(cm.symbol, w * 0.075, h * 0.885);
  ctx.textAlign = 'right';
  ctx.fillText(cm.symbol, w * 0.925, h * 0.42);

  // header strip
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(4,12,18,0.55)';
  roundRectPath(ctx, w * 0.29, h * 0.058, w * 0.42, h * 0.078, h * 0.02);
  ctx.fill();
  ctx.fillStyle = dm.ink;
  ctx.font = `700 ${Math.round(r * 0.145)}px "Helvetica Neue", Arial, sans-serif`;
  ctx.fillText('CLEAN CASH NOTE  ·  AFTER HOURS', w * 0.5, h * 0.102);

  // watermark ring
  ctx.save();
  ctx.globalAlpha = 0.26;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(2, w * 0.006);
  ctx.beginPath();
  ctx.arc(w * 0.79, h * 0.55, r * 0.52, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(w * 0.79, h * 0.55, r * 0.42, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = `900 ${Math.round(r * 0.42)}px Georgia, serif`;
  ctx.fillText(String(denomination), w * 0.79, h * 0.57);
  ctx.restore();

  // metallic security thread
  const threadX = w * 0.655;
  const threadGrad = ctx.createLinearGradient(threadX - w * 0.012, 0, threadX + w * 0.012, 0);
  threadGrad.addColorStop(0, 'rgba(0,0,0,0.25)');
  threadGrad.addColorStop(0.4, 'rgba(255,255,255,0.55)');
  threadGrad.addColorStop(0.6, 'rgba(255,255,255,0.25)');
  threadGrad.addColorStop(1, 'rgba(0,0,0,0.25)');
  ctx.fillStyle = threadGrad;
  ctx.fillRect(threadX - w * 0.01, h * 0.085, w * 0.02, h * 0.83);
  ctx.strokeStyle = 'rgba(5,15,20,0.4)';
  ctx.lineWidth = Math.max(1, w * 0.002);
  for (let y = h * 0.1; y < h * 0.9; y += h * 0.055) {
    ctx.beginPath();
    ctx.moveTo(threadX - w * 0.01, y);
    ctx.lineTo(threadX + w * 0.01, y + h * 0.02);
    ctx.stroke();
  }

  // microtext
  ctx.fillStyle = 'rgba(255,255,255,0.38)';
  ctx.font = `600 ${Math.max(6, Math.round(r * 0.07))}px "Helvetica Neue", Arial, sans-serif`;
  ctx.textAlign = 'left';
  const micro = `${cm.code}${denomination} • CLEAN CASH • `;
  for (let row = 0; row < 3; row += 1) {
    ctx.fillText(micro.repeat(9), w * 0.06, h * (0.185 + row * 0.018));
    ctx.fillText(micro.repeat(9), w * 0.42, h * (0.925 - row * 0.018));
  }

  // serial numbers
  const serial = `${cm.code[0]}${cm.code[2]} ${String(Math.floor(rng() * 900000 + 100000))} ${String.fromCharCode(65 + Math.floor(rng() * 26))}${Math.floor(rng() * 9)}`;
  const serial2 = `${cm.code[1]}${Math.floor(rng() * 900000 + 100000)}${String.fromCharCode(65 + Math.floor(rng() * 26))}`;
  ctx.fillStyle = 'rgba(5,14,20,0.8)';
  ctx.font = `700 ${Math.round(r * 0.16)}px "Courier New", monospace`;
  ctx.textAlign = 'left';
  ctx.fillText(serial, w * 0.06, h * 0.48);
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255,255,255,0.74)';
  ctx.fillText(serial2, w * 0.94, h * 0.62);

  // footer strip
  ctx.fillStyle = 'rgba(4,12,18,0.5)';
  roundRectPath(ctx, w * 0.25, h * 0.88, w * 0.5, h * 0.07, h * 0.02);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.78)';
  ctx.textAlign = 'center';
  ctx.font = `600 ${Math.round(r * 0.115)}px "Helvetica Neue", Arial, sans-serif`;
  ctx.fillText(`“${dm.emblem}”  ·  LEGAL TENDER OF THE BACKROOM`, w * 0.5, h * 0.917);

  // corner flourishes
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = Math.max(1, w * 0.0025);
  for (const [dx, dy] of [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ] as const) {
    const x = dx === 0 ? w * 0.075 : w * 0.925;
    const y = dy === 0 ? h * 0.12 : h * 0.87;
    ctx.beginPath();
    ctx.arc(x + (dx === 0 ? 1 : -1) * r * 0.22, y + (dy === 0 ? 1 : -1) * r * 0.13, r * 0.08, 0, Math.PI * 2);
    ctx.stroke();
  }

  // fine print line, micro-noise and vignette
  addNoise(ctx, w, h, rng, Math.floor((w * h) / 160), 0.075, true);
  addNoise(ctx, w, h, rng, Math.floor((w * h) / 260), 0.09, false);
  const vg = ctx.createRadialGradient(w / 2, h / 2, h * 0.35, w / 2, h / 2, w * 0.64);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.26)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);
  return c;
}

function drawUvCanvas(currency: Currency, denomination: number, condition: Condition, w: number, h: number): HTMLCanvasElement {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d')!;
  const dm = denomMeta(currency, denomination);
  const cm = CURRENCY_META[currency];
  const rng = mulberry32(hashString(`uv:${currency}:${denomination}:${condition}`));
  const r = h / 2;
  ctx.clearRect(0, 0, w, h);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // glowing thread
  const threadX = w * 0.655;
  ctx.shadowColor = condition === 'counterfeit' ? '#ff3df2' : '#40f4ff';
  ctx.shadowBlur = r * 0.12;
  ctx.fillStyle = condition === 'counterfeit' ? 'rgba(255,60,235,0.9)' : 'rgba(80,240,255,0.9)';
  ctx.fillRect(threadX - w * 0.006, h * 0.08, w * 0.012, h * 0.84);
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = `700 ${Math.round(r * 0.09)}px "Courier New", monospace`;
  ctx.textAlign = 'center';
  for (let y = h * 0.14, i = 0; y < h * 0.88; y += h * 0.075, i += 1) {
    ctx.fillText(String((denomination + i) % 10), threadX, y);
  }

  // UV corner numerals
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${Math.round(r * 0.42)}px Georgia, serif`;
  if (condition === 'clean') {
    ctx.fillStyle = 'rgba(100,255,230,0.88)';
    ctx.shadowColor = '#3dffd8';
    ctx.shadowBlur = r * 0.1;
    ctx.fillText(String(denomination), w * 0.07, h * 0.26);
    ctx.fillText(String(denomination), w * 0.07, h * 0.75);
    ctx.textAlign = 'right';
    ctx.fillText(String(denomination), w * 0.93, h * 0.26);
    ctx.shadowBlur = 0;
    // verified seal
    ctx.strokeStyle = 'rgba(110,255,220,0.9)';
    ctx.lineWidth = Math.max(2, r * 0.03);
    ctx.beginPath();
    ctx.arc(w * 0.2, h * 0.52, r * 0.25, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(130,255,225,0.95)';
    ctx.textAlign = 'center';
    ctx.font = `800 ${Math.round(r * 0.105)}px "Helvetica Neue", Arial, sans-serif`;
    ctx.fillText('VALID', w * 0.2, h * 0.52);
    // serial glow
    ctx.fillStyle = 'rgba(120,220,255,0.9)';
    ctx.font = `700 ${Math.round(r * 0.13)}px "Courier New", monospace`;
    ctx.fillText(`${cm.code}-${denomination}-UV-OK`, w * 0.5, h * 0.15);
  } else if (condition === 'counterfeit') {
    // fake notes scream COPY / VOID under UV
    ctx.fillStyle = 'rgba(255,45,220,0.95)';
    ctx.shadowColor = '#ff2bd6';
    ctx.shadowBlur = r * 0.14;
    ctx.textAlign = 'center';
    ctx.font = `900 ${Math.round(r * 0.6)}px Georgia, serif`;
    ctx.save();
    ctx.translate(w * 0.46, h * 0.5);
    ctx.rotate(-0.2);
    ctx.fillText('COPY', 0, 0);
    ctx.strokeStyle = 'rgba(255,110,240,0.95)';
    ctx.lineWidth = Math.max(3, r * 0.045);
    ctx.strokeRect(-w * 0.24, -h * 0.3, w * 0.48, h * 0.6);
    ctx.restore();
    ctx.font = `800 ${Math.round(r * 0.2)}px "Helvetica Neue", Arial, sans-serif`;
    ctx.fillText('VOID · NOT LEGAL TENDER', w * 0.46, h * 0.84);
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255,80,230,0.8)';
    ctx.fillRect(threadX - w * 0.006, h * 0.08, w * 0.012, h * 0.28);
    ctx.fillRect(threadX - w * 0.006, h * 0.62, w * 0.012, h * 0.3);
  } else if (condition === 'marked') {
    // dye splashes glow vivid cyan-green
    for (let i = 0; i < 9; i += 1) {
      const x = w * (0.16 + rng() * 0.68);
      const y = h * (0.16 + rng() * 0.68);
      const rad = r * (0.12 + rng() * 0.26);
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, 'rgba(120,255,90,0.85)');
      g.addColorStop(0.55, 'rgba(40,255,190,0.45)');
      g.addColorStop(1, 'rgba(0,255,220,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(x, y, rad * (0.8 + rng() * 0.6), rad * (0.6 + rng() * 0.5), rng() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(190,255,110,0.95)';
    ctx.shadowColor = '#a4ff54';
    ctx.shadowBlur = r * 0.12;
    ctx.textAlign = 'center';
    ctx.font = `900 ${Math.round(r * 0.27)}px "Helvetica Neue", Arial, sans-serif`;
    ctx.fillText('DYE-STAINED', w * 0.46, h * 0.52);
    ctx.shadowBlur = 0;
  } else {
    // dirty: UV reveals grime fluorescence
    for (let i = 0; i < 18; i += 1) {
      const x = rng() * w;
      const y = rng() * h;
      const rad = r * (0.06 + rng() * 0.14);
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, 'rgba(140,90,255,0.5)');
      g.addColorStop(1, 'rgba(90,60,200,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    ctx.fillStyle = 'rgba(170,140,255,0.9)';
    ctx.textAlign = 'center';
    ctx.font = `800 ${Math.round(r * 0.16)}px "Helvetica Neue", Arial, sans-serif`;
    ctx.fillText('RESIDUE DETECTED', w * 0.46, h * 0.84);
  }

  // edge glow
  ctx.globalCompositeOperation = 'lighter';
  ctx.shadowBlur = 0;
  ctx.strokeStyle = condition === 'counterfeit' ? 'rgba(255,70,235,0.5)' : 'rgba(90,240,255,0.35)';
  ctx.lineWidth = Math.max(2, w * 0.006);
  ctx.strokeRect(w * 0.022, h * 0.05, w * 0.956, h * 0.9);
  ctx.restore();
  return c;
}

function drawGrimeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d')!;
  const rng = mulberry32(hashString('grime-mask'));
  ctx.clearRect(0, 0, w, h);
  // soft brown-green smudges
  for (let i = 0; i < 22; i += 1) {
    const x = rng() * w;
    const y = rng() * h;
    const rad = w * (0.06 + rng() * 0.16);
    const g = ctx.createRadialGradient(x, y, rad * 0.1, x, y, rad);
    const dark = rng() < 0.6;
    g.addColorStop(0, dark ? 'rgba(38,30,18,0.72)' : 'rgba(64,72,40,0.5)');
    g.addColorStop(0.6, dark ? 'rgba(30,24,15,0.4)' : 'rgba(48,58,32,0.25)');
    g.addColorStop(1, 'rgba(20,18,12,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, y, rad * (0.75 + rng() * 0.6), rad * (0.5 + rng() * 0.55), rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // fingerprint arcs and stains
  ctx.strokeStyle = 'rgba(25,20,12,0.35)';
  for (let i = 0; i < 6; i += 1) {
    const x = w * (0.1 + rng() * 0.8);
    const y = h * (0.1 + rng() * 0.8);
    const rad = w * (0.025 + rng() * 0.03);
    for (let k = 0; k < 4; k += 1) {
      ctx.lineWidth = Math.max(1, w * 0.004);
      ctx.beginPath();
      ctx.arc(x, y, rad - k * rad * 0.2, rng() * 2, Math.PI + rng() * 2);
      ctx.stroke();
    }
  }
  // heavy edges
  const edge = ctx.createLinearGradient(0, 0, 0, h);
  edge.addColorStop(0, 'rgba(26,22,14,0.75)');
  edge.addColorStop(0.14, 'rgba(26,22,14,0)');
  edge.addColorStop(0.86, 'rgba(26,22,14,0)');
  edge.addColorStop(1, 'rgba(26,22,14,0.75)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, w, h);
  addNoise(ctx, w, h, rng, Math.floor((w * h) / 240), 0.25, false);
  // speckles
  for (let i = 0; i < 220; i += 1) {
    ctx.fillStyle = `rgba(20,16,10,${0.2 + rng() * 0.35})`;
    ctx.beginPath();
    ctx.arc(rng() * w, rng() * h, 0.5 + rng() * 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  return c;
}

function drawDyeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d')!;
  const rng = mulberry32(hashString('dye-mask'));
  ctx.clearRect(0, 0, w, h);
  const colors = ['rgba(255,30,160,', 'rgba(30,160,255,', 'rgba(160,60,255,'];
  for (let i = 0; i < 9; i += 1) {
    const x = w * (0.12 + rng() * 0.76);
    const y = h * (0.14 + rng() * 0.72);
    const rad = w * (0.1 + rng() * 0.22);
    const col = colors[Math.floor(rng() * colors.length)];
    const g = ctx.createRadialGradient(x, y, rad * 0.1, x, y, rad);
    g.addColorStop(0, `${col}0.82)`);
    g.addColorStop(0.62, `${col}0.5)`);
    g.addColorStop(1, `${col}0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, y, rad * (0.8 + rng() * 0.6), rad * (0.55 + rng() * 0.5), rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
    // splatter droplets
    for (let d = 0; d < 8; d += 1) {
      const a = rng() * Math.PI * 2;
      const dist = rad * (1 + rng() * 0.9);
      const dr = rad * (0.04 + rng() * 0.12);
      ctx.fillStyle = `${col}0.55)`;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * dist, y + Math.sin(a) * dist, dr, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // faint stamp
  ctx.save();
  ctx.translate(w * 0.55, h * 0.52);
  ctx.rotate(-0.16);
  ctx.strokeStyle = 'rgba(255,240,255,0.32)';
  ctx.lineWidth = w * 0.02;
  ctx.strokeRect(-w * 0.24, -h * 0.16, w * 0.48, h * 0.32);
  ctx.fillStyle = 'rgba(255,245,255,0.3)';
  ctx.font = `900 ${Math.round(h * 0.14)}px "Helvetica Neue", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('DYE MARK', 0, 0);
  ctx.restore();
  return c;
}

function generateHeightNoise(size: number, seedKey: string, base: number, amplitude: number, tileable = true): Float32Array {
  const rng = mulberry32(hashString(seedKey));
  const out = new Float32Array(size * size);
  // coarse value noise grid + fine grain, wrapped so repeat textures stay seamless
  const grids = [4, 8, 16, 32, 64];
  const gridData = grids.map((g) => {
    const arr = new Float32Array(g * g);
    for (let i = 0; i < arr.length; i += 1) arr[i] = rng();
    return { g, arr };
  });
  const sample = (g: number, arr: Float32Array, u: number, v: number): number => {
    const fx = u * g;
    const fy = v * g;
    const x0 = Math.floor(fx) % g;
    const y0 = Math.floor(fy) % g;
    const x1 = (x0 + 1) % g;
    const y1 = (y0 + 1) % g;
    const tx = fx - Math.floor(fx);
    const ty = fy - Math.floor(fy);
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const a = arr[y0 * g + x0] * (1 - sx) + arr[y0 * g + x1] * sx;
    const b = arr[y1 * g + x0] * (1 - sx) + arr[y1 * g + x1] * sx;
    return a * (1 - sy) + b * sy;
  };
  const fine = new Float32Array(size * size);
  for (let i = 0; i < fine.length; i += 1) fine[i] = rng();
  const weights = [0.28, 0.24, 0.18, 0.13, 0.09];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = tileable ? x / size : (x + 0.5) / size;
      const v = tileable ? y / size : (y + 0.5) / size;
      let n = 0;
      for (let k = 0; k < grids.length; k += 1) n += sample(grids[k], gridData[k].arr, u, v) * weights[k];
      n += (fine[y * size + x] - 0.5) * 0.07;
      out[y * size + x] = base + (n - 0.46) * amplitude;
    }
  }
  return out;
}

function heightToNormalCanvas(height: Float32Array, size: number, strength: number): HTMLCanvasElement {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const xl = (x - 1 + size) % size;
      const xr = (x + 1) % size;
      const yu = (y - 1 + size) % size;
      const yd = (y + 1) % size;
      const dx = (height[y * size + xr] - height[y * size + xl]) * strength;
      const dy = (height[yd * size + x] - height[yu * size + x]) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1;
      const len = Math.hypot(nx, ny, nz);
      const i = (y * size + x) * 4;
      img.data[i] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      img.data[i + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      img.data[i + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function heightToGrayCanvas(height: Float32Array, size: number, lo: number, hi: number): HTMLCanvasElement {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < height.length; i += 1) {
    const t = Math.min(1, Math.max(0, height[i]));
    const v = Math.round((lo + (hi - lo) * t) * 255);
    const p = i * 4;
    img.data[p] = v;
    img.data[p + 1] = v;
    img.data[p + 2] = v;
    img.data[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function drawConcreteCanvas(size: number, key: string, base: string, panel = false): HTMLCanvasElement {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d')!;
  const rng = mulberry32(hashString(key));
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  // mottled large-scale variation
  for (let i = 0; i < 240; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = size * (0.02 + rng() * 0.14);
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    const light = rng() < 0.5;
    g.addColorStop(0, light ? `rgba(190,200,210,${0.025 + rng() * 0.035})` : `rgba(0,0,0,${0.04 + rng() * 0.06})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // trowel / pour streaks
  ctx.strokeStyle = 'rgba(255,255,255,0.035)';
  for (let i = 0; i < 30; i += 1) {
    ctx.lineWidth = 1 + rng() * 3;
    const y = rng() * size;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(size * 0.3, y + (rng() - 0.5) * 30, size * 0.7, y + (rng() - 0.5) * 30, size, y + (rng() - 0.5) * 16);
    ctx.stroke();
  }
  // aggregate specks
  for (let i = 0; i < 1500; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    ctx.fillStyle = rng() < 0.5 ? `rgba(255,255,255,${0.035 + rng() * 0.06})` : `rgba(0,0,0,${0.08 + rng() * 0.12})`;
    ctx.beginPath();
    ctx.arc(x, y, 0.5 + rng() * 2, 0, Math.PI * 2);
    ctx.fill();
  }
  // dark drips/scuffs
  for (let i = 0; i < 12; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const len = size * (0.05 + rng() * 0.2);
    const g = ctx.createLinearGradient(0, y, 0, y + len);
    g.addColorStop(0, `rgba(0,0,0,${0.12 + rng() * 0.12})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, 2 + rng() * 5, len);
  }
  if (panel) {
    // concrete formwork panel seams and tie holes
    ctx.strokeStyle = 'rgba(0,0,0,0.42)';
    ctx.lineWidth = Math.max(2, size * 0.004);
    ctx.strokeRect(size * 0.02, size * 0.04, size * 0.96, size * 0.92);
    ctx.beginPath();
    ctx.moveTo(size * 0.5, size * 0.04);
    ctx.lineTo(size * 0.5, size * 0.96);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(size * 0.022, size * 0.043, size * 0.956, size * 0.914);
    for (const px of [0.14, 0.36, 0.64, 0.86]) {
      for (const py of [0.14, 0.5, 0.86]) {
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.beginPath();
        ctx.arc(size * px, size * py, size * 0.011, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.09)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(size * px, size * py, size * 0.013, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }
  // top-to-bottom ambient dirt gradient
  const g = ctx.createLinearGradient(0, 0, 0, size);
  g.addColorStop(0, 'rgba(0,0,0,0.2)');
  g.addColorStop(0.5, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.3)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}

function drawWallTileCanvas(size: number, key: string): HTMLCanvasElement {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d')!;
  const rng = mulberry32(hashString(key));
  ctx.fillStyle = '#0b0d10';
  ctx.fillRect(0, 0, size, size);
  const cols = 4;
  const rows = 8;
  const tw = size / cols;
  const th = size / rows;
  for (let r = 0; r < rows; r += 1) {
    for (let k = -1; k < cols + 1; k += 1) {
      const offset = r % 2 === 0 ? 0 : tw / 2;
      const x = k * tw + offset;
      const y = r * th;
      const shade = 26 + Math.floor(rng() * 14);
      const grad = ctx.createLinearGradient(0, y, 0, y + th);
      grad.addColorStop(0, `rgb(${shade + 10},${shade + 16},${shade + 20})`);
      grad.addColorStop(0.5, `rgb(${shade},${shade + 5},${shade + 9})`);
      grad.addColorStop(1, `rgb(${shade - 6},${shade - 2},${shade + 2})`);
      ctx.fillStyle = grad;
      roundRectPath(ctx, x + 3, y + 3, tw - 6, th - 6, Math.max(2, size * 0.008));
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.07)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x + 6, y + 6);
      ctx.lineTo(x + tw - 6, y + 6);
      ctx.stroke();
      // subtle glaze streak
      ctx.fillStyle = `rgba(255,255,255,${0.015 + rng() * 0.025})`;
      ctx.fillRect(x + tw * (0.1 + rng() * 0.5), y + 6, tw * 0.18, th - 12);
    }
  }
  // grime in grout lines
  addNoise(ctx, size, size, rng, Math.floor(size * size * 0.006), 0.12, false);
  const g = ctx.createLinearGradient(0, size * 0.6, 0, size);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}

function drawFloorCanvas(size: number, key: string): HTMLCanvasElement {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d')!;
  const rng = mulberry32(hashString(key));
  ctx.fillStyle = '#181b1f';
  ctx.fillRect(0, 0, size, size);
  // 4x4 slab tiles with slight tone differences
  const n = 4;
  const cell = size / n;
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      const tone = 21 + Math.floor(rng() * 9);
      ctx.fillStyle = `rgb(${tone},${tone + 2},${tone + 5})`;
      ctx.fillRect(x * cell + 2, y * cell + 2, cell - 4, cell - 4);
      // large mottles
      for (let i = 0; i < 14; i += 1) {
        const mx = x * cell + rng() * cell;
        const my = y * cell + rng() * cell;
        const rad = cell * (0.08 + rng() * 0.3);
        const g = ctx.createRadialGradient(mx, my, 0, mx, my, rad);
        g.addColorStop(0, rng() < 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.14)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(mx - rad, my - rad, rad * 2, rad * 2);
      }
    }
  }
  // grout lines
  ctx.strokeStyle = 'rgba(5,6,8,0.9)';
  ctx.lineWidth = Math.max(2, size * 0.006);
  for (let i = 0; i <= n; i += 1) {
    ctx.beginPath();
    ctx.moveTo(i * cell, 0);
    ctx.lineTo(i * cell, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i * cell);
    ctx.lineTo(size, i * cell);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.045)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= n; i += 1) {
    ctx.beginPath();
    ctx.moveTo(i * cell + 3, 0);
    ctx.lineTo(i * cell + 3, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i * cell + 3);
    ctx.lineTo(size, i * cell + 3);
    ctx.stroke();
  }
  // scuff marks and specks
  for (let i = 0; i < 26; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    ctx.strokeStyle = `rgba(200,210,225,${0.025 + rng() * 0.035})`;
    ctx.lineWidth = 1 + rng() * 2.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + (rng() - 0.5) * 90, y + (rng() - 0.5) * 30, x + (rng() - 0.5) * 160, y + (rng() - 0.5) * 90);
    ctx.stroke();
  }
  addNoise(ctx, size, size, rng, Math.floor(size * size * 0.008), 0.12, true);
  addNoise(ctx, size, size, rng, Math.floor(size * size * 0.004), 0.2, false);
  // slight sheen patches
  for (let i = 0; i < 5; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = cell * (0.35 + rng() * 0.5);
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(150,180,210,0.05)');
    g.addColorStop(1, 'rgba(150,180,210,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  return c;
}

function drawBrushedMetalCanvas(size: number, key: string, tint: [number, number, number]): HTMLCanvasElement {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d')!;
  const rng = mulberry32(hashString(key));
  ctx.fillStyle = `rgb(${tint[0]},${tint[1]},${tint[2]})`;
  ctx.fillRect(0, 0, size, size);
  // horizontal brushing streaks
  for (let i = 0; i < Math.floor(size * 1.8); i += 1) {
    const y = rng() * size;
    const alpha = 0.025 + rng() * 0.06;
    const light = rng() < 0.55;
    ctx.strokeStyle = light ? `rgba(235,240,250,${alpha})` : `rgba(0,0,0,${alpha * 1.5})`;
    ctx.lineWidth = 0.6 + rng() * 1.6;
    const x = rng() * size;
    const len = size * (0.1 + rng() * 0.65);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len, y + (rng() - 0.5) * 1.2);
    ctx.stroke();
  }
  // worn smudges
  for (let i = 0; i < 18; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = size * (0.03 + rng() * 0.1);
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, rng() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.12)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  return c;
}

function drawRubberCanvas(size: number, key: string): HTMLCanvasElement {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d')!;
  const rng = mulberry32(hashString(key));
  ctx.fillStyle = '#131518';
  ctx.fillRect(0, 0, size, size);
  // diamond studs
  const cell = size / 12;
  for (let gy = 0; gy < 12; gy += 1) {
    for (let gx = 0; gx < 12; gx += 1) {
      const cx = gx * cell + cell / 2;
      const cy = gy * cell + cell / 2;
      const rw = cell * 0.3;
      const rh = cell * 0.11;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((gx + gy) % 2 === 0 ? Math.PI / 4 : -Math.PI / 4);
      ctx.fillStyle = 'rgba(255,255,255,0.085)';
      roundRectPath(ctx, -rw, -rh, rw * 2, rh * 2, rh);
      ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      roundRectPath(ctx, -rw + 2, -rh + 2, rw * 2, rh * 2, rh);
      ctx.fill();
      ctx.restore();
    }
  }
  addNoise(ctx, size, size, rng, Math.floor(size * size * 0.004), 0.1, true);
  // subtle worn edges
  const g = ctx.createLinearGradient(0, 0, size, size);
  g.addColorStop(0, 'rgba(255,255,255,0.03)');
  g.addColorStop(1, 'rgba(0,0,0,0.2)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}

function drawFabricCanvas(size: number, key: string, base: [number, number, number]): HTMLCanvasElement {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d')!;
  const rng = mulberry32(hashString(key));
  ctx.fillStyle = `rgb(${base[0]},${base[1]},${base[2]})`;
  ctx.fillRect(0, 0, size, size);
  const step = Math.max(3, Math.floor(size / 160));
  for (let i = 0; i < size; i += step) {
    ctx.fillStyle = `rgba(255,255,255,${0.025 + rng() * 0.03})`;
    ctx.fillRect(0, i, size, 1);
    ctx.fillStyle = `rgba(0,0,0,${0.08 + rng() * 0.1})`;
    ctx.fillRect(i, 0, 1, size);
  }
  for (let i = 0; i < 40; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = size * (0.02 + rng() * 0.07);
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(255,255,255,0.05)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  addNoise(ctx, size, size, rng, Math.floor(size * size * 0.006), 0.06, true);
  return c;
}

function drawBandCanvas(currency: Currency, w: number, h: number): HTMLCanvasElement {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d')!;
  const meta = CURRENCY_META[currency];
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, meta.tint);
  grad.addColorStop(0.5, meta.accent);
  grad.addColorStop(1, meta.tint);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(5,8,12,0.55)';
  ctx.fillRect(0, h * 0.12, w, h * 0.76);
  ctx.fillStyle = meta.accent;
  ctx.font = `800 ${Math.round(h * 0.42)}px "Helvetica Neue", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`CLEAN CASH · ${meta.code} · CLEAN CASH`, w / 2, h * 0.52);
  ctx.fillStyle = 'rgba(255,255,255,0.2)';
  ctx.fillRect(0, 0, w, 2);
  ctx.fillRect(0, h - 2, w, 2);
  return c;
}

/**
 * Generates every texture in the game from code. Environment maps are cached per key,
 * while UV overlays are lazily built per currency / denomination / condition.
 */
export class ProceduralTextures {
  readonly quality: Quality;
  readonly preset: QualityPreset;
  private readonly maxAniso: number;
  private readonly cache = new Map<string, THREE.Texture>();

  constructor(quality: Quality, maxAnisotropy: number) {
    this.quality = quality;
    this.preset = QUALITY_PRESETS[quality];
    this.maxAniso = Math.max(1, Math.min(maxAnisotropy, this.preset.anisotropy));
  }

  private aniso(): number {
    return this.maxAniso;
  }

  private put<T extends THREE.Texture>(key: string, tex: T): T {
    const existing = this.cache.get(key);
    if (existing) {
      tex.dispose();
      return existing as T;
    }
    this.cache.set(key, tex);
    return tex;
  }

  private fromCanvas(key: string, canvas: HTMLCanvasElement, opts: CanvasTextureOptions = {}): THREE.CanvasTexture {
    const existing = this.cache.get(key);
    if (existing) return existing as THREE.CanvasTexture;
    const tex = canvasTexture(canvas, { anisotropy: this.aniso(), ...opts });
    this.cache.set(key, tex);
    return tex;
  }

  getNote(currency: Currency, denomination: number): THREE.CanvasTexture {
    const key = `note:${currency}:${denomination}`;
    const existing = this.cache.get(key);
    if (existing) return existing as THREE.CanvasTexture;
    const canvas = drawNoteCanvas(currency, denomination, this.preset.noteW, this.preset.noteH);
    return this.fromCanvas(key, canvas, { srgb: true, anisotropy: this.aniso() });
  }

  /**
   * Single-draw-call atlas: banknote face on top, paper-edge strip along the bottom.
   * The stack geometry maps its +Y face to the note and every other face to the edge strip.
   */
  getNoteAtlas(currency: Currency, denomination: number): THREE.CanvasTexture {
    const key = `note-atlas:${currency}:${denomination}`;
    const existing = this.cache.get(key);
    if (existing) return existing as THREE.CanvasTexture;
    const note = drawNoteCanvas(currency, denomination, this.preset.noteW, this.preset.noteH);
    const edgeH = Math.round(this.preset.noteH * 0.25);
    const atlas = makeCanvas(this.preset.noteW, this.preset.noteH + edgeH);
    const ctx = atlas.getContext('2d')!;
    ctx.drawImage(note, 0, 0);
    // Paper-edge stack strip (bottom 20% of the atlas)
    const meta = CURRENCY_META[currency];
    const rng = mulberry32(hashString(`edge:${currency}:${denomination}`));
    const grad = ctx.createLinearGradient(0, this.preset.noteH, 0, this.preset.noteH + edgeH);
    grad.addColorStop(0, '#d9d2b8');
    grad.addColorStop(0.5, meta.denoms.find((d) => d.denomination === denomination)?.secondary ?? '#cfd6c9');
    grad.addColorStop(1, '#b9b39c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, this.preset.noteH, this.preset.noteW, edgeH);
    for (let i = 0; i < 14; i += 1) {
      const y = this.preset.noteH + (i / 14) * edgeH + rng() * 2;
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(40,40,34,0.35)' : 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1 + rng() * 1.2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= this.preset.noteW; x += this.preset.noteW / 16) {
        ctx.lineTo(x, y + (rng() - 0.5) * 2.2);
      }
      ctx.stroke();
    }
    // grain pass confined to the edge strip
    for (let i = 0; i < 900; i += 1) {
      ctx.fillStyle = rng() < 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.1)';
      ctx.fillRect(rng() * this.preset.noteW, this.preset.noteH + rng() * edgeH, 1.3, 1.3);
    }
    return this.fromCanvas(key, atlas, { srgb: true, anisotropy: this.aniso() });
  }

  getUvOverlay(currency: Currency, denomination: number, condition: Condition): THREE.CanvasTexture {
    const key = `uv:${currency}:${denomination}:${condition}`;
    const existing = this.cache.get(key);
    if (existing) return existing as THREE.CanvasTexture;
    const canvas = drawUvCanvas(currency, denomination, condition, this.preset.uvW, this.preset.uvH);
    return this.fromCanvas(key, canvas, { srgb: true, anisotropy: this.aniso() });
  }

  getGrime(): THREE.CanvasTexture {
    const key = 'grime-mask';
    const existing = this.cache.get(key);
    if (existing) return existing as THREE.CanvasTexture;
    const size = Math.max(256, Math.round(this.preset.envSize / 2));
    return this.fromCanvas(key, drawGrimeCanvas(size, size), { srgb: true, anisotropy: this.aniso() });
  }

  getDye(): THREE.CanvasTexture {
    const key = 'dye-mask';
    const existing = this.cache.get(key);
    if (existing) return existing as THREE.CanvasTexture;
    const size = Math.max(256, Math.round(this.preset.envSize / 2));
    return this.fromCanvas(key, drawDyeCanvas(size, size), { srgb: true, anisotropy: this.aniso() });
  }

  getPaperNormal(): THREE.CanvasTexture {
    const key = 'paper-normal';
    const existing = this.cache.get(key);
    if (existing) return existing as THREE.CanvasTexture;
    const size = 256;
    const height = generateHeightNoise(size, 'paper-height', 0.5, 0.6);
    const canvas = heightToNormalCanvas(height, size, 2.2);
    return this.fromCanvas(key, canvas, { srgb: false, wrap: true, anisotropy: this.aniso() });
  }

  getPaperRoughness(): THREE.CanvasTexture {
    const key = 'paper-roughness';
    const existing = this.cache.get(key);
    if (existing) return existing as THREE.CanvasTexture;
    const size = 256;
    const height = generateHeightNoise(size, 'paper-rough', 0.74, 0.22);
    return this.fromCanvas(key, heightToGrayCanvas(height, size, 0.6, 0.95), { srgb: false, wrap: true, anisotropy: this.aniso() });
  }

  getWall(): THREE.CanvasTexture {
    const key = `wall-${this.preset.envSize}`;
    const existing = this.cache.get(key);
    if (existing) return existing as THREE.CanvasTexture;
    const canvas = drawConcreteCanvas(this.preset.envSize, 'wall-concrete', '#34383d', true);
    return this.fromCanvas(key, canvas, { srgb: true, wrap: true, anisotropy: this.aniso() });
  }

  getWallRoughness(): THREE.CanvasTexture {
    const key = `wall-rough-${this.preset.envSize}`;
    const existing = this.cache.get(key);
    if (existing) return existing as THREE.CanvasTexture;
    const size = Math.min(512, this.preset.envSize);
    const height = generateHeightNoise(size, 'wall-roughness', 0.82, 0.3);
    return this.fromCanvas(key, heightToGrayCanvas(height, size, 0.55, 0.98), { srgb: false, wrap: true, anisotropy: this.aniso() });
  }

  getTileWall(): THREE.CanvasTexture {
    const key = `tile-wall-${this.preset.envSize}`;
    const existing = this.cache.get(key);
    if (existing) return existing as THREE.CanvasTexture;
    const canvas = drawWallTileCanvas(this.preset.envSize, 'tile-wall');
    return this.fromCanvas(key, canvas, { srgb: true, wrap: true, anisotropy: this.aniso() });
  }

  getTileWallRoughness(): THREE.CanvasTexture {
    const key = `tile-wall-rough-${this.preset.envSize}`;
    const existing = this.cache.get(key);
    if (existing) return existing as THREE.CanvasTexture;
    const size = Math.min(512, this.preset.envSize);
    const height = generateHeightNoise(size, 'tile-roughness', 0.32, 0.25);
    return this.fromCanvas(key, heightToGrayCanvas(height, size, 0.18, 0.62), { srgb: false, wrap: true, anisotropy: this.aniso() });
  }

  getFloor(): THREE.CanvasTexture {
    const key = `floor-${this.preset.envSize}`;
    const existing = this.cache.get(key);
    if (existing) return existing as THREE.CanvasTexture;
    const canvas = drawFloorCanvas(this.preset.envSize, 'floor-concrete');
    return this.fromCanvas(key, canvas, { srgb: true, wrap: true, anisotropy: this.aniso() });
  }

  getFloorRoughness(): THREE.CanvasTexture {
    const key = `floor-rough-${this.preset.envSize}`;
    const existing = this.cache.get(key);
    if (existing) return existing as THREE.CanvasTexture;
    const size = Math.min(512, this.preset.envSize);
    const height = generateHeightNoise(size, 'floor-roughness', 0.55, 0.42);
    return this.fromCanvas(key, heightToGrayCanvas(height, size, 0.3, 0.9), { srgb: false, wrap: true, anisotropy: this.aniso() });
  }

  getCeiling(): THREE.CanvasTexture {
    const key = `ceiling-${this.preset.envSize}`;
    const existing = this.cache.get(key);
    if (existing) return existing as THREE.CanvasTexture;
    const canvas = drawConcreteCanvas(this.preset.envSize, 'ceiling-concrete', '#202327', true);
    return this.fromCanvas(key, canvas, { srgb: true, wrap: true, anisotropy: this.aniso() });
  }

  getMetal(): THREE.CanvasTexture {
    const key = `metal-${this.preset.envSize}`;
    const existing = this.cache.get(key);
    if (existing) return existing as THREE.CanvasTexture;
    const canvas = drawBrushedMetalCanvas(this.preset.envSize, 'metal-brushed', [92, 99, 110]);
    return this.fromCanvas(key, canvas, { srgb: true, wrap: true, anisotropy: this.aniso() });
  }

  getMetalRoughness(): THREE.CanvasTexture {
    const key = `metal-rough-${this.preset.envSize}`;
    const existing = this.cache.get(key);
    if (existing) return existing as THREE.CanvasTexture;
    const size = Math.min(512, this.preset.envSize);
    const height = generateHeightNoise(size, 'metal-roughness', 0.42, 0.42);
    // horizontal brushed roughness: stretch using row-wise pattern
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    const rng = mulberry32(hashString('metal-rough-streak'));
    const row = new Float32Array(size);
    for (let y = 0; y < size; y += 1) row[y] = rng();
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const t = Math.min(1, Math.max(0, height[y * size + x] * 0.45 + row[y] * 0.65));
        const v = Math.round((0.22 + 0.5 * t) * 255);
        const p = (y * size + x) * 4;
        img.data[p] = v;
        img.data[p + 1] = v;
        img.data[p + 2] = v;
        img.data[p + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return this.fromCanvas(key, c, { srgb: false, wrap: true, anisotropy: this.aniso() });
  }

  getMetalNormal(): THREE.CanvasTexture {
    const key = `metal-normal-${this.preset.envSize}`;
    const existing = this.cache.get(key);
    if (existing) return existing as THREE.CanvasTexture;
    const size = Math.min(512, this.preset.envSize);
    const height = generateHeightNoise(size, 'metal-height', 0.5, 0.5);
    // blur vertically to fake horizontal brushing
    const sm = new Float32Array(height.length);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const a = height[((y - 1 + size) % size) * size + x];
        const b = height[y * size + x];
        const c2 = height[((y + 1) % size) * size + x];
        sm[y * size + x] = (a + b * 2 + c2) / 4;
      }
    }
    const canvas = heightToNormalCanvas(sm, size, 1.2);
    return this.fromCanvas(key, canvas, { srgb: false, wrap: true, anisotropy: this.aniso() });
  }

  getRubber(): THREE.CanvasTexture {
    const key = `rubber-${this.preset.envSize}`;
    const existing = this.cache.get(key);
    if (existing) return existing as THREE.CanvasTexture;
    return this.fromCanvas(key, drawRubberCanvas(this.preset.envSize, 'rubber-mat'), {
      srgb: true,
      wrap: true,
      anisotropy: this.aniso(),
    });
  }

  getRubberRoughness(): THREE.CanvasTexture {
    const key = `rubber-rough-${this.preset.envSize}`;
    const existing = this.cache.get(key);
    if (existing) return existing as THREE.CanvasTexture;
    const size = Math.min(512, this.preset.envSize);
    const height = generateHeightNoise(size, 'rubber-roughness', 0.78, 0.26);
    return this.fromCanvas(key, heightToGrayCanvas(height, size, 0.62, 0.97), { srgb: false, wrap: true, anisotropy: this.aniso() });
  }

  getFabric(): THREE.CanvasTexture {
    const key = `fabric-${this.preset.envSize}`;
    const existing = this.cache.get(key);
    if (existing) return existing as THREE.CanvasTexture;
    return this.fromCanvas(key, drawFabricCanvas(this.preset.envSize, 'bag-fabric', [34, 38, 32]), {
      srgb: true,
      wrap: true,
      anisotropy: this.aniso(),
    });
  }

  getBand(currency: Currency): THREE.CanvasTexture {
    const key = `band:${currency}`;
    const existing = this.cache.get(key);
    if (existing) return existing as THREE.CanvasTexture;
    return this.fromCanvas(key, drawBandCanvas(currency, 512, 64), { srgb: true, anisotropy: this.aniso() });
  }

  /** Signed distance-ish glow sprite for particles / dust motes. */
  getGlowSprite(): THREE.CanvasTexture {
    const key = 'glow-sprite';
    const existing = this.cache.get(key);
    if (existing) return existing as THREE.CanvasTexture;
    const c = makeCanvas(64, 64);
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const tex = canvasTexture(c, { srgb: true, anisotropy: 1 });
    this.cache.set(key, tex);
    return tex;
  }

  dispose(): void {
    for (const tex of this.cache.values()) tex.dispose();
    this.cache.clear();
  }
}
