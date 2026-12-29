import { StateMachine } from '../../core/lib/fsm.ts';
import type { RoundSnapshot } from '../../core/minigame/round.ts';
import type { CloseReason, EntryCommand, Profile as RoomProfile, RoomErrorCode } from '../../core/room/protocol.ts';
import type { Economy } from '../../meta/economy.ts';
import type { SettingsStore } from '../../meta/settings.ts';
import type { AudioEngine } from '../audio/audio.ts';
import type { InputManager } from '../input/input.ts';
import { readInvite } from '../net/invite.ts';
import { browserPage } from '../net/page-life.ts';
import { seatMemory } from '../net/seat-memory.ts';
import { serverUrl } from '../net/server-url.ts';
import type { ServerWatch } from '../net/server-watch.ts';
import { RoomSession } from '../net/session.ts';
import { socketTransport } from '../net/socket-transport.ts';
import type { Connect } from '../net/transport.ts';
import type { Portraits } from '../render/portraits.ts';
import type { Stage } from '../render/stage.ts';
import { openOptions } from '../screens/options.ts';
import { SCREENS } from '../screens/index.ts';
import { openWaiting, type Waiting } from '../screens/waiting.ts';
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
  server: ServerWatch;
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
  gone: 'Essa sala já acabou.',
};

const ROOM_ENDED: Record<Exclude<CloseReason, 'outdated'>, string> = {
  removed: 'Você foi removido da sala.',
  lost: 'A conexão caiu e não deu para voltar à sala.',
  moved: 'Você abriu esta sala em outra aba. Ela continua por lá.',
};

/** Espera curta o bastante para nem mostrar o painel. */
const BLINK_MS = 350;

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
  readonly server: ServerWatch;
  readonly flow = new StateMachine<AppState>('boot', APP_FLOW);

  session: RoomSession | null = null;
  /** Estado da rodada neste quadro, já interpolado. */
  snap: RoundSnapshot | null = null;
  /** Segundos jogados na partida atual (conta para as recompensas por tempo). */
  matchSeconds = 0;
  /** Código da sala para a qual a pessoa foi convidada por link. */
  invite: string | null = null;

  private readonly screenRoot = document.getElementById('screen') as HTMLElement;
  private readonly overlayRoot = document.getElementById('overlay') as HTMLElement;
  private readonly toastRoot = document.getElementById('toasts') as HTMLElement;
  private readonly banner = document.getElementById('banner') as HTMLElement;
  private screen: Screen | null = null;
  private readonly overlays: Overlay[] = [];
  private readonly covers = new ResizeObserver(() => this.measureCovers());
  /** Troca de tela pedida pela sala; aplicada entre quadros, nunca no meio de um. */
  private pending: AppState | null = null;
  /** Partida em exibição. Se a sala já estiver em outra, a tela é refeita. */
  private shownMatch = '';
  private last = 0;

  constructor(parts: AppParts) {
    this.settings = parts.settings;
    this.economy = parts.economy;
    this.audio = parts.audio;
    this.input = parts.input;
    this.stage = parts.stage;
    this.portraits = parts.portraits;
    this.server = parts.server;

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

  /** Abre o jogo. Com convite, na tela de entrar; com um lugar guardado, de volta à sala. */
  start(): void {
    this.applyGraphics();
    // Já acorda o servidor (se ele dorme) enquanto a pessoa ainda escolhe o que fazer.
    this.server.check();
    const seat = seatMemory.recall();
    this.invite = readInvite(location.hash);
    if (this.invite || seat) this.go('play');
    else this.go('home');
    if (seat && !this.invite) this.comeBack(seat);
    window.addEventListener('hashchange', () => this.openInvite(readInvite(location.hash)));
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

  /**
   * Entra numa sala online. Se o servidor estiver dormindo, espera com a pessoa
   * até ele acordar. Sem servidor nenhum, `instead` diz o que fazer.
   */
  async enterOnline(entry: EntryCommand, instead?: () => void): Promise<void> {
    let panel: Waiting | null = null;
    let gaveUp = false;
    const describe = (): [string, string] =>
      this.server.state === 'waking'
        ? ['Acordando o servidor', 'Ele dorme quando ninguém está jogando. Leva até um minuto, e só na primeira vez.']
        : ['Procurando o servidor', 'Só um instante.'];
    const late = setTimeout(() => {
      const [title, text] = describe();
      panel = openWaiting(this, { title, text, cancel: 'Deixar para lá', onCancel: () => (gaveUp = true) });
    }, BLINK_MS);
    const off = this.server.events.on('change', () => panel?.say(...describe()));
    const found = await this.server.ready();
    clearTimeout(late);
    off();
    (panel as Waiting | null)?.close();
    // Desistiu, ou já foi para outra tela.
    if (gaveUp || this.flow.current !== 'play') return;
    if (found) this.enterRoom(this.overSocket(), entry);
    else if (instead) instead();
    else this.toast('O servidor online não respondeu. Tente de novo daqui a pouco.', 'bad');
  }

  /** A página recarregou no meio de uma sala: volta para o lugar guardado. */
  private comeBack(token: string): void {
    const session = this.enterRoom(this.overSocket(token), null);
    const panel = openWaiting(this, {
      title: 'Voltando para a sala', text: 'Seu lugar está guardado.', cancel: 'Desistir',
      onCancel: () => {
        this.leaveRoom();
        this.go('home');
      },
    });
    session.events.on('room', () => panel.close());
    session.events.on('closed', () => panel.close());
  }

  /** Um link de convite foi aberto com o jogo já rodando. */
  private openInvite(code: string | null): void {
    if (!code) return;
    if (this.session) {
      this.toast(`Saia desta sala para entrar na ${code}.`);
      return;
    }
    this.invite = code;
    if (this.flow.current === 'play') return this.mount('play');
    if (!this.flow.can('play')) this.go('home');
    this.go('play');
  }

  private overSocket(resume?: string): Connect {
    return socketTransport(serverUrl(), { page: browserPage, keep: seatMemory, resume });
  }

  /** Entra numa sala (local ou online) e deixa a sala conduzir as telas. Sem `entry`, retoma um lugar. */
  enterRoom(connect: Connect, entry: EntryCommand | null): RoomSession {
    this.leaveRoom();
    const session = new RoomSession(connect);
    const returning = entry === null;
    this.session = session;
    session.events.on('room', (room) => {
      this.forgetInvite();
      if (room.stage === 'lobby') this.request('lobby');
    });
    session.events.on('match', (match) => {
      if (!match) return;
      const target = match.phase === 'over' ? 'podium' : 'match';
      const stale = this.flow.current === target && match.id !== this.shownMatch;
      this.shownMatch = match.id;
      this.request(target);
      if (stale) this.pending = target;
    });
    session.events.on('link', (up) => {
      this.banner.hidden = up;
      if (up) this.toast('De volta à sala!', 'good');
    });
    session.events.on('error', (code) => {
      this.audio.play('deny');
      this.toast(ROOM_ERRORS[code], 'bad');
    });
    session.events.on('closed', (reason) => {
      if (this.session !== session) return;
      this.session = null;
      this.banner.hidden = true;
      if (this.flow.current !== 'play') this.request('home');
      if (reason === 'outdated') this.askReload();
      else if (returning && reason === 'lost') this.toast('Aquela sala já acabou.');
      else this.toast(ROOM_ENDED[reason], 'bad');
    });
    if (entry) session.enter(entry);
    return session;
  }

  leaveRoom(): void {
    this.session?.leave();
    this.session = null;
    this.snap = null;
    this.banner.hidden = true;
  }

  /** O convite já foi usado: recarregar a página não deve entrar de novo. */
  private forgetInvite(): void {
    this.invite = null;
    if (readInvite(location.hash)) history.replaceState(null, '', location.pathname + location.search);
  }

  private askReload(): void {
    this.confirm(
      { title: 'O jogo foi atualizado', text: 'Esta página é da versão anterior. Recarregue para jogar online.', yes: 'Recarregar', no: 'Agora não' },
      () => location.reload(),
    );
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
    if (this.flow.current === state) this.mount(state);
    else if (this.flow.can(state)) this.flow.go(state);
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
