import { DirectionalLight, HemisphereLight, PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import type { Loadout } from '../../core/room/protocol.ts';
import { DEFAULT_LOADOUT, type CosmeticItem } from '../../meta/catalog.ts';
import { bodyModel } from './characters.ts';
import { Effects } from './effects.ts';
import { CharacterRig, standing } from './rig.ts';

const SIZE = 168;
/** Tempo máximo por quadro gasto em retratos, para a tela não engasgar. */
const BUDGET_MS = 7;

interface Job {
  key: string;
  render: () => string;
}

/**
 * Miniaturas dos personagens e itens, fotografadas do próprio modelo 3D.
 * São feitas aos poucos e guardadas: cada combinação é fotografada uma vez.
 */
export class Portraits {
  private renderer: WebGLRenderer | null = null;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(26, 1, 0.1, 50);
  private readonly done = new Map<string, string>();
  private readonly waiting = new Map<string, HTMLImageElement[]>();
  private queue: Job[] = [];

  constructor() {
    const sun = new DirectionalLight('#fff0d0', 3);
    sun.position.set(-3, 6, 5);
    this.scene.add(sun, new HemisphereLight('#e2f1ff', '#e8b070', 1.5));
  }

  /** Imagem de um personagem vestido. */
  of(loadout: Loadout, alt = ''): HTMLImageElement {
    return this.request(`${loadout.body}|${loadout.hat}`, alt, () => this.shoot(loadout, 'busto'));
  }

  /** Imagem de um item da loja, no contexto em que ele aparece. */
  item(item: CosmeticItem, body: string): HTMLImageElement {
    if (item.slot === 'body') return this.of({ ...DEFAULT_LOADOUT, body: item.id }, item.name);
    if (item.slot === 'hat') return this.request(`hat:${item.id}|${body}`, item.name, () => this.shoot({ ...DEFAULT_LOADOUT, body, hat: item.id }, 'chapéu'));
    return this.request(`trail:${item.id}|${body}`, item.name, () => this.shoot({ body, hat: 'sem-chapeu', trail: item.id }, 'rastro'));
  }

  /** Chamado uma vez por quadro: faz o que couber no orçamento. */
  work(): void {
    const start = performance.now();
    while (this.queue.length > 0 && performance.now() - start < BUDGET_MS) {
      const job = this.queue.shift() as Job;
      const url = job.render();
      this.done.set(job.key, url);
      for (const img of this.waiting.get(job.key) ?? []) img.src = url;
      this.waiting.delete(job.key);
    }
  }

  private request(key: string, alt: string, render: () => string): HTMLImageElement {
    const img = document.createElement('img');
    img.alt = alt;
    img.draggable = false;
    const ready = this.done.get(key);
    if (ready) {
      img.src = ready;
      return img;
    }
    const others = this.waiting.get(key);
    if (others) others.push(img);
    else {
      this.waiting.set(key, [img]);
      this.queue.push({ key, render });
    }
    return img;
  }

  private shoot(loadout: Loadout, framing: 'busto' | 'chapéu' | 'rastro'): string {
    this.renderer ??= this.createRenderer();
    const rig = new CharacterRig(loadout, '#fffaf0');
    const running = framing === 'rastro';
    const pose = { ...standing(0, 0, running ? 0.45 : 1.25), speed: running ? 6 : 0, action: running ? ('run' as const) : ('idle' as const) };
    let fx: Effects | null = null;
    if (running) {
      fx = new Effects(1);
      this.scene.add(fx.root);
      for (let i = 0; i < 44; i++) {
        if (i % 2 === 0) fx.trail(loadout.trail, -2.5 + (i / 44) * 2, -0.7 + (i / 44) * 0.5, 0.15, i / 60);
        fx.update(1 / 60);
      }
    }
    for (let i = 0; i < 20; i++) rig.update(pose, 1 / 60);
    this.scene.add(rig.root);

    const { crown } = bodyModel(loadout.body);
    const target = framing === 'chapéu' ? crown.y + 0.02 : 0.82;
    const distance = framing === 'chapéu' ? 4.3 : running ? 6.2 : 4.9;
    this.camera.position.set(running ? -0.5 : 0, target + distance * 0.3, distance);
    this.camera.lookAt(running ? -0.5 : 0, target, 0);
    this.renderer.render(this.scene, this.camera);
    const url = this.renderer.domElement.toDataURL('image/png');

    this.scene.remove(rig.root);
    if (fx) {
      this.scene.remove(fx.root);
      fx.dispose();
    }
    return url;
  }

  private createRenderer(): WebGLRenderer {
    const renderer = new WebGLRenderer({ alpha: true, antialias: true });
    renderer.setSize(SIZE, SIZE, false);
    return renderer;
  }
}
