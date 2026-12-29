import { carry, interpolate } from '../../core/lib/interpolate.ts';
import { angleDelta, approach } from '../../core/lib/math.ts';
import type { MinigameDef } from '../../core/minigame/minigame.ts';
import { Round, type PlayerSnap, type RoundSnapshot } from '../../core/minigame/round.ts';
import { TICK } from '../../core/sim/tuning.ts';
import type { GameEvent, PlayerInput } from '../../core/sim/types.ts';
import { RoomClock } from './room-clock.ts';
import type { Frame } from './snapshot-buffer.ts';

/** Até onde arrisca prever, em segundos. Além disso, o erro incomoda mais do que o atraso. */
const MAX_LEAD = 0.28;
/** Sem notícias por mais que isto além do normal, a tela para em vez de inventar. */
const PATIENCE = 0.15;
/** Velocidade com que uma correção se desfaz (1/s): some em ~0,2 s. */
const SETTLE = 12;
/** Correção maior que isto não é erro de previsão: é teletransporte (renasceu, voltou à sala). */
const TELEPORT = 4;
/** Folga para reconhecer que o servidor confirmou um acontecimento já mostrado. */
const SAME_EVENT = 0.4;

interface Command {
  input: PlayerInput & { n: number };
  /** Instante da sala em que deve passar a valer. */
  at: number;
}

interface Correction {
  /** Cenário: o que a tela mostrava e o que deveria mostrar, na hora da troca. */
  from: unknown;
  to: unknown;
  /** Quanto cada boneco estava fora do lugar. */
  players: Map<string, Pick<PlayerSnap, 'x' | 'y' | 'z' | 'face'>>;
}

/**
 * Esconde a distância até o servidor.
 *
 * O último estado recebido é sempre passado, e um comando enviado agora só
 * vale no futuro. Esta classe parte do estado recebido e ensaia o trecho que
 * falta com a MESMA física do servidor: aplica os comandos que ele ainda não
 * atendeu, supõe que os outros seguem como estão e mostra o mundo no instante
 * em que o seu comando vai valer. Por isso andar responde na hora e o empurrão
 * acontece quando os bonecos se tocam na tela.
 *
 * Quando chega notícia nova, o ensaio recomeça dela. Se algo saiu diferente do
 * previsto, a diferença é desfeita aos poucos, sem salto. Quem decide continua
 * sendo o servidor: aqui ninguém é eliminado nem ganha nada.
 */
export class Predictor {
  readonly clock = new RoomClock();
  private def: MinigameDef | null = null;
  private layout: unknown = null;
  private round: Round | null = null;
  /** A rodada está valendo? No anúncio e no placar nada se mexe. */
  private running = false;

  /** Meus comandos por lugar: o último atendido pelo servidor e os que vêm depois dele. */
  private readonly commands = new Map<string, Command[]>();
  /** Relógio da sala menos o daqui, no instante que a tela mostra. Suavizado. */
  private lead: number | null = null;

  private base: { at: number; snap: RoundSnapshot } | null = null;
  private news = false;

  /** Até onde o ensaio foi (relógio da sala) e os dois últimos passos dele. */
  private at = 0;
  private previous: RoundSnapshot | null = null;
  private latest: RoundSnapshot | null = null;

  /** O que a tela mostrou no quadro anterior, e se o jogo estava andando nele. */
  private shown: RoundSnapshot | null = null;
  private wasRunning = false;
  private correction: Correction | null = null;
  private correctionAge = 0;

  private queue: GameEvent[] = [];
  /** Acontecimentos já mostrados que o servidor ainda vai confirmar. */
  private foretold: { event: GameEvent; at: number }[] = [];
  private toldUntil = -Infinity;

  /** Rodada nova: outro mapa, nada do anterior serve. */
  begin(def: MinigameDef, layout: unknown): void {
    this.def = def;
    this.layout = layout;
    this.round = null;
    this.base = this.previous = this.latest = this.shown = this.correction = null;
    this.news = false;
    this.foretold = [];
    this.queue = [];
  }

  setRunning(running: boolean): void {
    this.running = running;
  }

  /** Esquece os comandos pendentes: a conexão caiu, ou começou outra partida. */
  forget(): void {
    this.commands.clear();
  }

  /** Um comando acabou de ser enviado. */
  command(seat: string, input: PlayerInput & { n: number }, now: number): void {
    const list = this.commands.get(seat) ?? [];
    list.push({ input, at: this.clock.reach(now) });
    this.commands.set(seat, list);
  }

  /** Chegou um estado do servidor. */
  receive(at: number, snap: RoundSnapshot, events: readonly GameEvent[], now: number): void {
    this.clock.arrived(at, now);
    this.base = { at, snap };
    this.news = true;
    this.foretold = this.foretold.filter((f) => f.at > at - 1);
    for (const event of events) if (!this.alreadyShown(event, at)) this.queue.push(event);
  }

  /** O mundo a exibir neste quadro. */
  frame(now: number, dt: number): Frame {
    const { base, def } = this;
    if (!base || !def) return { snap: null, events: this.flush() };
    this.round ??= new Round(def, base.snap.players.map((p) => p.id), 1);
    this.correctionAge += dt;

    const goal = this.running ? this.goal(now, dt, base.at) : base.at;
    // A largada e o fim também mudam o instante mostrado, mesmo sem notícia nova.
    if (this.news || this.running !== this.wasRunning) {
      // Como a tela estaria agora se a notícia não tivesse chegado: é daí que ela parte.
      // Se o jogo estava parado, ou ficou muito para trás, ela parte do que se via.
      const continues = this.running && this.wasRunning && goal - this.at < 0.5;
      const before = continues ? this.corrected(this.rehearse(goal)) : this.shown;
      this.restart(base);
      this.correction = before && measure(before, this.rehearse(goal));
      this.correctionAge = 0;
      this.news = false;
    }
    this.wasRunning = this.running;
    this.shown = this.corrected(this.rehearse(goal));
    return { snap: this.shown, events: this.flush() };
  }

  // ---------------------------------------------------------------- ensaio

  /** Instante da sala que a tela deve mostrar: quando um comando de agora vai valer. */
  private goal(now: number, dt: number, heard: number): number {
    const reach = this.clock.reach(now) - now;
    const target = reach - Math.max(0, this.clock.trip + TICK - MAX_LEAD);
    // Aproxima aos poucos: um salto na estimativa faria o mundo inteiro soluçar.
    const far = this.lead === null || Math.abs(target - this.lead) > 0.25;
    this.lead = far ? target : approach(this.lead as number, target, 3, dt);
    return Math.min(now + this.lead, heard + MAX_LEAD + PATIENCE);
  }

  /** Recomeça do estado que o servidor mandou. */
  private restart({ at, snap }: { at: number; snap: RoundSnapshot }): void {
    this.round?.restore(snap, this.layout);
    this.at = at;
    this.previous = this.latest = snap;
    for (const [seat, list] of this.commands) {
      const done = snap.players.find((p) => p.id === seat)?.n ?? 0;
      while (list[1] && list[1].input.n <= done) list.shift();
    }
  }

  /** Leva o ensaio até `goal` e devolve o mundo naquele instante exato. */
  private rehearse(goal: number): RoundSnapshot {
    const round = this.round as Round;
    while (this.at < goal) {
      // Só os dois últimos passos viram retrato: é entre eles que a tela mistura.
      const last = this.at + TICK >= goal;
      if (last) this.previous = round.snapshot();
      this.step(round);
      if (last) this.latest = round.snapshot();
    }
    const [a, b] = [this.previous as RoundSnapshot, this.latest as RoundSnapshot];
    if (a === b) return b;
    return interpolate(a, b, Math.max(0, 1 - (this.at - goal) / TICK));
  }

  private step(round: Round): void {
    const until = this.at + TICK;
    for (const [seat, list] of this.commands) {
      const player = round.world.find(seat);
      const done = this.base?.snap.players.find((p) => p.id === seat)?.n ?? 0;
      const due = list.findLast((c) => c.input.n > done && c.at <= until);
      // Os apertos são contados a partir do último comando que o servidor já atendeu.
      if (player && due) player.input = { ...due.input, press: due.input.press - (list[0] as Command).input.press };
    }
    round.foresee(TICK);
    this.at = until;
    const events = round.world.drainEvents();
    // Um trecho reensaiado repete os mesmos acontecimentos: só vale a primeira vez.
    if (until <= this.toldUntil + TICK / 2) return;
    this.toldUntil = until;
    for (const event of events) {
      this.queue.push(event);
      this.foretold.push({ event, at: until });
    }
  }

  // -------------------------------------------------------------- correção

  private corrected(snap: RoundSnapshot): RoundSnapshot {
    if (!this.correction) return snap;
    const k = Math.exp(-SETTLE * this.correctionAge);
    if (k < 0.01) {
      this.correction = null;
      return snap;
    }
    const { from, to, players } = this.correction;
    return {
      ...snap,
      state: carry(snap.state, from, to, k),
      players: snap.players.map((p) => {
        const off = players.get(p.id);
        return off ? { ...p, x: p.x + off.x * k, y: p.y + off.y * k, z: p.z + off.z * k, face: p.face + off.face * k } : p;
      }),
    };
  }

  // -------------------------------------------------------- acontecimentos

  private alreadyShown(event: GameEvent, at: number): boolean {
    const index = this.foretold.findIndex((f) => Math.abs(f.at - at) < SAME_EVENT && isSame(f.event, event));
    if (index < 0) return false;
    this.foretold.splice(index, 1);
    return true;
  }

  private flush(): GameEvent[] {
    const events = this.queue;
    this.queue = [];
    return events;
  }
}

/** O que separa o mundo que a tela mostrava do que a notícia nova diz. */
function measure(before: RoundSnapshot, fresh: RoundSnapshot): Correction {
  const players: Correction['players'] = new Map();
  for (const p of fresh.players) {
    const was = before.players.find((b) => b.id === p.id);
    if (!was) continue;
    const off = { x: was.x - p.x, y: was.y - p.y, z: was.z - p.z, face: angleDelta(p.face, was.face) };
    if (Math.hypot(off.x, off.y, off.z) < TELEPORT) players.set(p.id, off);
  }
  return { from: before.state, to: fresh.state, players };
}

function isSame(a: GameEvent, b: GameEvent): boolean {
  if (a.k === 'fx' && b.k === 'fx') return a.name === b.name && Math.hypot(a.x - b.x, a.y - b.y) < 1;
  return a.k === b.k && 'id' in a && 'id' in b && a.id === b.id;
}
