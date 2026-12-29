import { MeshStandardMaterial, type CanvasTexture, type WebGLProgramParametersWithUniforms } from 'three';
import { faceAtlas, type FaceStyle } from './faces.ts';

/**
 * Materiais compartilhados. Vivem o tempo todo: criar material por personagem
 * faria a placa de vídeo recompilar shader no meio da partida.
 */

/** Luz de contorno: destaca a silhueta do personagem contra qualquer cenário. */
function addRim(strength: number) {
  return (shader: WebGLProgramParametersWithUniforms): void => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float rim = pow(1.0 - saturate(dot(normalize(vViewPosition), normal)), 3.0);
       outgoingLight += vec3(1.0, 0.95, 0.86) * rim * ${strength.toFixed(2)};
       #include <opaque_fragment>`,
    );
  };
}

/** Vinil de brinquedo, com a cor vinda dos vértices. */
export const toyMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0 });
toyMaterial.onBeforeCompile = addRim(0.4);
toyMaterial.userData.shared = true;

/** O mesmo vinil para peças de cor única (luvas, pés). */
const solids = new Map<string, MeshStandardMaterial>();
export function solidMaterial(color: string): MeshStandardMaterial {
  let material = solids.get(color);
  if (!material) {
    material = new MeshStandardMaterial({ color, roughness: 0.5, metalness: 0 });
    material.onBeforeCompile = addRim(0.4);
    material.userData.shared = true;
    solids.set(color, material);
  }
  return material;
}

/** Cenário: cor por vértice, mais fosco para não competir com os personagens. */
export const setMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
setMaterial.userData.shared = true;

const faces = new Map<FaceStyle, MeshStandardMaterial>();
export function faceMaterial(style: FaceStyle): MeshStandardMaterial {
  let material = faces.get(style);
  if (!material) {
    material = new MeshStandardMaterial({
      map: faceAtlas(style) as CanvasTexture,
      transparent: true,
      roughness: 0.35,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    material.userData.shared = true;
    faces.set(style, material);
  }
  return material;
}
