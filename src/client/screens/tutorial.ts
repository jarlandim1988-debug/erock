import type { Player } from '../../core/sim/world.ts';
import { Round } from '../../core/minigame/round.ts';
import { TICK } from '../../core/sim/tuning.ts';
import { MINIGAMES } from '../../minigames/catalog.ts';
import { treino } from '../../minigames/treino/logic.ts';
import type { TreinoView } from '../../minigames/treino/view.ts';
import type { App, Screen } from '../app/app.ts';
import { Demo } from '../app/demo.ts';
import { createTouchPad, prefersTouch } from '../input/touch-pad.ts';
import { GameScene } from '../render/game-scene.ts';
import { button, screenHeader } from '../ui/components.ts';
import { fill, h } from '../ui/dom.ts';
import { keyName } from './options.ts';

interface Lesson {
  title: string;
  text: string;
  /** Teclas a mostrar (no toque, o controle da tela já explica). */
  keys?: () => (HTMLElement | string)[];
  target?: { x: number; y: number };
  done: (world: { me: Player; dummyFalls: number; dashes: number }) => boolean;
}

/**
 * Tutorial em duas partes curtas: três lições jogáveis com a física real e uma
 * passada pelos cinco minigames, cada um rodando ao vivo com bots.
 */
export function tutorialScreen(app: App): Screen {
  const touch = prefersTouch();
  const { keys } = app.settings.value.controls;
  const k = (code: string): HTMLElement => h('kbd', null, keyName(code));

  const LESSONS: readonly Lesson[] = [
    {
      title: 'Ande até a marca verde',
      text: touch ? 'Encoste o polegar do lado esquerdo e arraste.' : 'Use as teclas ou um gamepad.',
      keys: () => [k(keys[0].up), k(keys[0].left), k(keys[0].down), k(keys[0].right), 'ou', k(keys[1].up), k(keys[1].left), k(keys[1].down), k(keys[1].right)],
      target: { x: 7.5, y: 2 },
      done: ({ me }) => Math.hypot(me.x - 7.5, me.y - 2) < 1,
    },
    {
      title: 'Agora invista!',
      text: 'Um botão só: você dá um salto curto para a frente. Atravessa buracos e atropela gente.',
      keys: () => [k(keys[0].dash), 'ou', k(keys[1].dash)],
      done: ({ dashes }) => dashes >= 2,
    },
    {
      title: 'Derrube o João-bobo',
      text: 'Chegue perto, mire nele e invista até ele cair da plataforma.',
      keys: () => [k(keys[0].dash)],
      done: ({ dummyFalls }) => dummyFalls >= 1,
    },
  ];

  // ----------------------------------------------------------------- treino

  const round = new Round(treino, ['eu', 'joao'], 1);
  const [me, dummy] = round.world.players as [Player, Player];
  const training = new GameScene({
    minigame: treino.id,
    layout: round.game.layout(),
    cast: [
      { id: 'eu', name: 'Você', color: 0, loadout: app.economy.profile.equipped },
      { id: 'joao', name: 'João-bobo', color: 1, loadout: { body: 'coxinha', hat: 'cone', trail: 'poeira' } },
    ],
    mine: ['eu'],
    quality: app.stage.quality,
    onShake: (strength) => app.stage.kick(strength),
    onSound: (name, volume) => app.audio.play(name, { volume }),
  });
  app.stage.show(training);
  app.input.capture = true;

  let lesson = 0;
  let dashes = 0;
  let dummyFalls = 0;
  let pending = 0;
  /** Respiro entre lições, para dar tempo de comemorar. */
  let breather = 0;
  let demo: Demo | null = null;
  let card = 0;

  const coach = h('div', { class: 'panel coach', 'data-cover': true });
  const pad = touch ? createTouchPad(app.input, app.settings) : null;
  const total = LESSONS.length + MINIGAMES.length;
  const dots = (current: number): HTMLElement => h('div', { class: 'dots', 'aria-label': `Passo ${current + 1} de ${total}` }, Array.from({ length: total }, (_, i) => h('i', { class: i <= current ? 'is-on' : '' })));

  const showLesson = (): void => {
    const current = LESSONS[lesson] as Lesson;
    (training.view as unknown as TreinoView).target = current.target ?? null;
    dashes = 0;
    dummyFalls = 0;
    fill(
      coach,
      dots(lesson),
      h('h2', null, current.title),
      h('p', null, current.text),
      !touch && current.keys && h('div', { class: 'keys' }, current.keys()),
      button({ label: 'Pular treino', size: 'small', onClick: () => showCard(0) }),
    );
  };

  const showCard = (index: number): void => {
    card = index;
    pad?.remove();
    app.input.capture = false;
    const def = MINIGAMES[index] as (typeof MINIGAMES)[number];
    demo = new Demo(def, app.economy.profile.equipped, app.stage.quality);
    app.stage.show(demo.scene);
    const last = index === MINIGAMES.length - 1;
    fill(
      coach,
      dots(LESSONS.length + index),
      h('h2', null, def.name),
      h('p', { style: { color: 'var(--acai)', 'font-weight': '600' } }, def.rule),
      h('p', null, def.hint),
      h(
        'div', { class: 'actions' },
        index > 0 && button({ label: 'Anterior', icon: 'back', iconOnly: true, onClick: () => turn(-1) }),
        button({ label: last ? 'Bora jogar' : 'Próximo', icon: last ? 'play' : 'next', tone: 'primary', onClick: () => (last ? finish('play') : turn(1)) }),
      ),
    );
    if (last) app.economy.finishTutorial();
  };
  const turn = (step: number): void => {
    app.audio.play('click');
    showCard(card + step);
  };
  const finish = (to: 'home' | 'play'): void => {
    app.audio.play('click');
    app.go(to);
  };

  const train = (dt: number): void => {
    pending = Math.min(pending + dt, TICK * 6);
    me.input = app.hasOverlay ? { ...me.input, x: 0, y: 0 } : app.input.read(0, true, app.stage.yaw);
    while (pending >= TICK) {
      pending -= TICK;
      round.step(TICK);
      for (const event of round.world.drainEvents()) {
        training.play(event);
        if (event.k === 'dash' && event.id === me.id) dashes++;
        if (event.k === 'fall' && event.id === dummy.id) dummyFalls++;
      }
    }
    training.present(round.snapshot());
    if (breather > 0) {
      breather -= dt;
      if (breather > 0) return;
      lesson++;
      if (lesson < LESSONS.length) showLesson();
      else showCard(0);
      return;
    }
    if (!(LESSONS[lesson] as Lesson).done({ me, dummyFalls, dashes })) return;
    breather = 0.9;
    app.audio.play('win');
    training.fx.confetti(me.x, me.y, 1.6, 36, 4);
    training.fx.word('BOA!', me.x, me.y, 3.1, '#ffe14d', 1.4);
  };

  showLesson();
  return {
    el: h(
      'div', null,
      pad,
      h('div', { style: { padding: 'calc(var(--gutter) + var(--safe-top)) var(--gutter)' }, 'data-cover': true }, screenHeader('Tutorial', () => finish('home'))),
      coach,
    ),
    frame(dt) {
      if (!demo) {
        train(dt);
        return;
      }
      demo.frame(dt);
      if (demo.finished) {
        demo = new Demo(MINIGAMES[card] as (typeof MINIGAMES)[number], app.economy.profile.equipped, app.stage.quality);
        app.stage.show(demo.scene);
      }
    },
  };
}
