import type { SettingsStore } from '../../meta/settings.ts';
import { h } from '../ui/dom.ts';
import type { InputManager } from './input.ts';

/** Quanto arrastar (px) para correr na velocidade máxima, na sensibilidade 1. */
const FULL_REACH = 54;

/** O aparelho é de toque? (não basta ter tela de toque: notebook com mouse usa teclado) */
export const prefersTouch = (): boolean => matchMedia('(pointer: coarse)').matches;

/**
 * Direcional que nasce onde o dedo encosta + botão de ação.
 * O direcional não tem lugar fixo de propósito: ninguém olha para o polegar.
 */
export function createTouchPad(input: InputManager, settings: SettingsStore): HTMLElement {
  const knob = h('div', { class: 'stick-knob' });
  const base = h('div', { class: 'stick-base' }, knob);
  const zone = h('div', { class: 'stick-zone' }, base);
  const dash = h('button', { class: 'dash-button', type: 'button', 'aria-label': 'Investida' }, 'Empurra!');

  let pointer: number | null = null;
  let origin = { x: 0, y: 0 };

  const move = (event: PointerEvent): void => {
    if (event.pointerId !== pointer) return;
    const dx = event.clientX - origin.x;
    const dy = event.clientY - origin.y;
    const reach = FULL_REACH / settings.value.controls.sensitivity;
    const length = Math.hypot(dx, dy);
    const fit = length > reach ? reach / length : 1;
    input.stick.x = (dx * fit) / reach;
    input.stick.y = (dy * fit) / reach;
    const shown = Math.min(1, length / reach) * FULL_REACH;
    const angle = Math.atan2(dy, dx);
    knob.style.transform = `translate(${Math.cos(angle) * shown}px, ${Math.sin(angle) * shown}px)`;
  };
  const release = (event: PointerEvent): void => {
    if (event.pointerId !== pointer) return;
    pointer = null;
    input.stick.x = input.stick.y = 0;
    knob.style.transform = '';
    base.classList.remove('is-held');
    base.style.translate = '';
  };

  zone.addEventListener('pointerdown', (event) => {
    if (pointer !== null) return;
    event.preventDefault();
    pointer = event.pointerId;
    zone.setPointerCapture(event.pointerId);
    origin = { x: event.clientX, y: event.clientY };
    const rest = base.getBoundingClientRect();
    base.style.translate = `${origin.x - (rest.left + rest.width / 2)}px ${origin.y - (rest.top + rest.height / 2)}px`;
    base.classList.add('is-held');
  });
  zone.addEventListener('pointermove', move);
  zone.addEventListener('pointerup', release);
  zone.addEventListener('pointercancel', release);

  // pointerdown, e não click: a investida tem de sair no toque, não ao soltar.
  dash.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    input.tapDash();
    dash.classList.add('is-down');
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const) {
    dash.addEventListener(type, () => dash.classList.remove('is-down'));
  }

  const pad = h('div', { class: 'touch-pad' }, zone, dash);
  pad.classList.toggle('is-left-handed', settings.value.controls.leftHanded);
  pad.addEventListener('contextmenu', (event) => event.preventDefault());
  return pad;
}
