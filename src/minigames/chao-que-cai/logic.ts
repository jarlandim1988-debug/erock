import { feelsLikeShoving, findShove, leapDirection, steer, wobble, type Danger } from '../../core/bots/steering.ts';
import { TAU, clamp01, lerp, normalize, type Vec } from '../../core/lib/math.ts';
import { Minigame, type Arena, type BotMind, type Intent, type MinigameDef } from '../../core/minigame/minigame.ts';
import { TUNING } from '../../core/sim/tuning.ts';
import { SOLID, type Surface } from '../../core/sim/types.ts';
import type { Player, World } from '../../core/sim/world.ts';

/** '#' inteiro, 'x' rachando, '.' buraco. */
export type TileMark = '#' | 'x' | '.';

export interface ChaoState {
  /**
   * Um caractere por ladrilho, linha a linha:
   *   '#' inteiro      '.' buraco
   *   'a' a 'z' rachando: quanto mais perto do 'a', mais perto de cair
   *   'A' a 'E' buraco prestes a voltar: quanto mais perto do 'A', antes
   */
  tiles: string;
}

/** Cada letra vale este tempo, em segundos. */
const LETTER = 0.06;
const RETURN_NOTICE = 5 * LETTER;
const encode = (first: 'a' | 'A', left: number): string =>
  String.fromCharCode(first.charCodeAt(0) + Math.min(25, Math.max(0, Math.floor(left / LETTER))));
const decode = (letter: string): number => ((letter.charCodeAt(0) & 31) - 0.5) * LETTER;

/** Em que situação está o ladrilho descrito por um caractere do estado. */
export const tileMark = (letter = '.'): TileMark => (letter === '#' ? '#' : letter >= 'a' ? 'x' : '.');

export interface ChaoLayout {
  cols: number;
  rows: number;
  size: number;
}

interface Tile {
  mark: TileMark;
  /** Rachando: tempo até cair. Buraco: tempo até voltar. */
  timer: number;
}

const SIZE = 1.7;
/** Respiro depois do VALENDO em que nada racha. */
const GRACE = 1.05;
/** A partir daqui nenhum ladrilho volta e outros caem sozinhos. */
const COLLAPSE_AT = 26;

/** Tabuleiro por número de jogadores: [até quantos, colunas, linhas]. */
const BOARDS: readonly (readonly [number, number, number])[] = [
  [3, 10, 6],
  [5, 12, 8],
  [Infinity, 15, 9],
];

/** Pisou, rachou, caiu. Não dá para ficar parado, e o vizinho quer o seu lugar. */
class ChaoQueCai extends Minigame<ChaoState, ChaoLayout> {
  readonly arena: Arena;
  private readonly cols: number;
  private readonly rows: number;
  private readonly tiles: Tile[];
  private nextQuake: number;
  private nextRandomCrack = COLLAPSE_AT + 1;
  private collapsing = false;

  constructor(world: World, playerCount: number) {
    super(world);
    const board = BOARDS.find(([upTo]) => playerCount <= upTo) as readonly [number, number, number];
    this.cols = board[1];
    this.rows = board[2];
    this.arena = { width: this.cols * SIZE, height: this.rows * SIZE, walls: false };
    this.tiles = Array.from({ length: this.cols * this.rows }, () => ({ mark: '#', timer: 0 }));
    this.nextQuake = world.rng.range(6, 9);
  }

  spawn(index: number, total: number): Vec {
    const angle = (index / total) * TAU - Math.PI / 2;
    const { width, height } = this.arena;
    return { x: width / 2 + Math.cos(angle) * width * 0.36, y: height / 2 + Math.sin(angle) * height * 0.34 };
  }

  surfaceAt(x: number, y: number): Surface | null {
    const tile = this.tileAt(x, y);
    return tile && tile.mark !== '.' ? SOLID : null;
  }

  update(dt: number): void {
    const now = this.world.time;
    this.world.mods.knock = lerp(0.8, 1.35, clamp01(now / 35));
    this.coast(dt);
    if (now < COLLAPSE_AT) this.maybeQuake(now);
    else this.collapse(now);
  }

  /** O que se sabe de antemão: pisou, racha; rachou, cai na hora marcada. */
  override coast(dt: number): void {
    const now = this.world.time;
    const delay = lerp(0.62, 0.42, clamp01(now / 30));
    if (now > GRACE) for (const p of this.world.active()) if (p.footing) this.crackUnder(p, delay);
    this.tiles.forEach((tile, i) => this.advance(tile, i, dt, now));
  }

  override restore({ tiles }: ChaoState): void {
    this.tiles.forEach((tile, i) => {
      const letter = tiles[i] ?? '.';
      tile.mark = tileMark(letter);
      tile.timer = letter === '.' || letter === '#' ? Infinity : decode(letter);
    });
  }

  state(): ChaoState {
    const returning = this.world.time < COLLAPSE_AT;
    const letter = ({ mark, timer }: Tile): string => {
      if (mark === 'x') return encode('a', timer);
      return mark === '.' && returning && timer < RETURN_NOTICE ? encode('A', timer) : mark;
    };
    return { tiles: this.tiles.map(letter).join('') };
  }

  layout(): ChaoLayout {
    return { cols: this.cols, rows: this.rows, size: SIZE };
  }

  // ------------------------------------------------------------------ regras

  private tileAt(x: number, y: number): Tile | undefined {
    const col = Math.floor(x / SIZE);
    const row = Math.floor(y / SIZE);
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return undefined;
    return this.tiles[row * this.cols + col];
  }

  /**
   * Racha o ladrilho sob o centro do corpo. Se ali já é buraco, a pessoa está se
   * equilibrando na beirada: racha tudo o que ela toca, senão a quina entre
   * quatro ladrilhos vira esconderijo.
   */
  private crackUnder(p: Player, delay: number): void {
    const center = this.tileAt(p.x, p.y);
    if (center && center.mark !== '.') {
      this.crack(center, delay);
      return;
    }
    const reach = TUNING.radius;
    for (const [ox, oy] of [[reach, 0], [-reach, 0], [0, reach], [0, -reach]] as const) {
      const tile = this.tileAt(p.x + ox, p.y + oy);
      if (tile) this.crack(tile, delay);
    }
  }

  private crack(tile: Tile, delay: number): void {
    if (tile.mark !== '#') return;
    tile.mark = 'x';
    tile.timer = delay;
  }

  private advance(tile: Tile, index: number, dt: number, now: number): void {
    if (tile.mark === '#') return;
    tile.timer -= dt;
    if (tile.timer > 0) return;
    const x = ((index % this.cols) + 0.5) * SIZE;
    const y = (Math.floor(index / this.cols) + 0.5) * SIZE;
    if (tile.mark === 'x') {
      tile.mark = '.';
      // Volta cada vez mais devagar, até não voltar mais. Com 8 pessoas são uns 30
      // ladrilhos por segundo: começar alto demais aqui esvazia a arena em 4 s.
      tile.timer = 1.1 + now * 0.12;
      this.world.emit({ k: 'fx', name: 'tile', x, y });
    } else if (now < COLLAPSE_AT && !this.occupied(x, y)) {
      tile.mark = '#';
    }
  }

  /** Tem alguém sobre este ladrilho (ou caindo por ele)? Então ainda não pode voltar. */
  private occupied(x: number, y: number): boolean {
    const reach = SIZE / 2 + TUNING.radius;
    return this.world.standing().some((p) => p.z < 1 && Math.abs(p.x - x) < reach && Math.abs(p.y - y) < reach);
  }

  /** De vez em quando uma linha ou coluna inteira racha em onda. */
  private maybeQuake(now: number): void {
    if (now < this.nextQuake) return;
    const { rng } = this.world;
    this.nextQuake = now + rng.range(6, 9);
    const horizontal = rng.chance(0.5);
    const line = rng.int(0, (horizontal ? this.rows : this.cols) - 1);
    const length = horizontal ? this.cols : this.rows;
    for (let k = 0; k < length; k++) {
      const index = horizontal ? line * this.cols + k : k * this.cols + line;
      this.crack(this.tiles[index] as Tile, 0.9 + k * 0.05);
    }
    this.world.say('TREMOR!');
  }

  /** Reta final: ladrilhos sorteados caem cada vez mais rápido. */
  private collapse(now: number): void {
    if (!this.collapsing) {
      this.collapsing = true;
      this.world.say('AGORA NÃO VOLTA MAIS!');
    }
    while (now >= this.nextRandomCrack) {
      this.nextRandomCrack += 1 / (2 + (now - COLLAPSE_AT) * 0.6);
      const solid = this.tiles.filter((t) => t.mark === '#');
      if (solid.length === 0) return;
      this.crack(this.world.rng.pick(solid), 0.8);
    }
  }

  // -------------------------------------------------------------------- bots

  think(me: Player, mind: BotMind): Intent {
    const danger: Danger = (x, y) => {
      const tile = this.tileAt(x, y);
      if (!tile || tile.mark === '.') return 1;
      return tile.mark === 'x' ? 0.55 + 0.45 * clamp01(1 - tile.timer / 0.5) : 0;
    };
    const want = this.towardSolidGround(me, mind);

    const shove = findShove(this.world, this, me);
    if (shove && feelsLikeShoving(mind, this.world.time, shove.gain)) {
      return { ...wobble(shove.dir, mind), dash: true };
    }
    const dir = steer(me, want, danger);
    const stuck = danger(me.x + dir.x * 0.9, me.y + dir.y * 0.9) > 0.8 || (dir.x === 0 && dir.y === 0);
    if (stuck && me.cooldown === 0) {
      const leap = leapDirection(this, me, want);
      if (leap) return { ...leap, dash: true };
    }
    return { ...wobble(dir, mind, 0.35), dash: false };
  }

  /** Sorteia alguns pontos e segue para o que tem mais chão inteiro em volta. */
  private towardSolidGround(me: Player, mind: BotMind): Vec {
    const { memory, rng } = mind;
    const now = this.world.time;
    if (now > (memory.until ?? 0)) {
      let best = -Infinity;
      for (let i = 0; i < 10; i++) {
        const x = rng.range(SIZE, this.arena.width - SIZE);
        const y = rng.range(SIZE, this.arena.height - SIZE);
        const score = this.solidAround(x, y) - Math.hypot(x - me.x, y - me.y) * 0.35 - this.crowdAround(me, x, y);
        if (score > best) {
          best = score;
          memory.tx = x;
          memory.ty = y;
        }
      }
      memory.until = now + rng.range(0.5, 1.1);
    }
    return normalize((memory.tx ?? me.x) - me.x, (memory.ty ?? me.y) - me.y);
  }

  private solidAround(x: number, y: number): number {
    let count = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (this.tileAt(x + dx * SIZE, y + dy * SIZE)?.mark === '#') count++;
      }
    }
    return count;
  }

  private crowdAround(me: Player, x: number, y: number): number {
    return this.world.active().filter((p) => p !== me && Math.hypot(p.x - x, p.y - y) < 3).length;
  }
}

export const chaoQueCai: MinigameDef = {
  id: 'chao-que-cai',
  name: 'Chão que Cai',
  rule: 'Pisou, caiu! Não pare de correr.',
  hint: 'A investida atravessa buracos de um ladrilho.',
  seconds: 60,
  create: (world, playerCount) => new ChaoQueCai(world, playerCount),
};
