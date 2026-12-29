import { Group, Mesh, type BufferGeometry, type Material, type Object3D } from 'three';
import type { Vec } from '../../core/lib/math.ts';
import type { PlayerSnap } from '../../core/minigame/round.ts';
import type { GameEvent } from '../../core/sim/types.ts';
import type { SfxName } from '../audio/sfx.ts';
import type { Effects } from './effects.ts';
import type { CameraShot } from './framing.ts';
import type { SkyLook } from './sky.ts';

/** Altura do nome sobre o personagem. Quem desenha algo junto dele (ex.: vidas) usa a mesma. */
export const LABEL_HEIGHT = 2.1;

/** O que a view recebe pronto. */
export interface ArenaKit {
  fx: Effects;
  /** Toca um som. Em prévias mudas não faz nada. */
  sound: (name: SfxName, volume?: number) => void;
}

/** Contexto de um quadro. */
export interface ViewFrame {
  dt: number;
  /** Relógio da tela, em segundos (anima enfeites mesmo com o jogo parado). */
  clock: number;
  /** Segundos de rodada, vindos da simulação. */
  time: number;
  players: readonly PlayerSnap[];
}

/**
 * O lado visual de um minigame.
 *
 * Recebe o `layout` (uma vez) e o `state` (a cada quadro, já interpolado) que a
 * lógica do minigame publica e cuida só do cenário. Jogadores, etiquetas, céu,
 * sombras e impactos comuns já são desenhados pela GameScene.
 */
export abstract class ArenaView<State = unknown, Layout = unknown> {
  /** Tudo que for adicionado aqui some sozinho no fim da rodada. */
  readonly root = new Group();
  protected readonly fx: Effects;
  protected readonly sound: ArenaKit['sound'];
  protected readonly layout: Layout;

  constructor(kit: ArenaKit, layout: Layout) {
    this.fx = kit.fx;
    this.sound = kit.sound;
    this.layout = layout;
  }

  /** Céu e luz deste minigame. */
  abstract readonly look: SkyLook;

  /** Enquadramento ideal. `focus` é o jogador desta tela (ou o líder, para quem assiste). */
  abstract shot(focus: Vec | null): CameraShot;

  /** Atualiza o cenário. */
  abstract update(state: State, frame: ViewFrame): void;

  /** Reação a um acontecimento (opcional): partículas, tremor do próprio cenário... */
  onEvent(_event: GameEvent): void {}

  /** Altura visual do chão sob um ponto, para sombras e anéis (0 na maioria). */
  floorAt(_x: number, _y: number): number {
    return 0;
  }

  /** Cor extra na luz: devolve [cor, intensidade] ou null. */
  mood(): readonly [string, number] | null {
    return null;
  }

  protected mesh(geometry: BufferGeometry, material: Material, options: { cast?: boolean; receive?: boolean } = {}): Mesh {
    const mesh = new Mesh(geometry, material);
    mesh.castShadow = options.cast ?? true;
    mesh.receiveShadow = options.receive ?? true;
    this.root.add(mesh);
    return mesh;
  }

  dispose(): void {
    disposeTree(this.root);
  }
}

/** Libera a memória de vídeo de uma árvore de objetos (menos o que é compartilhado). */
export function disposeTree(root: Object3D): void {
  root.traverse((node) => {
    const mesh = node as Partial<Mesh>;
    if (mesh.geometry && !mesh.geometry.userData.shared) mesh.geometry.dispose();
    const list = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const material of list) {
      if (material.userData.shared) continue;
      const { map } = material as { map?: { dispose(): void } | null };
      map?.dispose();
      material.dispose();
    }
  });
}
