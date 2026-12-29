import type { MatchHeader } from '../../core/match/match.ts';
import { standings } from '../../core/match/scoring.ts';
import type { SeatInfo } from '../../core/room/protocol.ts';
import type { App, Screen } from '../app/app.ts';
import { seatColor } from '../render/palette.ts';
import { ShowScene } from '../render/show-scene.ts';
import { button, coins, screenHeader } from '../ui/components.ts';
import { fill, h } from '../ui/dom.ts';

/** Fim de partida: pódio em 3D, classificação, prêmios de honra e o extrato de moedas. */
export function podiumScreen(app: App): Screen {
  const { session } = app;
  if (!session?.room || !session.match) throw new Error('Pódio aberto sem partida');
  const { match, room } = session;
  const seats = new Map(room.seats.map((s) => [s.id, s]));
  const me = session.mySeats[0];
  const wins = Object.fromEntries(Object.entries(match.stats).map(([id, s]) => [id, s.wins]));
  const table = standings(match.scores, wins).filter((row) => seats.has(row.id));
  const myRow = table.find((row) => row.id === me?.id);

  const scene = new ShowScene('podio', app.stage.quality);
  scene.setFigures(
    table.map((row, i) => {
      const seat = seats.get(row.id) as SeatInfo;
      return { id: row.id, name: seat.name, loadout: seat.loadout, color: seatColor(seat.color), action: i < 3 ? 'cheer' : 'idle' };
    }),
  );
  app.stage.show(scene);
  scene.celebrate(3);
  app.audio.playMusic('menu');
  app.audio.play(myRow && myRow.place <= 3 ? 'win' : 'finish');

  const receipt = h('ul', { class: 'payout' });
  const purse = h('div', { class: 'purse' }, coins(app.economy.profile.coins));
  if (me && myRow) void pay(me.id, myRow.place);

  async function pay(id: string, place: number): Promise<void> {
    const stats = match.stats[id] ?? { wins: 0, hits: 0, kos: 0 };
    const payout = await app.economy.finishMatch({
      id: match.id, place, players: table.length, rounds: match.rounds, roundWins: stats.wins, hits: stats.hits, kos: stats.kos, seconds: app.matchSeconds,
    });
    if (payout.lines.length === 0) {
      fill(receipt, h('li', null, 'O prêmio desta partida já está na sua conta.'));
      return;
    }
    fill(
      receipt,
      payout.lines.map((line) => h('li', null, h('span', null, line.label), coins(`+${line.coins}`))),
      h('li', { class: 'sum' }, h('span', null, 'Total'), coins(`+${payout.total}`)),
    );
    fill(purse, coins(app.economy.profile.coins));
    purse.classList.add('is-richer');
    app.audio.play('coin');
    const { rewards } = app.economy.badges();
    if (rewards > 0) app.toast(rewards === 1 ? 'Uma recompensa pronta para resgatar!' : `${rewards} recompensas prontas para resgatar!`, 'good');
  }

  const leave = (): void => {
    app.leaveRoom();
    app.go('home');
  };
  const again = session.isHost
    ? button({ label: 'Jogar de novo', icon: 'play', tone: 'primary', attrs: { 'data-focus': true }, onClick: () => session.send({ t: 'lobby' }) })
    : h('p', { class: 'status is-on' }, room.kind === 'public' ? 'A próxima partida já vai começar' : 'Esperando o anfitrião chamar a revanche');

  return {
    el: h(
      'div', { class: 'split' },
      screenHeader(myRow?.place === 1 ? 'Você venceu!' : 'Fim de partida', leave, purse),
      h(
        'div', { class: 'side', 'data-cover': true },
        h(
          'div', { class: 'panel stack scroll' },
          h('ol', { class: 'seats' }, table.map((row) => standingRow(app, seats.get(row.id) as SeatInfo, row.place, row.points, row.id === me?.id))),
          h('div', { class: 'awards' }, awards(match, seats)),
          h('hr', { class: 'divider' }),
          receipt,
          h('div', { class: 'actions' }, button({ label: 'Sair', onClick: leave }), again),
        ),
      ),
    ),
  };
}

function standingRow(app: App, seat: SeatInfo, place: number, points: number, isMe: boolean): HTMLElement {
  return h(
    'li', { class: `line ${isMe ? 'is-mine' : ''}`, style: { '--seat': seatColor(seat.color) } },
    h('span', { class: 'place' }, `${place}º`),
    app.portraits.of(seat.loadout),
    h('span', { class: 'who' }, isMe ? 'Você' : seat.name),
    h('span', null),
    h('span', { class: 'total' }, points),
  );
}

/** Menções honrosas: sempre há algo para comemorar além do primeiro lugar. */
function awards(match: MatchHeader, seats: ReadonlyMap<string, SeatInfo>): HTMLElement[] {
  const best = (key: 'kos' | 'hits'): SeatInfo | null => {
    const top = Object.entries(match.stats).sort(([, a], [, b]) => b[key] - a[key])[0];
    return top && top[1][key] > 0 ? (seats.get(top[0]) ?? null) : null;
  };
  const list: [string, SeatInfo | null, string][] = [
    ['Rei do tombo', best('kos'), 'derrubou'],
    ['Mão pesada', best('hits'), 'empurrões'],
  ];
  return list.flatMap(([title, seat, unit]) => {
    if (!seat) return [];
    const { kos, hits } = match.stats[seat.id] ?? { kos: 0, hits: 0 };
    const detail = unit === 'derrubou' ? `derrubou ${kos}` : `${hits} empurrões`;
    return [h('div', { class: 'award' }, h('b', null, title), `${seat.name}: ${detail}`)];
  });
}
