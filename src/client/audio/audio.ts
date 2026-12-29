import type { SettingsStore } from '../../meta/settings.ts';
import { Music, type Track } from './music.ts';
import { SFX, type SfxName } from './sfx.ts';

/** Sons iguais em sequência ficam irritantes: intervalo mínimo entre repetições, em segundos. */
const MIN_GAP = 0.035;

/**
 * Áudio do jogo. O navegador só libera som depois de um gesto da pessoa, então
 * o contexto nasce no primeiro toque; até lá os pedidos são ignorados em silêncio.
 */
export class AudioEngine {
  private readonly settings: SettingsStore;
  private ctx: AudioContext | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private music: Music | null = null;
  private wanted: Track | null = null;
  private readonly lastPlayed = new Map<SfxName, number>();

  constructor(settings: SettingsStore) {
    this.settings = settings;
    settings.events.on('change', () => this.applyVolumes());
    const unlock = (): void => this.unlock();
    for (const type of ['pointerdown', 'keydown', 'touchend'] as const) window.addEventListener(type, unlock);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void this.ctx?.suspend();
      else void this.ctx?.resume();
    });
  }

  play(name: SfxName, options: { volume?: number; pitch?: number } = {}): void {
    const { ctx, sfxBus } = this;
    if (!ctx || !sfxBus || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (now - (this.lastPlayed.get(name) ?? -1) < MIN_GAP) return;
    this.lastPlayed.set(name, now);
    const amp = ctx.createGain();
    amp.gain.value = options.volume ?? 1;
    amp.connect(sfxBus);
    // Uma leve variação de altura evita a sensação de metralhadora.
    SFX[name]({ ctx, out: amp, at: now, pitch: (options.pitch ?? 1) * (0.96 + Math.random() * 0.08) });
    setTimeout(() => amp.disconnect(), 1500);
  }

  playMusic(track: Track | null): void {
    this.wanted = track;
    this.music?.play(track);
  }

  hurry(on: boolean): void {
    this.music?.hurry(on);
  }

  private unlock(): void {
    if (!this.ctx) {
      const Context = window.AudioContext as typeof AudioContext | undefined;
      if (!Context) return;
      const ctx = new Context();
      // Um limitador no fim: oito empurrões juntos não estouram o alto-falante.
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -14;
      limiter.ratio.value = 8;
      limiter.connect(ctx.destination);
      this.sfxBus = ctx.createGain();
      this.musicBus = ctx.createGain();
      this.sfxBus.connect(limiter);
      this.musicBus.connect(limiter);
      this.ctx = ctx;
      this.music = new Music(ctx, this.musicBus);
      this.applyVolumes();
      this.music.play(this.wanted);
    }
    if (this.ctx.state === 'suspended' && !document.hidden) void this.ctx.resume();
  }

  private applyVolumes(): void {
    const { music, sfx, muted } = this.settings.value.audio;
    // Ao quadrado: o ouvido percebe volume em escala não linear.
    if (this.sfxBus) this.sfxBus.gain.value = muted ? 0 : sfx ** 2;
    if (this.musicBus) this.musicBus.gain.value = muted ? 0 : music ** 2 * 0.55;
  }
}
