import type { PlayerInput } from '../../core/sim/types.ts';
import type { KeyAction, KeyMap, SettingsStore } from '../../meta/settings.ts';
import { screenToWorld } from '../render/framing.ts';

type LocalPlayer = 0 | 1;

/** Zona morta do gamepad na sensibilidade padrão. */
const DEAD_ZONE = 0.2;
const PAD_DASH_BUTTONS = [0, 1, 2, 3, 5, 7];

/**
 * Junta teclado, toque e gamepad num único controle por jogador local.
 *
 * Com uma pessoa só no aparelho, os dois conjuntos de teclas valem para ela.
 * O botão de ação é um contador de apertos (ver PlayerInput.press).
 */
export class InputManager {
  /** Direcional de toque, escrito pela TouchPad. */
  readonly stick = { x: 0, y: 0 };
  /** Só durante a partida as teclas do jogo deixam de rolar a página ou clicar botões. */
  capture = false;

  private readonly settings: SettingsStore;
  private readonly held = new Set<string>();
  private readonly presses: [number, number] = [0, 0];
  private readonly padHeld = new Map<number, boolean>();

  constructor(settings: SettingsStore) {
    this.settings = settings;
    window.addEventListener('keydown', (event) => this.keyDown(event));
    window.addEventListener('keyup', (event) => this.held.delete(event.code));
    // Trocar de aba com a tecla apertada deixaria o boneco andando sozinho.
    window.addEventListener('blur', () => this.release());
  }

  /** Aperto do botão de ação vindo do toque. */
  tapDash(): void {
    this.presses[0]++;
  }

  release(): void {
    this.held.clear();
    this.stick.x = this.stick.y = 0;
  }

  /** Controle de um jogador local, já no sistema do mundo. `yaw` é a rotação da câmera. */
  read(player: LocalPlayer, alone: boolean, yaw: number): PlayerInput {
    const pads = this.readPads(player, alone);
    let { x, y } = this.fromKeys(player);
    if (alone) {
      const other = this.fromKeys(1);
      x += other.x;
      y += other.y;
    }
    if (player === 0) {
      x += this.stick.x;
      y += this.stick.y;
    }
    x += pads.x;
    y += pads.y;
    const length = Math.hypot(x, y);
    const fit = length > 1 ? 1 / length : 1;
    return { ...screenToWorld(x * fit, y * fit, yaw), press: this.presses[player] + (alone ? this.presses[1] : 0) };
  }

  private keyDown(event: KeyboardEvent): void {
    if (event.target instanceof HTMLInputElement && event.target.type === 'text') return;
    const { keys } = this.settings.value.controls;
    const player = ([0, 1] as const).find((p) => Object.values(keys[p]).includes(event.code));
    if (player === undefined || !this.capture) return;
    event.preventDefault();
    if (event.repeat) return;
    this.held.add(event.code);
    if (keys[player].dash === event.code) this.presses[player]++;
  }

  private fromKeys(player: LocalPlayer): { x: number; y: number } {
    const map: KeyMap = this.settings.value.controls.keys[player];
    const on = (action: KeyAction): number => (this.held.has(map[action]) ? 1 : 0);
    return { x: on('right') - on('left'), y: on('down') - on('up') };
  }

  private readPads(player: LocalPlayer, alone: boolean): { x: number; y: number } {
    const pads = [...(navigator.getGamepads?.() ?? [])].filter((pad): pad is Gamepad => pad !== null && pad.connected);
    const mine = alone ? pads : pads.slice(player, player + 1);
    const { sensitivity } = this.settings.value.controls;
    let x = 0;
    let y = 0;
    for (const pad of mine) {
      const [ax = 0, ay = 0] = pad.axes;
      const reach = Math.hypot(ax, ay);
      if (reach > DEAD_ZONE / sensitivity) {
        const gain = Math.min(1, reach * sensitivity) / reach;
        x += ax * gain;
        y += ay * gain;
      }
      const pressed = PAD_DASH_BUTTONS.some((b) => pad.buttons[b]?.pressed);
      if (pressed && !this.padHeld.get(pad.index)) this.presses[player]++;
      this.padHeld.set(pad.index, pressed);
    }
    return { x, y };
  }
}

/** Vibra o aparelho, se houver suporte e a pessoa não tiver desligado. */
export function buzz(settings: SettingsStore, pattern: number | number[]): void {
  if (!settings.value.controls.vibration) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Alguns navegadores bloqueiam dentro de iframes: sem vibração, sem drama.
  }
}
