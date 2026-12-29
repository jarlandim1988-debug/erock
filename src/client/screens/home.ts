import { Rng } from '../../core/lib/rng.ts';
import { MINIGAMES } from '../../minigames/catalog.ts';
import type { App, Screen } from '../app/app.ts';
import { Demo } from '../app/demo.ts';
import type { AppState } from '../app/flow.ts';
import { badge, button, coins } from '../ui/components.ts';
import { fill, h } from '../ui/dom.ts';
import type { IconName } from '../ui/icons.ts';
import { openOptions } from './options.ts';

/** Tela inicial: o próprio jogo rolando ao fundo e um toque para cada área. */
export function homeScreen(app: App): Screen {
  const order = new Rng(Date.now()).shuffle(MINIGAMES);
  let index = 0;
  let demo = play();

  function play(): Demo {
    const next = new Demo(order[index % order.length] as (typeof order)[number], app.economy.profile.equipped, app.stage.quality, 0.74);
    app.stage.show(next.scene);
    return next;
  }

  const now = h('p', { class: 'home-now' });
  const showNow = (): void => fill(now, `Passando agora: ${order[index % order.length]?.name}`);
  showNow();

  const link = (label: string, icon: IconName, state: AppState, count: number): HTMLElement => {
    const b = button({
      label, icon,
      onClick: () => {
        app.audio.play('click');
        app.go(state);
      },
    });
    const mark = badge(count);
    if (mark) b.append(mark);
    return b;
  };

  const { rewards, skins } = app.economy.badges();
  const { coins: balance, tutorialDone } = app.economy.profile;
  app.audio.playMusic('menu');

  const el = h(
    'div', { class: 'home' },
    // Reserva só parte do espaço do título: a arena pode passar por trás dele.
    h('div', { class: 'home-cover', 'data-cover': true }),
    h('div', { class: 'home-top' }, h('div', { class: 'purse' }, coins(balance))),
    h(
      'div', { class: 'home-hero' },
      h('h1', { class: 'logo', 'aria-label': 'erock' }, [...'erock'].map((c, i) => h('i', { style: { '--i': String(i) }, 'aria-hidden': 'true' }, c))),
      h('p', { class: 'home-line' }, 'Party game de empurrão para até 8 pessoas'),
      button({
        label: 'Jogar', icon: 'play', tone: 'primary', size: 'big',
        onClick: () => {
          app.audio.play('click');
          app.go('play');
        },
      }),
      now,
    ),
    h(
      'nav', { class: 'dock', 'aria-label': 'Menu principal' },
      link('Skins', 'shirt', 'skins', skins),
      link('Loja', 'bag', 'shop', 0),
      link('Recompensas', 'gift', 'rewards', rewards),
      link('Tutorial', 'help', 'tutorial', tutorialDone ? 0 : 1),
      button({ label: 'Opções', icon: 'gear', onClick: () => openOptions(app) }),
    ),
  );

  return {
    el,
    frame(dt) {
      demo.frame(dt);
      if (!demo.finished) return;
      index++;
      demo = play();
      showNow();
    },
  };
}
