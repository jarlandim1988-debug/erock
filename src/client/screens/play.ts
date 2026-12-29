import { cleanName, NAME_LIMIT } from '../../core/room/protocol.ts';
import type { App, Screen } from '../app/app.ts';
import { localTransport } from '../net/local-transport.ts';
import { hasRemoteServer } from '../net/server-url.ts';
import { ShowScene } from '../render/show-scene.ts';
import { seatColor } from '../render/palette.ts';
import { button, screenHeader } from '../ui/components.ts';
import { fill, h } from '../ui/dom.ts';
import { icon, type IconName } from '../ui/icons.ts';

/** Criar ou entrar em sala. Sem servidor, tudo continua jogável em sala local. */
export function playScreen(app: App): Screen {
  const scene = new ShowScene('solo', app.stage.quality);
  scene.setFigures([{ id: 'eu', loadout: app.economy.profile.equipped, color: seatColor(0) }]);
  app.stage.show(scene);

  const saveName = (): void => {
    const typed = cleanName(name.value);
    if (typed !== app.economy.profile.name) app.economy.rename(typed);
    name.value = app.economy.profile.name;
  };
  const name = h('input', { id: 'nome', type: 'text', maxlength: NAME_LIMIT, autocomplete: 'nickname', spellcheck: 'false', on: { change: saveName } });
  name.value = app.economy.profile.name;

  const code = h('input', {
    id: 'codigo', class: 'code-input', type: 'text', maxlength: 4, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'KBCD',
    on: { keydown: (event) => event.key === 'Enter' && join() },
  });

  /** Sala dentro da página, já com bots para a pista não ficar vazia. */
  const local = (bots: number, startNow: boolean): void => {
    const session = app.enterRoom(localTransport, { t: 'create', profile: app.roomProfile() });
    for (let i = 0; i < bots; i++) session.send({ t: 'addBot' });
    if (startNow) session.send({ t: 'start' });
  };
  const act = (run: () => void) => (): void => {
    saveName();
    app.audio.play('click');
    run();
  };
  /** Online se houver servidor (mesmo dormindo); senão, a mesma coisa neste aparelho. */
  const start = (entry: 'quick' | 'create', here: () => void) => act(() => {
    if (app.server.state === 'offline') here();
    else void app.enterOnline({ t: entry, profile: app.roomProfile() }, hasRemoteServer ? undefined : here);
  });
  const quick = start('quick', () => local(5, true));
  const create = start('create', () => local(3, false));
  const join = act(() => {
    const typed = code.value.trim();
    if (typed.length < 4) app.toast('O código tem 4 letras ou números.', 'bad');
    else void app.enterOnline({ t: 'join', code: typed, profile: app.roomProfile() });
  });

  const mode = (title: string, text: string, image: IconName, tone: string, onClick: () => void): HTMLButtonElement =>
    h('button', { type: 'button', class: `btn mode ${tone}`, on: { click: onClick } }, icon(image), h('span', null, title), h('small', null, text));

  const modes = h('div', { class: 'stack', style: { padding: '0' } });
  const status = h('p', { class: 'status' }, 'Procurando o servidor…');
  const paint = (): void => {
    const { state } = app.server;
    const online = state !== 'offline';
    const invited = online && app.invite !== null;
    fill(
      modes,
      invited &&
        h(
          'div', { class: 'invite' },
          h('p', null, 'Você foi convidado para a sala ', h('b', null, app.invite)),
          button({ label: 'Entrar na sala', icon: 'users', tone: 'primary', size: 'big', onClick: join, attrs: { 'data-focus': true } }),
        ),
      mode('Partida rápida', online ? 'Com quem estiver online; bots completam' : 'Contra 5 bots, começa agora', 'bolt', invited ? '' : 'btn-primary', quick),
      mode('Criar sala', online ? 'Chame os amigos com um link' : 'Neste aparelho: bots ou alguém no mesmo teclado', 'users', invited ? '' : 'btn-go', create),
      !invited && h('div', { class: 'field' }, h('label', { for: 'codigo' }, 'Entrar com código'), h('div', { class: 'field-row' }, code, button({ label: 'Entrar', tone: 'dark', onClick: join, disabled: !online }))),
      online && mode('Treinar com bots', 'Sala neste aparelho, sem internet', 'bot', '', act(() => local(3, false))),
      !online && hasRemoteServer && button({ label: 'Procurar o servidor de novo', icon: 'users', onClick: () => app.server.check() }),
    );
    code.disabled = !online;
    status.className = `status ${{ checking: '', waking: 'is-waking', online: 'is-on', offline: 'is-off' }[state]}`;
    status.textContent = {
      checking: 'Procurando o servidor…',
      waking: 'O servidor está acordando (até 1 minuto). Pode criar a sala: eu espero com você.',
      online: 'Servidor online',
      offline: hasRemoteServer
        ? 'O servidor online não respondeu. Dá para jogar neste aparelho com bots ou a dois no teclado.'
        : 'Sem servidor por perto: jogue neste aparelho com bots ou a dois no teclado.',
    }[state];
  };
  if (app.invite) code.value = app.invite;
  paint();
  const off = app.server.events.on('change', paint);
  app.server.check();

  return {
    el: h(
      'div', { class: 'split' },
      screenHeader('Jogar', () => app.go('home')),
      h(
        'div', { class: 'side', 'data-cover': true },
        h('div', { class: 'panel stack scroll' }, h('div', { class: 'field' }, h('label', { for: 'nome' }, 'Seu nome'), name), status, modes),
      ),
    ),
    dispose() {
      off();
      if (app.flow.current === 'home') app.leaveRoom();
    },
  };
}
