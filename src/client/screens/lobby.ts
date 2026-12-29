import type { RoomInfo, SeatInfo } from '../../core/room/protocol.ts';
import { MAX_SEATS, ROUND_CHOICES } from '../../core/room/room.ts';
import type { App, Screen } from '../app/app.ts';
import { prefersTouch } from '../input/touch-pad.ts';
import { inviteUrl } from '../net/invite.ts';
import { seatColor } from '../render/palette.ts';
import { ShowScene } from '../render/show-scene.ts';
import { button, screenHeader, segmented } from '../ui/components.ts';
import { fill, h } from '../ui/dom.ts';
import { icon } from '../ui/icons.ts';
import { openCloset } from './closet.ts';
import { openOptions } from './options.ts';

/** Lobby: o elenco no palco, quem está pronto e o botão de começar. */
export function lobbyScreen(app: App): Screen {
  const { session } = app;
  if (!session?.room) throw new Error('Lobby aberto sem sala');
  const scene = new ShowScene('fila', app.stage.quality);
  app.stage.show(scene);
  app.audio.playMusic('menu');

  // A lista rola; os botões de ação ficam sempre à vista.
  const list = h('div', { class: 'stack scroll' });
  const footer = h('div', { class: 'stack lobby-footer' });
  const panel = h('div', { class: 'panel lobby-panel' }, list, footer);
  const countdown = h('b', null);
  let startsIn: number | null = null;
  let known = session.room.seats.length;

  const leave = (): void => {
    app.leaveRoom();
    app.go('home');
  };

  const paint = (room: RoomInfo): void => {
    startsIn = room.startsIn;
    if (room.seats.length > known) app.audio.play('ready');
    known = room.seats.length;
    scene.setFigures(room.seats.map((s) => ({ id: s.id, name: s.name, loadout: s.loadout, color: seatColor(s.color) })));

    const mine = new Set(session.mySeats.map((s) => s.id));
    const host = session.isHost;
    const ready = session.mySeats.every((s) => s.ready);
    const guest = session.mySeats[1];
    const full = room.seats.length >= MAX_SEATS;
    fill(
      list,
      header(room),
      h('ul', { class: 'seats' }, room.seats.map((s) => seatRow(s, mine, host, room))),
      host &&
        h(
          'div', { class: 'actions' },
          button({ label: 'Bot', icon: 'plus', size: 'small', disabled: full, onClick: () => session.send({ t: 'addBot' }) }),
          !prefersTouch() && !guest &&
            button({ label: 'Jogador 2 no teclado', icon: 'keyboard', size: 'small', disabled: full, onClick: addGuest }),
        ),
      h(
        'div', { class: 'field' }, h('span', null, 'Rodadas'),
        segmented({
          label: 'Número de rodadas', value: room.rounds, disabled: !host,
          options: ROUND_CHOICES.map((n) => ({ value: n, label: String(n) })),
          onPick: (rounds) => session.send({ t: 'config', rounds }),
        }),
      ),
    );
    fill(
      footer,
      h(
        'div', { class: 'actions' },
        button({ label: 'Trocar skin', icon: 'shirt', onClick: () => openCloset(app, () => session.send({ t: 'profile', profile: app.roomProfile() })) }),
        host
          ? button({ label: 'Começar', icon: 'play', tone: 'primary', onClick: () => session.send({ t: 'start' }) })
          : button({
              label: ready ? 'Esperar, ainda não' : 'Estou pronto', icon: ready ? 'close' : 'check', tone: ready ? 'light' : 'go',
              onClick: () => {
                app.audio.play('ready');
                session.send({ t: 'ready', ready: !ready });
              },
            }),
      ),
    );
  };

  const header = (room: RoomInfo): HTMLElement => {
    if (room.kind === 'public') return h('div', { class: 'room-code' }, h('div', null, h('small', null, 'Partida rápida'), h('span', null, 'Começa em '), countdown));
    if (room.kind === 'local') return h('div', { class: 'room-code' }, h('div', null, h('small', null, 'Sala neste aparelho'), h('span', null, 'Bots ou alguém no mesmo teclado')));
    return h(
      'div', { class: 'room-code' },
      h('div', null, h('small', null, 'Código da sala'), h('b', null, room.code)),
      button({ label: 'Convidar', icon: 'share', tone: 'primary', onClick: () => void invite(room.code) }),
    );
  };

  /** No celular abre a folha de compartilhar; no computador, copia o link. */
  const invite = async (code: string): Promise<void> => {
    const url = inviteUrl(code, location);
    if (prefersTouch() && navigator.share) {
      try {
        await navigator.share({ title: 'erock', text: `Bora jogar erock? A sala é ${code}:`, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return; // Desistiu de mandar.
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      app.toast('Link da sala copiado. Mande para os amigos!', 'good');
    } catch {
      app.toast(`Não deu para copiar. Passe o código: ${code}`);
    }
  };

  const seatRow = (s: SeatInfo, mine: ReadonlySet<string>, host: boolean, room: RoomInfo): HTMLElement => {
    const isHostSeat = s.client !== null && s.client === room.host && room.seats.find((x) => x.client === s.client) === s;
    const note = s.away ? 'Fora do app, já volta' : s.bot ? 'Bot' : isHostSeat ? 'Anfitrião' : mine.has(s.id) ? 'Você' : s.ready ? 'Pronto' : 'Se arrumando';
    const removable = host && !isHostSeat;
    const done = !s.away && (s.ready || isHostSeat);
    return h(
      'li', { class: `seat ${s.away ? 'is-away' : ''}`, style: { '--seat': seatColor(s.color) } },
      app.portraits.of(s.loadout),
      h('div', null, h('b', null, s.name), h('small', null, note)),
      h(
        'div', { class: 'seat-end' },
        h('span', { class: `tick ${done ? '' : 'is-waiting'}`, role: 'img', 'aria-label': done ? 'Pronto' : 'Ainda não' }, done ? icon('check', 18) : '…'),
        removable && button({ label: `Tirar ${s.name}`, icon: 'close', iconOnly: true, size: 'small', onClick: () => session.send({ t: 'remove', seat: s.id }), attrs: { class: 'btn btn-light btn-icon remove' } }),
      ),
    );
  };

  const addGuest = (): void => {
    session.send({ t: 'addGuest', profile: { name: 'Jogador 2', loadout: { ...app.economy.profile.equipped, body: app.economy.profile.equipped.body === 'coxinha' ? 'pao-de-queijo' : 'coxinha' } } });
    app.toast('Jogador 1: WASD e espaço. Jogador 2: setas e Enter.');
  };

  const off = session.events.on('room', (room) => room.stage === 'lobby' && paint(room));
  paint(session.room);

  return {
    el: h(
      'div', { class: 'split' },
      screenHeader('Lobby', leave, button({ label: 'Opções', icon: 'gear', iconOnly: true, onClick: () => openOptions(app) })),
      h('div', { class: 'side', 'data-cover': true }, panel),
    ),
    frame(dt) {
      if (startsIn === null) return;
      startsIn = Math.max(0, startsIn - dt);
      const text = `${Math.ceil(startsIn)} s`;
      if (countdown.textContent !== text) countdown.textContent = text;
    },
    dispose: off,
  };
}
