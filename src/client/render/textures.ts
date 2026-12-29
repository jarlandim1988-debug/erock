import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';

/** Textura desenhada em canvas: nenhum arquivo de imagem para baixar. */
export function paintTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  repeat?: readonly [number, number],
): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d') as CanvasRenderingContext2D, width, height);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  if (repeat) {
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.repeat.set(...repeat);
  }
  return texture;
}

export const DISPLAY_FONT = '"Bagel Fat One", "Arial Rounded MT Bold", sans-serif';
