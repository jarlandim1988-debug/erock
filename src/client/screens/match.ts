import type { MatchHeader, MatchPhase } from '../../core/match/match.ts';
import type { Placing } from '../../core/match/scoring.ts';
import type { SeatInfo } from '../../core/room/protocol.ts';
import type { GameEvent } from '../../core/sim/types.ts';
import { minigameById } from '../../minigames/catalog.ts';
import type { App, Screen } from '../app/app.ts';
import { buzz } from '../input/input.ts';
import { createTouchPad, prefersTouch } from '../input/touch-pad.ts';
import { GameScene } from '../render/game-scene.ts';
import { seatColor } from '../render/palette.ts';
import { button } from '../ui/components.ts';
import { fill, h } from '../ui/dom.ts';
import { keyName, openOptions } from './options.ts';

/** Últimos segundos: relógio vermelho e música acelerada. */
const HURRY_SECONDS = 10;

/**
 * A partida na tela. Quem manda nas fases é a sala; aqui só se mostra a fase
 * que ela anunciou: anúncio, contagem, jogo, comemoração e placar.
 */
export function matchScreen(app: App): Screen {
  const { session } = app;
  if (!session?.room || !session.match) throw new Error('Partida aberta sem sala');
  const seats = new Map(session.room.seats.map((s) => [s.id, s]));
  const mine = session.mySeats.map((s) => s.id);
  const touch = prefersTouch();
  app.matchSeconds = 0;
  app.audio.playMusic('jogo');

  let scene: GameScene | null = null;
  let shownRound = 0;
  let phase: MatchPhase | null = null;
  /** Tempo que falta na fase, contado aqui a partir do que a sala informou. */
  let phaseLeft = 0;
  let count = 0;

  // ------------------------------------------------------------ elementos

  const chips = new Map<string, HTMLElement>();
  const crew = h('div', { class: 'hud-crew' });
  for (const seat of seats.values()) {
    const chip = h('div', { class: `crew ${mine.includes(seat.id) ? 'is-mine' : ''}`, title: seat.name, style: { '--seat': seatColor(seat.color) } }, app.portraits.of(seat.loadout, seat.name));
    chips.set(seat.id, chip);
    crew.append(chip);
  }
  const title = h('small', null);
  const clock = h('b', null);
  const clockBox = h('div', { class: 'hud-clock', role: 'timer' }, title, clock);
  const feed = h('div', { class: 'feed' });
  const center = h('div', { class: 'center' });
  const shouts = h('div', { class: 'shouts' });
  const watching = h('p', { class: 'watching' }, 'Você saiu desta rodada. Assista ao caos.');
  watching.hidden = true;
  const fps = h('div', { class: 'fps' });

  const el = h(
    'div', null,
    touch && createTouchPad(app.input, app.settings),
    h(
      'div', { class: 'hud-top', 'data-cover': true },
      crew,
      clockBox,
      h('div', { class: 'hud-side' }, button({ label: 'Opções', icon: session.online ? 'gear' : 'pause', iconOnly: true, onClick: () => openOptions(app) })),
    ),
    feed, watching, center, shouts, fps,
  );

  /** Quem está fora do app fica apagado: ali quem joga é um bot. */
  const markSeat = (seat: SeatInfo): void => {
    seats.set(seat.id, seat);
    chips.get(seat.id)?.classList.toggle('is-away', seat.away);
  };
  session.room.seats.forEach(markSeat);

  const nameOf = (id: string): string => (mine.length === 1 && mine[0] === id ? 'Você' : (seats.get(id)?.name ?? '?'));

  // ----------------------------------------------------------------- fases

  const show = (match: MatchHeader): void => {
    if (match.round !== shownRound) startRound(match);
    phaseLeft = match.phaseLeft;
    if (match.phase !== phase) {
      phase = match.phase;
      enterPhase(match);
    }
    if (phase === 'intro') fill(center, introCard(match));
  };

  const startRound = (match: MatchHeader): void => {
    shownRound = match.round;
    scene = new GameScene({
      minigame: match.minigame,
      layout: match.layout,
      cast: [...seats.values()],
      mine,
      quality: app.stage.quality,
      onShake: (strength) => app.stage.kick(strength),
      onSound: (name, volume) => app.audio.play(name, { volume }),
    });
    app.stage.show(scene);
    fill(title, minigameById(match.minigame).name);
    fill(feed);
    app.audio.hurry(false);
    clockBox.classList.remove('is-ending');
  };

  const enterPhase = (match: MatchHeader): void => {
    // As teclas do jogo só são capturadas quando fazem sentido.
    app.input.capture = true;
    if (document.activeElement instanceof HTMLElement && !app.hasOverlay) document.activeElement.blur();
    fill(center);
    watching.hidden = true;
    switch (match.phase) {
      case 'countdown':
        count = 0;
        break;
      case 'playing':
        app.audio.play('go');
        shout('VALENDO!', 'is-say');
        break;
      case 'finish':
        finishRound(match);
        break;
      case 'result':
        app.audio.hurry(false);
        fill(center, scoreboard(match), skipNote(match));
        app.audio.play('point');
        break;
      default:
        break;
    }
  };

  const finishRound = (match: MatchHeader): void => {
    const winners = (match.last ?? []).filter((p) => p.place === 1).map((p) => p.id);
    const won = winners.some((id) => mine.includes(id));
    scene?.celebrate(winners);
    app.audio.play(won ? 'win' : 'lose');
    if (won) for (const p of app.snap?.players ?? []) if (winners.includes(p.id)) scene?.fx.confetti(p.x, p.y, 1.5, 40, 4);
    const text = winners.length > 1 ? (won ? 'Você sobreviveu!' : `${winners.length} sobreviveram!`) : `${nameOf(winners[0] ?? '')} venceu!`;
    fill(center, h('p', { class: 'shout' }, text));
  };

  const introCard = (match: MatchHeader): HTMLElement => {
    const def = minigameById(match.minigame);
    return h(
      'div', { class: 'panel intro-card' },
      h('span', { class: match.double ? 'tag is-double' : 'tag' }, match.double ? `Rodada final: vale o dobro!` : `Rodada ${match.round} de ${match.rounds}`),
      h('h1', null, def.name),
      h('p', { class: 'rule' }, def.rule),
      h('p', { class: 'hint' }, def.hint),
      skipNote(match, true),
    );
  };

  const skipNote = (match: MatchHeader, plain = false): HTMLElement => {
    const votes = match.skips > 0 && match.humans > 1 ? ` (${match.skips} de ${match.humans})` : '';
    const how = touch ? 'Toque em Empurra!' : `Aperte ${keyName(app.settings.value.controls.keys[0].dash)}`;
    return h('p', { class: plain ? 'hint' : 'skip-note' }, `${how} para pular${votes}`);
  };

  const scoreboard = (match: MatchHeader): HTMLElement => {
    const gained = new Map((match.last ?? []).map((p: Placing) => [p.id, p.points]));
    const order = [...seats.values()].sort((a, b) => (match.scores[b.id] ?? 0) - (match.scores[a.id] ?? 0));
    return h(
      'ol', { class: 'panel board' },
      h('h2', null, match.round === match.rounds ? 'Placar final' : `Placar após a rodada ${match.round}`),
      order.map((seat: SeatInfo, i) =>
        h(
          'li', { class: `line ${mine.includes(seat.id) ? 'is-mine' : ''}`, style: { '--seat': seatColor(seat.color) } },
          h('span', { class: 'place' }, `${i + 1}º`),
          app.portraits.of(seat.loadout),
          h('span', { class: 'who' }, nameOf(seat.id)),
          h('span', { class: 'gain' }, `+${gained.get(seat.id) ?? 0}`),
          h('span', { class: 'total' }, match.scores[seat.id] ?? 0),
        ),
      ),
    );
  };

  // -------------------------------------------------------- acontecimentos

  const shout = (text: string, kind: 'is-say' | 'is-count'): void => {
    fill(shouts, h('p', { class: `shout ${kind}` }, text));
  };

  const report = (...parts: (string | HTMLElement)[]): void => {
    const line = h('p', null, parts);
    feed.append(line);
    while (feed.children.length > 4) feed.firstElementChild?.remove();
    setTimeout(() => line.remove(), 3600);
  };
  const who = (id: string): HTMLElement => h('b', { style: { '--seat': seatColor(seats.get(id)?.color ?? 0) } }, nameOf(id));

  const onGame = (event: GameEvent): void => {
    scene?.play(event);
    if (event.k === 'say') shout(event.text, 'is-say');
    if (event.k === 'finish') report(who(event.id), ` chegou em ${event.place}º`);
    if (event.k === 'hit' && mine.includes(event.id)) buzz(app.settings, 45);
    if (event.k !== 'out') return;
    if (mine.includes(event.id)) buzz(app.settings, [70, 40, 110]);
    if (event.by) report(who(event.by), ' derrubou ', who(event.id));
    else if (event.how === 'bomb') report(who(event.id), ' explodiu');
    else if (event.how === 'crush') report(who(event.id), ' virou vitamina');
    else report(who(event.id), ' caiu sem ajuda de ninguém');
  };

  const offs = [
    session.events.on('match', (match) => match && match.phase !== 'over' && show(match)),
    session.events.on('game', onGame),
    session.events.on('room', (room) => room.seats.forEach(markSeat)),
  ];
  show(session.match);

  // ---------------------------------------------------------------- quadro

  const steer = (): void => {
    const blocked = app.hasOverlay;
    mine.forEach((seat, i) => {
      const player = i === 0 ? 0 : 1;
      const input = app.input.read(player, mine.length === 1, app.stage.yaw);
      session.setInput(seat, blocked ? { ...input, x: 0, y: 0 } : input);
    });
  };

  const tickCountdown = (): void => {
    const number = Math.max(1, Math.ceil(phaseLeft));
    if (number === count) return;
    count = number;
    shout(String(number), 'is-count');
    app.audio.play('tick', { pitch: 1 + (3 - number) * 0.12 });
  };

  const updateHud = (): void => {
    const { snap } = app;
    if (!snap) return;
    const left = String(Math.ceil(snap.left));
    if (clock.textContent !== left) {
      clock.textContent = left;
      const ending = phase === 'playing' && snap.left <= HURRY_SECONDS;
      clockBox.classList.toggle('is-ending', ending);
      if (ending) {
        app.audio.hurry(true);
        app.audio.play('tick', { volume: 0.7 });
      }
    }
    for (const p of snap.players) chips.get(p.id)?.classList.toggle('is-out', p.status === 'out');
    const active = snap.players.some((p) => mine.includes(p.id) && p.status !== 'out');
    watching.hidden = phase !== 'playing' || active;
  };

  return {
    el,
    frame(dt) {
      if (app.snap) scene?.present(app.snap);
      steer();
      if (!session.room?.paused) {
        phaseLeft = Math.max(0, phaseLeft - dt);
        app.matchSeconds += dt;
      }
      if (phase === 'countdown') tickCountdown();
      updateHud();
      fps.hidden = !app.settings.value.graphics.showFps;
      if (!fps.hidden) fps.textContent = `${Math.round(app.stage.fps)} fps · ${app.stage.quality.name}`;
    },
    dispose() {
      for (const off of offs) off();
      app.audio.hurry(false);
    },
  };
}
