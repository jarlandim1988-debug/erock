import { BotDriver } from '../../core/bots/driver.ts';
import { Rng } from '../../core/lib/rng.ts';
import type { MinigameDef } from '../../core/minigame/minigame.ts';
import { Round } from '../../core/minigame/round.ts';
import type { Loadout } from '../../core/room/protocol.ts';
import { TICK } from '../../core/sim/tuning.ts';
import { randomLoadout } from '../../meta/catalog.ts';
import { GameScene, type CastMember } from '../render/game-scene.ts';
import type { QualityLevel } from '../render/stage.ts';

/**
 * Uma rodada só de bots para assistir: fundo da tela inicial e prévias do
 * tutorial. É o jogo de verdade rodando, não um vídeo.
 */
export class Demo {
  readonly scene: GameScene;
  private readonly round: Round;
  private readonly bots: BotDriver;
  private pending = 0;
  /** Tempo desde o fim da rodada. */
  private afterglow = 0;

  constructor(def: MinigameDef, hero: Loadout, quality: QualityLevel, crop = 1, players = 6) {
    const rng = new Rng(Math.floor(Math.random() * 2 ** 31));
    const cast: CastMember[] = Array.from({ length: players }, (_, i) => ({
      id: `d${i}`, name: '', color: i, loadout: i === 0 ? hero : randomLoadout(rng),
    }));
    const ids = cast.map((c) => c.id);
    this.round = new Round(def, ids, rng.int(1, 2 ** 31));
    this.bots = new BotDriver(ids, rng);
    this.scene = new GameScene({ minigame: def.id, layout: this.round.game.layout(), cast, mine: ['d0'], quality, bare: true, crop });
    this.scene.present(this.round.snapshot());
  }

  /** Acabou, e já deu tempo de ver quem ganhou. */
  get finished(): boolean {
    return this.afterglow > 2.2;
  }

  frame(dt: number): void {
    this.pending = Math.min(this.pending + dt, TICK * 6);
    while (this.pending >= TICK) {
      this.pending -= TICK;
      if (!this.round.finished) this.bots.step(this.round, TICK);
      this.round.step(TICK);
    }
    for (const event of this.round.world.drainEvents()) this.scene.play(event);
    if (this.round.finished) {
      if (this.afterglow === 0) this.scene.celebrate(this.round.ranking()[0] ?? []);
      this.afterglow += dt;
    }
    this.scene.present(this.round.snapshot());
  }
}
