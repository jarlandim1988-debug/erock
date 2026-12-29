import { describe, expect, test } from 'vitest';
import { frameShot, type CameraShot, type Viewport } from '../../src/client/render/framing.ts';

const shot = (over: Partial<CameraShot> = {}): CameraShot => ({
  x: 12, y: 7, width: 24, depth: 14, yaw: 0, pitch: 52, headroom: 1.6, ...over,
});
const view = (over: Partial<Viewport> = {}): Viewport => ({
  width: 1280, height: 720, left: 0, right: 0, top: 0, bottom: 0, ...over,
});

/** Projeta um ponto do mundo com a câmera calculada e devolve pixels. */
function project(s: CameraShot, v: Viewport, p: { x: number; y: number; z: number }) {
  const cam = frameShot(s, v, 36);
  const rel = [p.x - cam.position[0], p.z - cam.position[1], p.y - cam.position[2]] as const;
  const dot = (a: readonly number[], b: readonly number[]) => a.reduce((sum, n, i) => sum + n * (b[i] as number), 0);
  const depth = dot(rel, cam.forward);
  const tan = Math.tan((36 / 2) * (Math.PI / 180));
  const px = (dot(rel, cam.right) / depth / tan) * (v.height / 2);
  const py = (dot(rel, cam.up) / depth / tan) * (v.height / 2);
  return { x: v.width / 2 + px + cam.shiftX, y: v.height / 2 - py + cam.shiftY };
}

const corners = (s: CameraShot) =>
  [-1, 1].flatMap((sx) => [-1, 1].flatMap((sy) => [0, s.headroom].map((z) => ({ x: s.x + (sx * s.width) / 2, y: s.y + (sy * s.depth) / 2, z }))));

describe('enquadramento da câmera', () => {
  test.each([
    ['tela larga', view()],
    ['celular deitado', view({ width: 800, height: 360 })],
    ['celular em pé', view({ width: 390, height: 844 })],
    ['com painel à esquerda', view({ left: 420 })],
    ['com menu embaixo', view({ width: 390, height: 844, bottom: 460, top: 60 })],
  ])('a arena inteira cabe na área livre: %s', (_name, v) => {
    const s = shot();
    for (const corner of corners(s)) {
      const at = project(s, v, corner);
      expect(at.x).toBeGreaterThanOrEqual(v.left - 1);
      expect(at.x).toBeLessThanOrEqual(v.width - v.right + 1);
      expect(at.y).toBeGreaterThanOrEqual(v.top - 1);
      expect(at.y).toBeLessThanOrEqual(v.height - v.bottom + 1);
    }
  });

  test('não desperdiça tela: encosta em pelo menos um dos lados', () => {
    const v = view();
    const points = corners(shot()).map((c) => project(shot(), v, c));
    const width = Math.max(...points.map((p) => p.x)) - Math.min(...points.map((p) => p.x));
    const height = Math.max(...points.map((p) => p.y)) - Math.min(...points.map((p) => p.y));
    expect(Math.max(width / v.width, height / v.height)).toBeGreaterThan(0.93);
  });

  test('girar a câmera 90 graus põe o eixo x "para dentro" da tela (corrida)', () => {
    const s = shot({ yaw: Math.PI / 2, width: 14, depth: 24 });
    const near = project({ ...s }, view(), { x: s.x - 5, y: s.y, z: 0 });
    const far = project({ ...s }, view(), { x: s.x + 5, y: s.y, z: 0 });
    expect(far.y).toBeLessThan(near.y - 40);
    expect(Math.abs(far.x - near.x)).toBeLessThan(2);
  });
});
