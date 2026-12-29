import { CanvasTexture, SRGBColorSpace } from 'three';
import { INK } from './palette.ts';

/** Expressões. A ordem é a das colunas na textura. */
export const MOODS = ['ok', 'blink', 'ouch', 'joy', 'scared'] as const;
export type Mood = (typeof MOODS)[number];

/** Um estilo de rosto por tipo de cara. */
export type FaceStyle = 'comum' | 'claro' | 'focinho' | 'sonolento' | 'bico' | 'felino' | 'et';

const CELL = 192;

type Ctx = CanvasRenderingContext2D;

const atlases = new Map<FaceStyle, CanvasTexture>();

/** Textura com as cinco expressões lado a lado; criada uma vez por estilo. */
export function faceAtlas(style: FaceStyle): CanvasTexture {
  const ready = atlases.get(style);
  if (ready) return ready;
  const canvas = document.createElement('canvas');
  canvas.width = CELL * MOODS.length;
  canvas.height = CELL;
  const ctx = canvas.getContext('2d') as Ctx;
  MOODS.forEach((mood, i) => {
    ctx.save();
    ctx.translate((i + 0.5) * CELL, CELL / 2);
    ctx.scale(CELL / 2, CELL / 2); // daqui em diante o rosto vai de -1 a 1
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    DRAW[style](ctx, mood);
    ctx.restore();
  });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  atlases.set(style, texture);
  return texture;
}

function oval(ctx: Ctx, x: number, y: number, rx: number, ry: number, color: string, tilt = 0): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, tilt, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function line(ctx: Ctx, width: number, color: string, points: readonly (readonly [number, number])[]): void {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
}

interface EyeOptions {
  x: number;
  y: number;
  size: number;
  color: string;
  glint: string;
}

/** Um par de olhos comum a quase todos: cada expressão muda só o traço. */
function eyes(ctx: Ctx, mood: Mood, { x, y, size, color, glint }: EyeOptions): void {
  for (const side of [-1, 1]) {
    const ex = side * x;
    if (mood === 'ouch') {
      line(ctx, size * 0.5, color, [[ex + side * size, y - size], [ex - side * size * 0.6, y], [ex + side * size, y + size]]);
    } else if (mood === 'joy') {
      ctx.beginPath();
      ctx.arc(ex, y + size * 0.5, size * 1.1, Math.PI * 1.08, Math.PI * 1.92);
      ctx.lineWidth = size * 0.55;
      ctx.strokeStyle = color;
      ctx.stroke();
    } else if (mood === 'blink') {
      line(ctx, size * 0.5, color, [[ex - size, y], [ex + size, y]]);
    } else if (mood === 'scared') {
      oval(ctx, ex, y, size * 1.6, size * 1.95, '#ffffff');
      oval(ctx, ex, y, size * 0.6, size * 0.75, INK);
    } else {
      oval(ctx, ex, y, size, size * 1.5, color);
      oval(ctx, ex - size * 0.3, y - size * 0.6, size * 0.36, size * 0.42, glint);
    }
  }
}

function mouth(ctx: Ctx, mood: Mood, y: number, color: string): void {
  if (mood === 'joy') {
    ctx.beginPath();
    ctx.arc(0, y - 0.06, 0.24, 0, Math.PI);
    ctx.closePath();
    ctx.fillStyle = '#b3123a';
    ctx.fill();
    ctx.lineWidth = 0.07;
    ctx.strokeStyle = color;
    ctx.stroke();
  } else if (mood === 'ouch' || mood === 'scared') {
    oval(ctx, 0, y + 0.04, 0.12, 0.16, '#5b1030');
  } else {
    ctx.beginPath();
    ctx.arc(0, y - 0.1, 0.19, Math.PI * 0.15, Math.PI * 0.85);
    ctx.lineWidth = 0.075;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
}

const cheeks = (ctx: Ctx, color: string): void => {
  oval(ctx, -0.66, 0.18, 0.17, 0.1, color);
  oval(ctx, 0.66, 0.18, 0.17, 0.1, color);
};

const DRAW: Record<FaceStyle, (ctx: Ctx, mood: Mood) => void> = {
  comum: (ctx, mood) => {
    cheeks(ctx, 'rgba(242, 56, 90, .35)');
    eyes(ctx, mood, { x: 0.38, y: -0.12, size: 0.16, color: INK, glint: '#fff' });
    mouth(ctx, mood, 0.32, INK);
  },
  claro: (ctx, mood) => {
    eyes(ctx, mood, { x: 0.38, y: -0.12, size: 0.17, color: '#fff7ea', glint: INK });
    mouth(ctx, mood, 0.32, '#fff7ea');
  },
  focinho: (ctx, mood) => eyes(ctx, mood, { x: 0.46, y: -0.1, size: 0.17, color: INK, glint: '#fff' }),
  sonolento: (ctx, mood) => {
    if (mood === 'ok' || mood === 'blink') {
      // Pálpebra a meio mastro: a calma é a marca registrada.
      for (const side of [-1, 1]) {
        if (mood === 'ok') oval(ctx, side * 0.5, 0, 0.15, 0.13, INK);
        line(ctx, 0.09, INK, [[side * 0.5 - 0.22, -0.08], [side * 0.5 + 0.22, -0.08]]);
      }
    } else eyes(ctx, mood, { x: 0.5, y: -0.04, size: 0.15, color: INK, glint: '#fff' });
  },
  bico: (ctx, mood) => {
    for (const side of [-1, 1]) oval(ctx, side * 0.46, -0.1, 0.32, 0.34, '#2b9fe9');
    eyes(ctx, mood === 'scared' ? 'ok' : mood, { x: 0.46, y: -0.1, size: 0.15, color: INK, glint: '#fff' });
  },
  felino: (ctx, mood) => {
    if (mood === 'ok') {
      for (const side of [-1, 1]) {
        oval(ctx, side * 0.44, -0.1, 0.24, 0.2, '#e9f7a8', side * 0.3);
        oval(ctx, side * 0.44, -0.1, 0.08, 0.18, INK);
        line(ctx, 0.08, INK, [[side * 0.18, -0.2], [side * 0.7, -0.34]]);
      }
    } else eyes(ctx, mood, { x: 0.44, y: -0.1, size: 0.16, color: INK, glint: '#fff' });
  },
  et: (ctx, mood) => {
    const open = mood === 'ouch' || mood === 'blink' ? 0.07 : mood === 'joy' ? 0.2 : mood === 'scared' ? 0.44 : 0.34;
    for (const side of [-1, 1]) {
      oval(ctx, side * 0.44, -0.04, 0.34, open + 0.05, INK, side * -0.4);
      oval(ctx, side * 0.44, -0.04, 0.29, open, '#ff3b2f', side * -0.4);
      if (open > 0.15) oval(ctx, side * 0.44 - 0.1, -0.14, 0.09, 0.08, '#ffe1d2');
    }
    mouth(ctx, mood === 'joy' ? 'ok' : mood, 0.56, INK);
  },
};
