import type { Card, DevCardType } from '../engine';

export const RES_COLORS: Record<Card, string> = {
  wood: '#3f7d3a', brick: '#b8532f', sheep: '#8cc75a', wheat: '#e2b53c', ore: '#7d8597',
  paper: '#4f9a6a', cloth: '#c9a23a', coin: '#4a6fb5',
};
export const RES_LABEL: Record<Card, string> = {
  wood: 'Lumber', brick: 'Brick', sheep: 'Wool', wheat: 'Grain', ore: 'Ore', paper: 'Paper', cloth: 'Cloth', coin: 'Coin',
};
export const DEV_LABEL: Record<DevCardType, string> = {
  knight: 'Knight', vp: 'Victory Point', roadBuilding: 'Road Building', yearOfPlenty: 'Year of Plenty', monopoly: 'Monopoly',
};
export const DEV_DESC: Record<DevCardType, string> = {
  knight: 'Move the robber and steal a card. Counts toward Largest Army.',
  vp: '+1 hidden victory point. Revealed when you win.',
  roadBuilding: 'Place 2 free roads.',
  yearOfPlenty: 'Take any 2 resources from the bank.',
  monopoly: 'Name a resource — every opponent gives you all of theirs.',
};

/** Procedural resource glyphs (no fonts/emoji needed), shared by the HUD and 3D signposts. */
export function drawResourceIcon(ctx: CanvasRenderingContext2D, res: Card | 'generic', cx: number, cy: number, s: number, ink = '#fff') {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s / 100, s / 100);
  ctx.fillStyle = ink;
  ctx.strokeStyle = ink;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  switch (res) {
    case 'wood': // pine tree
      ctx.beginPath(); ctx.moveTo(0, -42); ctx.lineTo(24, -10); ctx.lineTo(12, -10); ctx.lineTo(30, 16); ctx.lineTo(-30, 16); ctx.lineTo(-12, -10); ctx.lineTo(-24, -10); ctx.closePath(); ctx.fill();
      ctx.fillRect(-6, 16, 12, 22);
      break;
    case 'brick': // brick stack
      for (const [x, y] of [[-30, 6], [2, 6], [-14, -16]] as const) { roundRect(ctx, x, y, 28, 18, 3); ctx.fill(); }
      roundRect(ctx, -30, 28, 60, 12, 3); ctx.globalAlpha = 0.6; ctx.fill();
      break;
    case 'sheep': // fluffy cloud body + head
      for (const [x, y, r] of [[-14, 0, 16], [6, -6, 18], [22, 4, 14], [0, 10, 16], [-22, 10, 12]] as const) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
      ctx.globalAlpha = 0.55; ctx.beginPath(); ctx.ellipse(-36, -4, 9, 11, -0.3, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(-12, 22); ctx.lineTo(-12, 36); ctx.moveTo(12, 22); ctx.lineTo(12, 36); ctx.stroke();
      break;
    case 'wheat': // sheaf
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(0, 40); ctx.lineTo(0, -30); ctx.stroke();
      for (let i = 0; i < 4; i++) {
        const y = -30 + i * 14;
        ctx.beginPath(); ctx.ellipse(-9, y, 6, 11, -0.6, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(9, y, 6, 11, 0.6, 0, Math.PI * 2); ctx.fill();
      }
      ctx.beginPath(); ctx.ellipse(0, -40, 5, 10, 0, 0, Math.PI * 2); ctx.fill();
      break;
    case 'ore': // faceted gem/rock
      ctx.beginPath(); ctx.moveTo(-34, -4); ctx.lineTo(-16, -30); ctx.lineTo(16, -30); ctx.lineTo(34, -4); ctx.lineTo(0, 36); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 0.45; ctx.fillStyle = '#000';
      ctx.beginPath(); ctx.moveTo(-34, -4); ctx.lineTo(34, -4); ctx.lineTo(0, 36); ctx.closePath(); ctx.fill();
      break;
    case 'paper': // rolled scroll
      roundRect(ctx, -26, -32, 52, 64, 6); ctx.fill();
      ctx.beginPath(); ctx.ellipse(0, -32, 30, 8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(0, 32, 30, 8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.45; ctx.fillStyle = '#000';
      for (let i = 0; i < 4; i++) ctx.fillRect(-16, -16 + i * 10, 32 - (i % 2) * 10, 4);
      break;
    case 'cloth': // folded bolt of cloth
      ctx.beginPath(); ctx.moveTo(-36, -18); ctx.lineTo(20, -30); ctx.lineTo(36, -14); ctx.lineTo(-20, -2); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-36, 4); ctx.lineTo(20, -8); ctx.lineTo(36, 8); ctx.lineTo(-20, 20); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 0.6;
      ctx.beginPath(); ctx.moveTo(-36, 26); ctx.lineTo(20, 14); ctx.lineTo(36, 30); ctx.lineTo(-20, 42); ctx.closePath(); ctx.fill();
      break;
    case 'coin': // stamped coin
      ctx.beginPath(); ctx.arc(0, 0, 34, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.45; ctx.fillStyle = '#000';
      ctx.beginPath(); ctx.arc(0, 0, 24, 0, Math.PI * 2); ctx.lineWidth = 5; ctx.strokeStyle = '#000'; ctx.stroke();
      star(ctx, 0, 0, 14, 6, 5); ctx.fill();
      break;
    case 'generic':
      ctx.font = 'bold 64px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('?', 0, 4);
      break;
  }
  ctx.restore();
}

export function drawDevIcon(ctx: CanvasRenderingContext2D, t: DevCardType, cx: number, cy: number, s: number, ink = '#fff') {
  ctx.save(); ctx.translate(cx, cy); ctx.scale(s / 100, s / 100); ctx.fillStyle = ink; ctx.strokeStyle = ink; ctx.lineWidth = 7; ctx.lineJoin = 'round';
  switch (t) {
    case 'knight': ctx.beginPath(); ctx.moveTo(0, -40); ctx.lineTo(32, -28); ctx.quadraticCurveTo(30, 20, 0, 42); ctx.quadraticCurveTo(-30, 20, -32, -28); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 0.4; ctx.fillStyle = '#000'; ctx.fillRect(-4, -26, 8, 52); ctx.fillRect(-20, -8, 40, 8); break;
    case 'vp': star(ctx, 0, 0, 40, 17, 5); ctx.fill(); break;
    case 'roadBuilding': ctx.rotate(-0.5); roundRect(ctx, -40, -22, 80, 14, 4); ctx.fill(); roundRect(ctx, -40, 8, 80, 14, 4); ctx.fill(); break;
    case 'yearOfPlenty': for (let i = 0; i < 2; i++) { star(ctx, -16 + i * 32, i ? 10 : -10, 22, 9, 4); ctx.fill(); } break;
    case 'monopoly': ctx.beginPath(); ctx.moveTo(-36, 24); ctx.lineTo(-36, -18); ctx.lineTo(-18, 2); ctx.lineTo(0, -30); ctx.lineTo(18, 2); ctx.lineTo(36, -18); ctx.lineTo(36, 24); ctx.closePath(); ctx.fill(); break;
  }
  ctx.restore();
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, R: number, r: number, n: number) {
  ctx.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2;
    const rr = i % 2 ? r : R;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
}
export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

const cache = new Map<string, string>();
export function resourceIconURL(res: Card | 'generic', size = 64, ink = '#fff'): string {
  const key = `${res}|${size}|${ink}`;
  let url = cache.get(key);
  if (!url) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    drawResourceIcon(c.getContext('2d')!, res, size / 2, size / 2, size * 0.9, ink);
    url = c.toDataURL(); cache.set(key, url);
  }
  return url;
}
export function devIconURL(t: DevCardType, size = 64, ink = '#fff'): string {
  const key = `dev|${t}|${size}|${ink}`;
  let url = cache.get(key);
  if (!url) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    drawDevIcon(c.getContext('2d')!, t, size / 2, size / 2, size * 0.9, ink);
    url = c.toDataURL(); cache.set(key, url);
  }
  return url;
}
