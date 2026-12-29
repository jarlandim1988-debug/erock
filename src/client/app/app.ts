import { StateMachine } from '../../core/lib/fsm.ts';
import type { RoundSnapshot } from '../../core/minigame/round.ts';
import type { EntryCommand, Profile as RoomProfile, RoomErrorCode } from '../../core/room/protocol.ts';
import type { Economy } from '../../meta/economy.ts';
import type { SettingsStore } from '../../meta/settings.ts';
import type { AudioEngine } from '../audio/audio.ts';
import type { InputManager } from '../input/input.ts';
import { RoomSession } from '../net/session.ts';
import type { Connect } from '../net/transport.ts';
import type { Portraits } from '../render/portraits.ts';
import type { Stage } from '../render/stage.ts';
import { openOptions } from '../screens/options.ts';
import { SCREENS } from '../screens/index.ts';
import { button } from '../ui/components.ts';
import { h } from '../ui/dom.ts';
import { APP_FLOW, type AppState } from './flow.ts';

/** Uma tela: o que ela mostra e, se precisar, o que faz a cada quadro. */
export interface Screen {
  /** Elementos com `data-cover` avisam o palco que tapam o 3D. */
  el: HTMLElement;
  frame?(dt: number): void;
  dispose?(): void;
}

export type ScreenFactory = (app: App) => Screen;

export interface AppParts {
  settings: SettingsStore;
  economy: Economy;
  audio: AudioEngine;
  input: InputManager;
  stage: Stage;
  portraits: Portraits;
}

interface Overlay {
  el: HTMLElement;
  onClose?: () => void;
}

const ROOM_ERRORS: Record<RoomErrorCode, string> = {
  'not-found': 'Não achei essa sala. Confira o código.',
  full: 'A sala está cheia.',
  'in-match': 'A partida já começou. Tente de novo daqui a pouco.',
  'not-host': 'Só quem criou a sala pode fazer isso.',
  'not-ready': 'Ainda tem gente que não está pronta.',
  'need-players': 'Falta adversário: chame alguém ou adicione um bot.',
  'bad-message': 'O servidor não entendeu o pedido.',
};

/** Passo máximo por quadro: depois de uma travada, o jogo não dá um salto. */
const MAX_DT = 0.1;

/**
 * O maestro. Dono dos serviços e da máquina de telas; liga a sala (sessão) à
 * tela certa. Cada tela recebe o App e não conhece as outras.
 */
export class App {
  readonly settings: SettingsStore;
  readonly economy: Economy;
  readonly audio: AudioEngine;
  readonly input: InputManager;
  readonly stage: Stage;
  readonly portraits: Portraits;
  readonly flow = new StateMachine<AppState>('boot', APP_FLOW);

  session: RoomSession | null = null;
  /** Estado da rodada neste quadro, já interpolado. */
  snap: RoundSnapshot | null = null;
  /** Segundos jogados na partida atual (conta para as recompensas por tempo). */
  matchSeconds = 0;

  private readonly screenRoot = document.getElementById('screen') as HTMLElement;
  private readonly overlayRoot = document.getElementById('overlay') as HTMLElement;
  private readonly toastRoot = document.getElementById('toasts') as HTMLElement;
  private screen: Screen | null = null;
  private readonly overlays: Overlay[] = [];
  private readonly covers = new ResizeObserver(() => this.measureCovers());
  /** Troca de tela pedida pela sala; aplicada entre quadros, nunca no meio de um. */
  private pending: AppState | null = null;
  private last = 0;

  constructor(parts: AppParts) {
    this.settings = parts.settings;
    this.economy = parts.economy;
    this.audio = parts.audio;
    this.input = parts.input;
    this.stage = parts.stage;
    this.portraits = parts.portraits;

    this.flow.onChange((state) => this.mount(state));
    this.settings.events.on('change', () => this.applyGraphics());
    window.addEventListener('resize', () => {
      this.stage.resize();
      this.measureCovers();
    });
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') this.escape();
    });
  }

  start(): void {
    this.applyGraphics();
    this.go('home');
    requestAnimationFrame((now) => {
      this.last = now;
      this.loop(now);
    });
  }

  go(state: AppState): void {
    this.pending = null;
    this.flow.go(state);
  }

  // ------------------------------------------------------------------ sala

  /** Nome e visual com que esta pessoa entra nas salas. */
  roomProfile(): RoomProfile {
    const { name, equipped } = this.economy.profile;
    return { name, loadout: equipped };
  }

  /** Entra numa sala (local ou online) e deixa a sala conduzir as telas. */
  enterRoom(connect: Connect, entry: EntryCommand): RoomSession {
    this.leaveRoom();
    const session = new RoomSession(connect);
    this.session = session;
    session.events.on('room', (room) => {
      if (room.stage === 'lobby') this.request('lobby');
    });
    session.events.on('match', (match) => {
      if (match) this.request(match.phase === 'over' ? 'podium' : 'match');
    });
    session.events.on('error', (code) => {
      this.audio.play('deny');
      this.toast(ROOM_ERRORS[code], 'bad');
    });
    session.events.on('closed', (reason) => {
      if (this.session !== session) return;
      this.session = null;
      this.toast(reason === 'removed' ? 'Você foi removido da sala.' : 'A conexão com o servidor caiu.', 'bad');
      if (this.flow.current !== 'play') this.request('home');
    });
    session.enter(entry);
    return session;
  }

  leaveRoom(): void {
    this.session?.leave();
    this.session = null;
    this.snap = null;
  }

  private request(state: AppState): void {
    if (this.flow.current !== state) this.pending = state;
    else this.pending = null;
  }

  // ---------------------------------------------------------------- quadro

  private loop(now: number): void {
    requestAnimationFrame((next) => this.loop(next));
    const dt = Math.min(MAX_DT, Math.max(0, (now - this.last) / 1000));
    this.last = now;

    this.snap = this.session?.frame(dt) ?? null;
    if (this.pending) this.applyPending(this.pending);
    this.screen?.frame?.(dt);
    this.stage.frame(dt);
    this.portraits.work();
  }

  private applyPending(state: AppState): void {
    this.pending = null;
    if (this.flow.can(state)) this.flow.go(state);
    // Nunca em silêncio: um pedido ignorado aparece para a pessoa como tela travada.
    else console.error(`A sala pediu "${state}", mas não se vai para lá a partir de "${this.flow.current}"`);
  }

  private mount(state: AppState): void {
    if (state === 'boot') return;
    this.closeOverlays();
    this.screen?.dispose?.();
    this.covers.disconnect();
    Object.assign(this.stage.insets, { left: 0, right: 0, top: 0, bottom: 0 });
    this.input.capture = false;
    this.input.release();

    this.screen = SCREENS[state](this);
    this.screenRoot.replaceChildren(this.screen.el);
    for (const el of this.screen.el.querySelectorAll('[data-cover]')) this.covers.observe(el);
    this.measureCovers();
  }

  /** Mede o que a interface tapa, para a câmera enquadrar no espaço que sobra. */
  private measureCovers(): void {
    const insets = { left: 0, right: 0, top: 0, bottom: 0 };
    const [w, h_] = [window.innerWidth, window.innerHeight];
    for (const el of this.screenRoot.querySelectorAll('[data-cover]')) {
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      const centered = Math.abs(box.left + box.width / 2 - w / 2) < w * 0.08;
      if (centered || box.width > w * 0.7) {
        if (box.top + box.height / 2 > h_ / 2) insets.bottom = Math.max(insets.bottom, h_ - box.top);
        else insets.top = Math.max(insets.top, box.bottom);
      } else if (box.left + box.width / 2 > w / 2) insets.right = Math.max(insets.right, w - box.left);
      else insets.left = Math.max(insets.left, box.right);
    }
    Object.assign(this.stage.insets, insets);
  }

  private applyGraphics(): void {
    const { quality, shake } = this.settings.value.graphics;
    this.stage.configure(quality, shake);
  }

  // ----------------------------------------------------------- sobreposições

  /** Abre algo por cima da tela atual, que continua viva embaixo. */
  openOverlay(el: HTMLElement, onClose?: () => void): void {
    this.input.release();
    this.overlays.push({ el, onClose });
    this.overlayRoot.append(el);
    el.querySelector<HTMLElement>('[data-focus], button')?.focus({ preventScroll: true });
  }

  closeOverlay(): void {
    const top = this.overlays.pop();
    top?.el.remove();
    top?.onClose?.();
  }

  get hasOverlay(): boolean {
    return this.overlays.length > 0;
  }

  private closeOverlays(): void {
    while (this.overlays.length > 0) this.closeOverlay();
  }

  /** Esc fecha o que estiver por cima; sem nada por cima, abre as opções. */
  private escape(): void {
    if (this.hasOverlay) this.closeOverlay();
    else openOptions(this);
  }

  confirm(o: { title: string; text: string; yes: string; no: string }, onYes: () => void): void {
    this.openOverlay(
      h(
        'div', { class: 'scrim' },
        h(
          'div', { class: 'panel dialog', role: 'alertdialog', 'aria-label': o.title },
          h('header', null, h('h2', null, o.title)),
          h('div', { class: 'scroll' }, h('p', null, o.text)),
          h(
            'footer', null,
            button({ label: o.no, onClick: () => this.closeOverlay(), attrs: { 'data-focus': true } }),
            button({
              label: o.yes, tone: 'primary',
              onClick: () => {
                this.closeOverlay();
                onYes();
              },
            }),
          ),
        ),
      ),
    );
  }

  /** Aviso curto no alto da tela. */
  toast(text: string, tone: 'plain' | 'good' | 'bad' = 'plain', image?: HTMLElement): void {
    const el = h('div', { class: `toast ${tone === 'plain' ? '' : `is-${tone}`}` }, image, text);
    this.toastRoot.append(el);
    while (this.toastRoot.children.length > 3) this.toastRoot.firstElementChild?.remove();
    setTimeout(() => el.remove(), 3200);
  }
}
