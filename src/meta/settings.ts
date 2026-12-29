import { Emitter } from '../core/lib/emitter.ts';
import { asBoolean, asChoice, asNumber, asRecord, asString, parseJson } from './read.ts';
import type { KeyValueStorage } from './storage.ts';

export const KEY_ACTIONS = ['up', 'down', 'left', 'right', 'dash'] as const;
export type KeyAction = (typeof KEY_ACTIONS)[number];
/** Código físico da tecla (KeyboardEvent.code): funciona em qualquer layout de teclado. */
export type KeyMap = Record<KeyAction, string>;

export const QUALITIES = ['auto', 'baixa', 'media', 'alta'] as const;
export type Quality = (typeof QUALITIES)[number];

export interface Settings {
  audio: {
    /** 0 a 1. */
    music: number;
    sfx: number;
    muted: boolean;
  };
  graphics: {
    /** `auto` começa na alta e desce sozinha se o aparelho não aguentar. */
    quality: Quality;
    shake: boolean;
    showFps: boolean;
  };
  controls: {
    /** 0.5 a 2: quanto maior, menos é preciso arrastar o direcional para correr. */
    sensitivity: number;
    /** Inverte os lados do controle de toque. */
    leftHanded: boolean;
    vibration: boolean;
    /** Teclas do jogador 1 e do jogador 2 (mesmo teclado). */
    keys: readonly [KeyMap, KeyMap];
  };
}

export const DEFAULT_SETTINGS: Settings = {
  audio: { music: 0.6, sfx: 0.8, muted: false },
  graphics: { quality: 'auto', shake: true, showFps: false },
  controls: {
    sensitivity: 1,
    leftHanded: false,
    vibration: true,
    keys: [
      { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', dash: 'Space' },
      { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', dash: 'Enter' },
    ],
  },
};

export function parseSettings(raw: string | null, base: Settings = DEFAULT_SETTINGS): Settings {
  const data = asRecord(parseJson(raw));
  const audio = asRecord(data.audio);
  const graphics = asRecord(data.graphics);
  const controls = asRecord(data.controls);
  const keys = Array.isArray(controls.keys) ? controls.keys : [];
  const keyMap = (player: 0 | 1): KeyMap => {
    const saved = asRecord(keys[player]);
    const fallback = base.controls.keys[player];
    return {
      up: asString(saved.up, fallback.up),
      down: asString(saved.down, fallback.down),
      left: asString(saved.left, fallback.left),
      right: asString(saved.right, fallback.right),
      dash: asString(saved.dash, fallback.dash),
    };
  };
  return {
    audio: {
      music: asNumber(audio.music, base.audio.music, 0, 1),
      sfx: asNumber(audio.sfx, base.audio.sfx, 0, 1),
      muted: asBoolean(audio.muted, base.audio.muted),
    },
    graphics: {
      quality: asChoice(graphics.quality, QUALITIES, base.graphics.quality),
      shake: asBoolean(graphics.shake, base.graphics.shake),
      showFps: asBoolean(graphics.showFps, base.graphics.showFps),
    },
    controls: {
      sensitivity: asNumber(controls.sensitivity, base.controls.sensitivity, 0.5, 2),
      leftHanded: asBoolean(controls.leftHanded, base.controls.leftHanded),
      vibration: asBoolean(controls.vibration, base.controls.vibration),
      keys: [keyMap(0), keyMap(1)],
    },
  };
}

const SETTINGS_KEY = 'erock:config';

/** Preferências com salvamento automático: toda mudança passa por `update`, que já grava. */
export class SettingsStore {
  readonly events = new Emitter<{ change: Settings }>();
  private readonly storage: KeyValueStorage;
  private readonly defaults: Settings;
  private current: Settings;

  /** `defaults` permite adaptar ao aparelho (ex.: quem pede menos movimento começa sem tremor). */
  constructor(storage: KeyValueStorage, defaults: Settings = DEFAULT_SETTINGS) {
    this.storage = storage;
    this.defaults = defaults;
    this.current = parseSettings(storage.read(SETTINGS_KEY), defaults);
  }

  get value(): Settings {
    return this.current;
  }

  update(change: (current: Settings) => Settings): void {
    this.current = change(this.current);
    this.storage.write(SETTINGS_KEY, JSON.stringify(this.current));
    this.events.emit('change', this.current);
  }

  reset(): void {
    this.update(() => this.defaults);
  }

  /** Troca uma tecla. Se ela já era de outra ação, as duas trocam entre si. */
  bindKey(player: 0 | 1, action: KeyAction, code: string): void {
    this.update((s) => {
      const previous = s.controls.keys[player][action];
      const swap = (map: KeyMap): KeyMap =>
        Object.fromEntries(KEY_ACTIONS.map((a) => [a, map[a] === code ? previous : map[a]])) as KeyMap;
      const keys: [KeyMap, KeyMap] = [swap(s.controls.keys[0]), swap(s.controls.keys[1])];
      keys[player] = { ...keys[player], [action]: code };
      return { ...s, controls: { ...s.controls, keys } };
    });
  }
}
