import { Sprite, SpriteMaterial, type CanvasTexture } from 'three';
import { INK } from './palette.ts';
import { DISPLAY_FONT, paintTexture } from './textures.ts';

const cache = new Map<string, CanvasTexture>();

/** Texto com contorno grosso, virado sempre para a câmera. */
export function textSprite(text: string, color: string, height: number): Sprite {
  const key = `${text}|${color}`;
  let texture = cache.get(key);
  if (!texture) {
    const size = 72;
    const probe = document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D;
    probe.font = `${size}px ${DISPLAY_FONT}`;
    const width = Math.ceil(probe.measureText(text).width + size * 0.6);
    texture = paintTexture(width, Math.round(size * 1.5), (ctx, w, h) => {
      ctx.font = `${size}px ${DISPLAY_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = size * 0.26;
      ctx.strokeStyle = INK;
      ctx.strokeText(text, w / 2, h / 2);
      ctx.fillStyle = color;
      ctx.fillText(text, w / 2, h / 2);
    });
    cache.set(key, texture);
  }
  const material = new SpriteMaterial({ map: texture, transparent: true, depthTest: false, toneMapped: false });
  const sprite = new Sprite(material);
  const { width, height: h } = texture.image as HTMLCanvasElement;
  sprite.scale.set((height * width) / h, height, 1);
  sprite.renderOrder = 10;
  // Ancorado pela base: outra etiqueta pode ficar logo abaixo sem sobrepor.
  sprite.center.set(0.5, 0);
  return sprite;
}
