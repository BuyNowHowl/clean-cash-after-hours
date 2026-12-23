import {
  CURRENCY_META,
  SLOT_LAYOUT,
  formatMoney,
  formatTime,
  type ActiveContract,
  type ContractPhase,
  type Currency,
} from './state';
import { calcTimeBonus, contractProgress } from './economy';
import { deliveredCount } from './contracts';

function c2d(w: number, h: number): { c: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, ctx: c.getContext('2d')! };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): void {
  if (ctx.measureText(text).width <= maxWidth) return;
  let lo = 8;
  let hi = 200;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    ctx.font = ctx.font.replace(/\d+(?:\.\d+)?px/, `${mid}px`);
    if (ctx.measureText(text).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
}

export interface SignOptions {
  title: string;
  subtitle?: string;
  accent?: string;
  bg?: string;
  width?: number;
  height?: number;
  align?: 'left' | 'center';
  icon?: 'wash' | 'counter' | 'shred' | 'tube' | 'uv' | 'cart' | 'none';
}

export function makeStationSign(o: SignOptions): HTMLCanvasElement {
  const w = o.width ?? 512;
  const h = o.height ?? 160;
  const { c, ctx } = c2d(w, h);
  const accent = o.accent ?? '#ffb454';
  const bg = o.bg ?? '#0d1015';
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#171b21');
  grad.addColorStop(1, bg);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  // rivets / frame
  ctx.strokeStyle = 'rgba(255,255,255,0.1)';
  ctx.lineWidth = 4;
  ctx.strokeRect(5, 5, w - 10, h - 10);
  ctx.fillStyle = accent;
  const barX = o.align === 'center' ? w * 0.34 : 0;
  if (o.align === 'center') ctx.fillRect(barX, 0, w * 0.32, 8);
  else ctx.fillRect(0, 0, 14, h);
  for (const [x, y] of [
    [20, 20],
    [w - 20, 20],
    [20, h - 20],
    [w - 20, h - 20],
  ]) {
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  const leftPad = o.align === 'center' ? 26 : 44;
  const iconSize = o.icon && o.icon !== 'none' ? Math.round(h * 0.52) : 0;
  if (iconSize > 0) {
    const ix = leftPad + iconSize / 2;
    const iy = h / 2;
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.fillStyle = accent;
    ctx.lineWidth = Math.max(4, h * 0.045);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const s = iconSize / 2;
    if (o.icon === 'wash') {
      ctx.beginPath();
      ctx.moveTo(ix - s * 0.7, iy - s * 0.2);
      ctx.lineTo(ix - s * 0.5, iy + s * 0.5);
      ctx.lineTo(ix + s * 0.5, iy + s * 0.5);
      ctx.lineTo(ix + s * 0.7, iy - s * 0.2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ix, iy - s * 0.75, s * 0.16, 0, Math.PI * 2);
      ctx.fill();
    } else if (o.icon === 'counter') {
      ctx.strokeRect(ix - s * 0.7, iy - s * 0.55, s * 1.4, s * 1.1);
      ctx.fillRect(ix - s * 0.42, iy - s * 0.2, s * 0.84, s * 0.16);
      ctx.fillRect(ix - s * 0.42, iy + s * 0.12, s * 0.5, s * 0.16);
    } else if (o.icon === 'shred') {
      ctx.strokeRect(ix - s * 0.7, iy - s * 0.5, s * 1.4, s * 1.0);
      for (let i = -2; i <= 2; i += 1) {
        ctx.beginPath();
        ctx.moveTo(ix + i * s * 0.26, iy - s * 0.1);
        ctx.lineTo(ix + i * s * 0.26, iy + s * 0.5);
        ctx.stroke();
      }
    } else if (o.icon === 'tube') {
      ctx.beginPath();
      ctx.arc(ix, iy, s * 0.7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ix - s * 0.42, iy + s * 0.42);
      ctx.lineTo(ix + s * 0.42, iy - s * 0.42);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ix - s * 0.25, iy - s * 0.25, s * 0.13, 0, Math.PI * 2);
      ctx.fill();
    } else if (o.icon === 'uv') {
      ctx.beginPath();
      ctx.moveTo(ix - s * 0.5, iy - s * 0.5);
      ctx.lineTo(ix - s * 0.22, iy - s * 0.5);
      ctx.lineTo(ix + s * 0.62, iy + s * 0.45);
      ctx.lineTo(ix + s * 0.32, iy + s * 0.72);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ix + s * 0.25, iy - s * 0.62);
      ctx.lineTo(ix + s * 0.55, iy - s * 0.32);
      ctx.stroke();
    } else if (o.icon === 'cart') {
      ctx.strokeRect(ix - s * 0.65, iy - s * 0.55, s * 1.3, s * 0.95);
      ctx.beginPath();
      ctx.moveTo(ix - s * 0.65, iy - s * 0.1);
      ctx.lineTo(ix + s * 0.65, iy - s * 0.1);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ix - s * 0.35, iy + s * 0.7, s * 0.14, 0, Math.PI * 2);
      ctx.arc(ix + s * 0.35, iy + s * 0.7, s * 0.14, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  const textX = o.align === 'center' ? w / 2 : leftPad + (iconSize > 0 ? iconSize + 22 : 0);
  ctx.textAlign = o.align === 'center' ? 'center' : 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f4f7fb';
  ctx.font = `800 ${Math.round(h * 0.3)}px "Helvetica Neue", Arial, sans-serif`;
  fitText(ctx, o.title, w - textX - 26);
  ctx.fillText(o.title, o.align === 'center' ? w / 2 : textX, h * (o.subtitle ? 0.4 : 0.5));
  if (o.subtitle) {
    ctx.fillStyle = accent;
    ctx.font = `600 ${Math.round(h * 0.135)}px "Courier New", monospace`;
    ctx.fillText(o.subtitle.toUpperCase(), o.align === 'center' ? w / 2 : textX, h * 0.72);
  }
  return c;
}

export function makePosterCanvas(accent = '#ffb454'): HTMLCanvasElement {
  const w = 512;
  const h = 720;
  const { c, ctx } = c2d(w, h);
  ctx.fillStyle = '#11151b';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 6;
  ctx.strokeRect(22, 22, w - 44, h - 44);
  ctx.fillStyle = accent;
  ctx.fillRect(22, 130, w - 44, 8);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f7f9fc';
  ctx.font = '900 64px "Helvetica Neue", Arial, sans-serif';
  ctx.fillText('HOUSE RULES', w / 2, 100);
  const rules = [
    ['01', 'UV FIRST', 'If it glows COPY, it gets shredded.'],
    ['02', 'WASH GRIME', 'Clean notes only in the trays.'],
    ['03', 'SORT STRICT', 'One currency. One denomination.'],
    ['04', 'STRAP IT', 'Counted, verified, banded.'],
    ['05', 'DELIVER', 'Exact mix. Beat the clock.'],
  ];
  let y = 190;
  for (const [num, title, sub] of rules) {
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    roundRect(ctx, 42, y - 34, w - 84, 84, 8);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillStyle = accent;
    ctx.font = '800 30px "Courier New", monospace';
    ctx.fillText(num, 60, y + 8);
    ctx.fillStyle = '#f4f7fa';
    ctx.font = '800 28px "Helvetica Neue", Arial, sans-serif';
    ctx.fillText(title, 122, y - 2);
    ctx.fillStyle = '#9aa7b5';
    ctx.font = '500 19px "Helvetica Neue", Arial, sans-serif';
    ctx.fillText(sub, 122, y + 28);
    y += 98;
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.font = '600 16px "Courier New", monospace';
  ctx.fillText('CLEAN CASH // AFTER HOURS · NO QUESTIONS', w / 2, h - 44);
  return c;
}

export function makeNeonCanvas(): HTMLCanvasElement {
  const w = 1024;
  const h = 256;
  const { c, ctx } = c2d(w, h);
  ctx.clearRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  // rounded neon tube frame
  ctx.strokeStyle = '#35e7ff';
  ctx.shadowColor = '#22d9ff';
  ctx.shadowBlur = 28;
  ctx.lineWidth = 10;
  roundRect(ctx, 34, 28, w - 68, h - 56, 34);
  ctx.stroke();
  ctx.shadowBlur = 12;
  ctx.strokeStyle = '#c9fbff';
  ctx.lineWidth = 4;
  roundRect(ctx, 34, 28, w - 68, h - 56, 34);
  ctx.stroke();

  ctx.font = '900 132px "Helvetica Neue", Arial, sans-serif';
  ctx.shadowColor = '#ff2bd6';
  ctx.shadowBlur = 42;
  ctx.fillStyle = '#ff4de0';
  ctx.fillText('AFTER HOURS', w / 2, h / 2 + 4);
  ctx.shadowBlur = 14;
  ctx.strokeStyle = '#ffe0fb';
  ctx.lineWidth = 3;
  ctx.strokeText('AFTER HOURS', w / 2, h / 2 + 4);
  return c;
}

export function makeDoorCanvas(): HTMLCanvasElement {
  const { c, ctx } = c2d(384, 128);
  ctx.fillStyle = '#12161c';
  ctx.fillRect(0, 0, 384, 128);
  ctx.strokeStyle = '#3a4350';
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, 372, 116);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f4f7fa';
  ctx.font = '800 46px "Helvetica Neue", Arial, sans-serif';
  ctx.fillText('STAFF ONLY', 192, 60);
  ctx.fillStyle = '#ff6b6b';
  ctx.font = '700 20px "Courier New", monospace';
  ctx.fillText('BACKROOM · AUTHORIZED CREW', 192, 96);
  return c;
}

export function makeCautionCanvas(): HTMLCanvasElement {
  const { c, ctx } = c2d(512, 96);
  ctx.fillStyle = '#e7b23a';
  ctx.fillRect(0, 0, 512, 96);
  ctx.fillStyle = '#121317';
  for (let x = -96; x < 512; x += 56) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 26, 0);
    ctx.lineTo(x + 58, 96);
    ctx.lineTo(x + 32, 96);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#0d0f13';
  roundRect(ctx, 130, 18, 252, 60, 6);
  ctx.fill();
  ctx.fillStyle = '#f2c64a';
  ctx.font = '900 30px "Helvetica Neue", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('KEEP CLEAN · KEEP QUIET', 256, 49);
  return c;
}

export function makeTrayLabel(currency: Currency, denomination: number, count: number): HTMLCanvasElement {
  const { c, ctx } = c2d(320, 110);
  const meta = CURRENCY_META[currency];
  const dm = meta.denoms.find((d) => d.denomination === denomination)!;
  // frame
  ctx.fillStyle = '#080b0f';
  ctx.fillRect(0, 0, 320, 110);
  // accent tag
  ctx.fillStyle = meta.tint;
  ctx.fillRect(0, 0, 132, 110);
  ctx.fillStyle = meta.accent;
  ctx.fillRect(0, 0, 6, 110);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 46px "Helvetica Neue", Arial, sans-serif';
  ctx.fillText(dm.label, 20, 48);
  ctx.fillStyle = meta.accent;
  ctx.font = '700 21px "Courier New", monospace';
  ctx.fillText(meta.code, 22, 88);
  // LCD count + value
  ctx.fillStyle = '#0b1116';
  ctx.fillRect(138, 8, 174, 94);
  ctx.strokeStyle = count > 0 ? meta.accent : 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 3;
  ctx.strokeRect(138, 8, 174, 94);
  ctx.textAlign = 'right';
  ctx.fillStyle = count > 0 ? '#eafcff' : '#506070';
  ctx.font = '800 44px "Courier New", monospace';
  ctx.fillText(String(count).padStart(3, '0'), 302, 42);
  ctx.fillStyle = count > 0 ? meta.accent : '#3d4a56';
  ctx.font = '700 26px "Courier New", monospace';
  ctx.fillText(`${meta.symbol}${(count * denomination).toLocaleString('en-US')}`, 302, 80);
  return c;
}

export interface MachineDisplay {
  line1: string;
  line2: string;
  accent: string;
  status: 'idle' | 'busy' | 'ok' | 'reject';
}

export function makeMachineDisplay(d: MachineDisplay): HTMLCanvasElement {
  const { c, ctx } = c2d(640, 240);
  ctx.fillStyle = '#05090c';
  ctx.fillRect(0, 0, 640, 240);
  // scanlines
  ctx.fillStyle = 'rgba(255,255,255,0.025)';
  for (let y = 0; y < 240; y += 5) ctx.fillRect(0, y, 640, 2);
  ctx.strokeStyle = d.accent;
  ctx.globalAlpha = 0.65;
  ctx.lineWidth = 5;
  ctx.strokeRect(8, 8, 624, 224);
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = d.status === 'reject' ? '#ff5f6d' : d.accent;
  ctx.font = '800 38px "Courier New", monospace';
  ctx.fillText(d.line1, 320, 72);
  ctx.fillStyle = d.status === 'reject' ? '#ffb3b8' : '#f2f8ff';
  ctx.font = '900 74px "Helvetica Neue", Arial, sans-serif';
  fitText(ctx, d.line2, 580);
  ctx.fillText(d.line2, 320, 154);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.font = '600 20px "Courier New", monospace';
  ctx.fillText(
    d.status === 'busy' ? '● PROCESSING' : d.status === 'ok' ? '● VERIFIED' : d.status === 'reject' ? '● REJECTED' : '○ READY',
    320,
    212,
  );
  return c;
}

export function makeBoardCanvas(contract: ActiveContract | null, phase: ContractPhase, phaseTimer: number, reputation: number): HTMLCanvasElement {
  const w = 1024;
  const h = 432;
  const { c, ctx } = c2d(w, h);
  ctx.fillStyle = '#080b10';
  ctx.fillRect(0, 0, w, h);
  // subtle grid background
  ctx.strokeStyle = 'rgba(100,160,200,0.055)';
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y < h; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  ctx.strokeStyle = '#2e3a48';
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, w - 12, h - 12);
  ctx.fillStyle = '#ffb454';
  ctx.fillRect(6, 6, 16, h - 12);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffb454';
  ctx.font = '800 24px "Courier New", monospace';
  ctx.fillText('CONTRACT BOARD // NIGHT SHIFT', 50, 44);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#7f8fa0';
  ctx.font = '600 22px "Courier New", monospace';
  ctx.fillText(contract ? `JOB #${String(contract.ordinal + 1).padStart(3, '0')} · REP ${reputation}` : `REP ${reputation}`, w - 44, 44);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(46, 68);
  ctx.lineTo(w - 46, 68);
  ctx.stroke();

  if (!contract) {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#9fb0c2';
    ctx.font = '700 38px "Helvetica Neue", Arial, sans-serif';
    ctx.fillText(phase === 'completed' ? 'PAYOUT SENT — NEXT JOB INCOMING' : 'WAITING FOR NEXT CONTRACT…', w / 2, h / 2);
    return c;
  }

  const meta = CURRENCY_META[contract.currency];
  ctx.textAlign = 'left';
  ctx.fillStyle = '#f5f9ff';
  ctx.font = '900 54px "Helvetica Neue", Arial, sans-serif';
  fitText(ctx, contract.title, 560);
  ctx.fillText(contract.title, 50, 122);
  ctx.fillStyle = meta.accent;
  ctx.font = '700 27px "Courier New", monospace';
  ctx.fillText(`${contract.client.toUpperCase()}  ·  TIER ${contract.tier}`, 52, 162);

  // mix rows
  let y = 214;
  const progress = contractProgress(contract);
  for (const item of contract.mix) {
    const got = deliveredCount(contract, item);
    const done = got >= item.count;
    const symbol = CURRENCY_META[item.currency].symbol;
    ctx.textAlign = 'left';
    ctx.fillStyle = done ? '#69f0b0' : '#e8eef5';
    ctx.font = '800 32px "Courier New", monospace';
    ctx.fillText(`${item.count} × ${symbol}${item.denomination}`, 54, y);
    ctx.fillStyle = done ? '#69f0b0' : '#8fa0b2';
    ctx.font = '700 24px "Courier New", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`${got} / ${item.count}`, 600, y);
    // progress bar
    const bx = 54;
    const by = y + 20;
    const bw = 546;
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    roundRect(ctx, bx, by, bw, 12, 6);
    ctx.fill();
    ctx.fillStyle = done ? '#5ce0a0' : meta.accent;
    roundRect(ctx, bx, by, Math.max(4, bw * Math.min(1, got / item.count)), 12, 6);
    ctx.fill();
    y += 66;
  }

  // right panel stats
  const px = 660;
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  roundRect(ctx, px, 92, 320, 302, 12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.1)';
  ctx.lineWidth = 2;
  roundRect(ctx, px, 92, 320, 302, 12);
  ctx.stroke();
  ctx.textAlign = 'left';
  ctx.fillStyle = '#7f8fa0';
  ctx.font = '700 20px "Courier New", monospace';
  ctx.fillText('PAYOUT', px + 24, 126);
  ctx.fillStyle = '#f6fbff';
  ctx.font = '900 58px "Helvetica Neue", Arial, sans-serif';
  ctx.fillText(formatMoney(contract.payout), px + 24, 176);
  ctx.fillStyle = '#69f0b0';
  ctx.font = '700 25px "Courier New", monospace';
  ctx.fillText(`+${formatMoney(calcTimeBonus(contract))} speed bonus`, px + 24, 216);
  ctx.fillStyle = '#8fa0b2';
  ctx.font = '700 21px "Courier New", monospace';
  ctx.fillText(`REP +${contract.reputation}   ·   ${progress.delivered}/${progress.required} NOTES`, px + 24, 250);
  ctx.fillStyle = contract.timeLeft < 45 ? '#ff6b7a' : '#ffb454';
  ctx.font = '800 46px "Courier New", monospace';
  ctx.fillText(`⏱ ${formatTime(contract.timeLeft)}`, px + 24, 312);
  // timer bar
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  roundRect(ctx, px + 24, 344, 272, 10, 5);
  ctx.fill();
  ctx.fillStyle = contract.timeLeft < 45 ? '#ff6b7a' : '#ffb454';
  roundRect(ctx, px + 24, 344, Math.max(3, 272 * Math.min(1, contract.timeLeft / contract.timeLimit)), 10, 5);
  ctx.fill();
  ctx.fillStyle = '#7f8fa0';
  ctx.font = '600 19px "Courier New", monospace';
  ctx.fillText('UV INSPECT · WASH · SORT · STRAP · DELIVER', px + 24, 374);

  if (phase === 'completed') {
    ctx.fillStyle = 'rgba(6,24,17,0.84)';
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#69f0b0';
    ctx.font = '900 76px "Helvetica Neue", Arial, sans-serif';
    ctx.fillText('CONTRACT COMPLETE', w / 2, h / 2 - 22);
    ctx.fillStyle = '#dff7ea';
    ctx.font = '700 30px "Courier New", monospace';
    ctx.fillText(`PAYOUT SENT · NEXT JOB IN ${Math.max(0, phaseTimer).toFixed(1)}s`, w / 2, h / 2 + 42);
  } else if (phase === 'failed') {
    ctx.fillStyle = 'rgba(30,6,10,0.86)';
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff6b7a';
    ctx.font = '900 76px "Helvetica Neue", Arial, sans-serif';
    ctx.fillText('CONTRACT EXPIRED', w / 2, h / 2 - 22);
    ctx.fillStyle = '#ffd7db';
    ctx.font = '700 30px "Courier New", monospace';
    ctx.fillText(`REPUTATION HIT · NEXT JOB IN ${Math.max(0, phaseTimer).toFixed(1)}s`, w / 2, h / 2 + 42);
  }
  return c;
}

export function makeSlotHeader(currency: Currency): string {
  const meta = CURRENCY_META[currency];
  return `${meta.code} · ${meta.name.toUpperCase()}`;
}

export function trayLabelInfo(index: number): { currency: Currency; denomination: number } {
  const l = SLOT_LAYOUT[index];
  return { currency: l.currency, denomination: l.denomination };
}
