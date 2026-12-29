/**
 * Enquadramento: dado um pedaço do mundo e a área livre da tela, acha a câmera
 * que mostra tudo ocupando o máximo possível. Só matemática (testada sem WebGL).
 */

export interface CameraShot {
  /** Centro do que interessa, em coordenadas da simulação. */
  x: number;
  y: number;
  /** Tamanho visto pela câmera: `width` é a largura na tela; `depth`, para dentro dela. */
  width: number;
  depth: number;
  /** Altura do que está em cena, para não cortar cabeças. */
  headroom: number;
  /** 0 = "para cima" na tela é -y. PI/2 = "para cima" é +x (corrida). */
  yaw: number;
  /** Graus acima do horizonte: 90 = de cima, 0 = de frente. */
  pitch: number;
}

/** Tela em pixels e as faixas ocupadas pela interface. */
export interface Viewport {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export type Vec3 = readonly [number, number, number];

export interface FramedCamera {
  /** Coordenadas do Three.js: (x, altura, y da simulação). */
  position: Vec3;
  forward: Vec3;
  right: Vec3;
  up: Vec3;
  /** Deslocamento da imagem, em pixels, para centralizar na área livre. */
  shiftX: number;
  shiftY: number;
}

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Respiro entre a arena e a borda da área livre. */
const MARGIN = 0.97;

export function frameShot(shot: CameraShot, view: Viewport, fov: number): FramedCamera {
  const pitch = (shot.pitch * Math.PI) / 180;
  // Direção "para dentro da tela" no chão, em coordenadas do Three.js.
  const into: Vec3 = [Math.sin(shot.yaw), 0, -Math.cos(shot.yaw)];
  const right: Vec3 = [Math.cos(shot.yaw), 0, Math.sin(shot.yaw)];
  const forward: Vec3 = [into[0] * Math.cos(pitch), -Math.sin(pitch), into[2] * Math.cos(pitch)];
  const up: Vec3 = [into[0] * Math.sin(pitch), Math.cos(pitch), into[2] * Math.sin(pitch)];

  const freeWidth = Math.max(80, view.width - view.left - view.right);
  const freeHeight = Math.max(80, view.height - view.top - view.bottom);
  const tan = Math.tan((fov * Math.PI) / 360);
  const tanY = ((tan * freeHeight) / view.height) * MARGIN;
  const tanX = ((tan * freeWidth) / view.height) * MARGIN;

  const corners: Vec3[] = [];
  for (const side of [-0.5, 0.5]) {
    for (const deep of [-0.5, 0.5]) {
      for (const z of [0, shot.headroom]) {
        const a = side * shot.width;
        const b = deep * shot.depth;
        corners.push([right[0] * a + into[0] * b, z, right[2] * a + into[2] * b]);
      }
    }
  }

  // Alterna entre achar a distância e centralizar na vertical: a perspectiva
  // faz o lado de cá parecer maior, então o centro geométrico fica fora do meio.
  let lift = 0;
  let distance = 1;
  for (let i = 0; i < 8; i++) {
    distance = 0.1;
    for (const c of corners) {
      const depth = dot(c, forward);
      distance = Math.max(distance, Math.abs(dot(c, right)) / tanX - depth, Math.abs(dot(c, up) - lift) / tanY - depth);
    }
    let top = -Infinity;
    let bottom = Infinity;
    for (const c of corners) {
      const slope = (dot(c, up) - lift) / (distance + dot(c, forward));
      top = Math.max(top, slope);
      bottom = Math.min(bottom, slope);
    }
    lift += ((top + bottom) / 2) * distance * 0.8;
  }
  // A última centralização mexeu no limite: garante a distância outra vez.
  for (const c of corners) {
    const depth = dot(c, forward);
    distance = Math.max(distance, Math.abs(dot(c, up) - lift) / tanY - depth);
  }

  return {
    position: [
      shot.x - forward[0] * distance + up[0] * lift,
      -forward[1] * distance + up[1] * lift,
      shot.y - forward[2] * distance + up[2] * lift,
    ],
    forward,
    right,
    up,
    shiftX: (view.left - view.right) / 2,
    shiftY: (view.top - view.bottom) / 2,
  };
}

/** Converte o direcional (x para a direita, y para baixo, na tela) para o mundo. */
export function screenToWorld(x: number, y: number, yaw: number): { x: number; y: number } {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}
