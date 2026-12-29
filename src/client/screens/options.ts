import { KEY_ACTIONS, type KeyAction, type Quality, type Settings } from '../../meta/settings.ts';
import type { App } from '../app/app.ts';
import { button, segmented, slider, toggle } from '../ui/components.ts';
import { fill, h } from '../ui/dom.ts';

const ACTION_NAMES: Record<KeyAction, string> = { up: 'Cima', down: 'Baixo', left: 'Esquerda', right: 'Direita', dash: 'Empurrar' };
const KEY_NAMES: Record<string, string> = {
  Space: 'Espaço', Enter: 'Enter', NumpadEnter: 'Enter (num.)', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  ShiftLeft: 'Shift esq.', ShiftRight: 'Shift dir.', ControlLeft: 'Ctrl esq.', ControlRight: 'Ctrl dir.', AltLeft: 'Alt', Tab: 'Tab', Backspace: 'Apagar',
};

/** Nome legível de uma tecla: "KeyW" vira "W". */
export const keyName = (code: string): string => KEY_NAMES[code] ?? code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ');

const percent = (value: number): string => `${Math.round(value * 100)}%`;

/**
 * Opções como sobreposição: abre em qualquer tela e a tela de baixo continua
 * viva. Em sala local a partida congela; online ela segue, e isso é avisado.
 * Tudo é salvo a cada mudança (SettingsStore grava em todo `update`).
 */
export function openOptions(app: App): void {
  const { settings, session } = app;
  const inMatch = app.flow.current === 'match';
  const pausing = inMatch && session !== null && !session.online;
  if (pausing) session.send({ t: 'pause', on: true });
  app.audio.play('click');

  let listening: ((event: KeyboardEvent) => void) | null = null;
  const stopListening = (): void => {
    if (listening) window.removeEventListener('keydown', listening, true);
    listening = null;
  };

  const set = (change: (s: Settings) => Settings): void => settings.update(change);
  const audio = (part: Partial<Settings['audio']>): void => set((s) => ({ ...s, audio: { ...s.audio, ...part } }));
  const graphics = (part: Partial<Settings['graphics']>): void => set((s) => ({ ...s, graphics: { ...s.graphics, ...part } }));
  const controls = (part: Partial<Settings['controls']>): void => set((s) => ({ ...s, controls: { ...s.controls, ...part } }));

  const bindings = h('div', { class: 'bindings' });
  const paintBindings = (): void => {
    const { keys } = settings.value.controls;
    fill(
      bindings,
      h('span', null), h('small', null, 'Jogador 1'), h('small', null, 'Jogador 2'),
      KEY_ACTIONS.flatMap((action) => [
        h('span', null, ACTION_NAMES[action]),
        ...([0, 1] as const).map((player) => {
          const b = h('button', { type: 'button', 'aria-label': `${ACTION_NAMES[action]}, jogador ${player + 1}: ${keyName(keys[player][action])}`, on: { click: () => listen(b, player, action) } }, keyName(keys[player][action]));
          return b;
        }),
      ]),
    );
  };
  /** Espera a próxima tecla e a atribui. Esc desiste. */
  const listen = (b: HTMLElement, player: 0 | 1, action: KeyAction): void => {
    stopListening();
    paintBindings();
    const fresh = [...bindings.querySelectorAll('button')][KEY_ACTIONS.indexOf(action) * 2 + player] ?? b;
    fresh.classList.add('is-waiting');
    fresh.textContent = 'Aperte…';
    listening = (event) => {
      event.preventDefault();
      event.stopPropagation();
      stopListening();
      if (event.key !== 'Escape') settings.bindKey(player, action, event.code);
      paintBindings();
    };
    window.addEventListener('keydown', listening, true);
  };

  const body = h('div', { class: 'scroll' });
  const paint = (): void => {
    const { audio: a, graphics: g, controls: c } = settings.value;
    paintBindings();
    fill(
      body,
      h(
        'section', null, h('h3', null, 'Áudio'),
        slider({ label: 'Música', value: a.music, min: 0, max: 1, step: 0.05, format: percent, onChange: (music) => audio({ music }) }),
        slider({
          label: 'Efeitos', value: a.sfx, min: 0, max: 1, step: 0.05, format: percent,
          onChange: (sfx) => {
            audio({ sfx });
            app.audio.play('hit');
          },
        }),
        toggle('Silenciar tudo', a.muted, (muted) => audio({ muted })),
      ),
      h(
        'section', null, h('h3', null, 'Gráficos'),
        h(
          'div', { class: 'row' }, h('span', { class: 'row-text' }, 'Qualidade', h('small', null, 'Auto baixa sozinha se travar')),
          segmented<Quality>({
            label: 'Qualidade gráfica', value: g.quality, onPick: (quality) => graphics({ quality }),
            options: [{ value: 'auto', label: 'Auto' }, { value: 'baixa', label: 'Baixa' }, { value: 'media', label: 'Média' }, { value: 'alta', label: 'Alta' }],
          }),
        ),
        toggle('Tremor de tela', g.shake, (shake) => graphics({ shake })),
        toggle('Mostrar quadros por segundo', g.showFps, (showFps) => graphics({ showFps })),
      ),
      h(
        'section', null, h('h3', null, 'Controles'),
        slider({
          label: 'Sensibilidade', hint: 'Toque e gamepad', value: c.sensitivity, min: 0.5, max: 2, step: 0.1,
          format: (v) => `${v.toFixed(1).replace('.', ',')}x`, onChange: (sensitivity) => controls({ sensitivity }),
        }),
        toggle('Controles para canhoto', c.leftHanded, (leftHanded) => {
          controls({ leftHanded });
          document.querySelector('.touch-pad')?.classList.toggle('is-left-handed', leftHanded);
        }, 'Troca os lados na tela de toque'),
        toggle('Vibração', c.vibration, (vibration) => controls({ vibration })),
        bindings,
      ),
    );
  };
  paint();

  const quit = (): void =>
    app.confirm(
      { title: 'Sair da partida?', text: 'Um bot assume o seu lugar e você não recebe as moedas desta partida.', yes: 'Sair', no: 'Continuar jogando' },
      () => {
        app.leaveRoom();
        app.go('home');
      },
    );

  const el = h(
    'div', { class: 'scrim', on: { pointerdown: (event) => event.target === el && app.closeOverlay() } },
    h(
      'div', { class: 'panel dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Opções' },
      h('header', null, h('h2', null, pausing ? 'Pausado' : 'Opções'), button({ label: 'Fechar', icon: 'close', iconOnly: true, onClick: () => app.closeOverlay() })),
      body,
      h(
        'footer', null,
        inMatch && !pausing && h('p', { class: 'status is-on', style: { flex: '1 1 100%' } }, 'A partida continua rolando enquanto você mexe aqui.'),
        button({
          label: 'Restaurar padrões', size: 'small',
          onClick: () => {
            settings.reset();
            paint();
            app.toast('Opções restauradas');
          },
        }),
        inMatch && button({ label: 'Sair da partida', size: 'small', onClick: quit }),
        button({ label: inMatch ? 'Voltar ao jogo' : 'Pronto', size: 'small', tone: 'primary', onClick: () => app.closeOverlay(), attrs: { 'data-focus': true } }),
      ),
    ),
  );
  app.openOverlay(el, () => {
    stopListening();
    if (pausing && app.session === session) session.send({ t: 'pause', on: false });
  });
}
