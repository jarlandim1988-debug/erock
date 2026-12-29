import { cleanName, NAME_LIMIT } from '../../core/room/protocol.ts';
import type { App, Screen } from '../app/app.ts';
import { localTransport } from '../net/local-transport.ts';
import { probeServer, serverUrl, socketTransport } from '../net/socket-transport.ts';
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
  let online: boolean | null = null;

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
  const quick = act(() => {
    if (online) app.enterRoom(socketTransport(serverUrl()), { t: 'quick', profile: app.roomProfile() });
    else local(5, true);
  });
  const create = act(() => {
    if (online) app.enterRoom(socketTransport(serverUrl()), { t: 'create', profile: app.roomProfile() });
    else local(3, false);
  });
  const join = act(() => {
    const typed = code.value.trim();
    if (!online) app.toast('Entrar por código precisa do servidor online.', 'bad');
    else if (typed.length < 4) app.toast('O código tem 4 letras ou números.', 'bad');
    else app.enterRoom(socketTransport(serverUrl()), { t: 'join', code: typed, profile: app.roomProfile() });
  });

  const mode = (title: string, text: string, image: IconName, tone: string, onClick: () => void): HTMLButtonElement =>
    h('button', { type: 'button', class: `btn mode ${tone}`, on: { click: onClick } }, icon(image), h('span', null, title), h('small', null, text));

  const modes = h('div', { class: 'stack', style: { padding: '0' } });
  const status = h('p', { class: 'status' }, 'Procurando o servidor…');
  const paint = (): void => {
    const joinButton = button({ label: 'Entrar', tone: 'dark', onClick: join, disabled: online === false });
    fill(
      modes,
      mode('Partida rápida', online === false ? 'Contra 5 bots, começa agora' : 'Com quem estiver online; bots completam', 'bolt', 'btn-primary', quick),
      mode('Criar sala', online === false ? 'Neste aparelho: bots ou alguém no mesmo teclado' : 'Chame os amigos com um código', 'users', 'btn-go', create),
      h('div', { class: 'field' }, h('label', { for: 'codigo' }, 'Entrar com código'), h('div', { class: 'field-row' }, code, joinButton)),
    );
    if (online) modes.append(mode('Treinar com bots', 'Sala neste aparelho, sem internet', 'bot', '', act(() => local(3, false))));
    code.disabled = online === false;
    status.className = `status ${online === null ? '' : online ? 'is-on' : 'is-off'}`;
    status.textContent =
      online === null ? 'Procurando o servidor…' : online ? 'Servidor online' : 'Sem servidor por perto: jogue neste aparelho com bots ou a dois no teclado.';
  };
  paint();

  let gone = false;
  void probeServer(serverUrl()).then((found) => {
    if (gone) return;
    online = found;
    paint();
  });

  return {
    el: h(
      'div', { class: 'split' },
      screenHeader('Jogar', () => app.go('home')),
      h(
        'div', { class: 'side', 'data-cover': true },
        h('div', { class: 'panel stack scroll' }, h('div', { class: 'field' }, h('label', { for: 'nome' }, 'Seu nome'), name), modes, status),
      ),
    ),
    dispose() {
      gone = true;
      if (app.flow.current === 'home') app.leaveRoom();
    },
  };
}
