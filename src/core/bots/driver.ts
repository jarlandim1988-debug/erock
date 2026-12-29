import { lerp, normalize, type Vec } from '../lib/math.ts';
import type { Rng } from '../lib/rng.ts';
import type { BotMind, Intent } from '../minigame/minigame.ts';
import type { Round } from '../minigame/round.ts';
import type { Player } from '../sim/world.ts';

interface Bot {
  mind: BotMind;
  /** Tempo até a próxima decisão: é o "tempo de reação". */
  wait: number;
  /** Último lugar firme em que pisou: para onde voltar se for arremessado. */
  home: Vec | null;
}

/**
 * Controla os jogadores sem gente por trás. Bots usam o mesmo PlayerInput que
 * uma pessoa, então nunca têm um poder que o jogador não tem.
 */
export class BotDriver {
  private readonly bots = new Map<string, Bot>();
  private readonly rng: Rng;

  constructor(ids: readonly string[], rng: Rng) {
    this.rng = rng;
    for (const id of ids) this.add(id);
  }

  /** Assume um jogador (também usado enquanto alguém está sem conexão). */
  add(id: string): void {
    if (this.bots.has(id)) return;
    const mind: BotMind = { rng: this.rng, skill: this.rng.range(0.3, 0.95), memory: {} };
    this.bots.set(id, { mind, wait: this.rng.range(0, 0.3), home: null });
  }

  /** Devolve o jogador para quem voltou. */
  remove(id: string): void {
    this.bots.delete(id);
  }

  step(round: Round, dt: number): void {
    for (const [id, bot] of this.bots) {
      const me = round.world.find(id);
      if (!me || me.status !== 'active') continue;
      if (me.footing) bot.home = me.footing;
      bot.wait -= dt;
      if (bot.wait > 0) continue;
      bot.wait = lerp(0.26, 0.09, bot.mind.skill) * this.rng.range(0.8, 1.2);
      const intent = this.rescue(round, me, bot) ?? round.game.think(me, bot.mind);
      me.input = { x: intent.x, y: intent.y, press: me.input.press + (intent.dash ? 1 : 0) };
    }
  }

  /** Voando sobre o vazio: tenta voltar investindo no ar. Vale para qualquer minigame. */
  private rescue(round: Round, me: Player, bot: Bot): Intent | null {
    if (me.footing || !bot.home || round.game.surfaceAt(me.x, me.y)) return null;
    const back = normalize(bot.home.x - me.x, bot.home.y - me.y);
    return { ...back, dash: me.stun === 0 && me.cooldown === 0 && this.rng.chance(0.25 + bot.mind.skill * 0.6) };
  }
}
