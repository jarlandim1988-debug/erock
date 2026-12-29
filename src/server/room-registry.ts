import { randomInt } from 'node:crypto';
import type { ServerMessage } from '../core/room/protocol.ts';
import { NETWORK_SNAPSHOT_EVERY, Room, type RoomKind } from '../core/room/room.ts';
import { TICK } from '../core/sim/tuning.ts';
import { cleanLoadout, randomLoadout } from '../meta/catalog.ts';
import { MINIGAMES } from '../minigames/catalog.ts';

/** Só consoantes e dígitos inconfundíveis: o código nunca forma palavra nem mistura 0 com O. */
const ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ23456789';
const CODE_LENGTH = 4;
const MAX_ROOMS = 400;
/** Atraso máximo a recuperar de uma vez, em ticks. */
const MAX_CATCH_UP = 6;

export type SendTo = (client: string, message: ServerMessage) => void;

/** Todas as salas do servidor e o relógio que as faz andar. */
export class RoomRegistry {
  private readonly rooms = new Map<string, Room>();
  private readonly send: SendTo;
  private timer: NodeJS.Timeout | null = null;
  private last = 0;
  private debt = 0;

  constructor(send: SendTo) {
    this.send = send;
  }

  get size(): number {
    return this.rooms.size;
  }

  find(code: string): Room | undefined {
    return this.rooms.get(code);
  }

  /** Uma sala pública esperando gente, ou uma nova. */
  quick(): Room | null {
    for (const room of this.rooms.values()) if (room.kind === 'public' && room.isOpen) return room;
    return this.create('public');
  }

  /** null quando o servidor está no limite. */
  create(kind: RoomKind): Room | null {
    if (this.rooms.size >= MAX_ROOMS) return null;
    const room = new Room({
      code: this.freshCode(),
      kind,
      seed: randomInt(1, 2 ** 31),
      minigames: MINIGAMES,
      send: this.send,
      cleanLoadout,
      randomLoadout,
      snapshotEvery: NETWORK_SNAPSHOT_EVERY,
    });
    this.rooms.set(room.code, room);
    this.start();
    return room;
  }

  discardIfEmpty(room: Room): void {
    if (room.isEmpty) this.rooms.delete(room.code);
    if (this.rooms.size === 0) this.stop();
  }

  /** Um relógio só para todas as salas; parado quando não há nenhuma. */
  private start(): void {
    if (this.timer) return;
    this.last = performance.now();
    this.debt = 0;
    this.timer = setInterval(() => this.advance(), TICK * 1000);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private advance(): void {
    const now = performance.now();
    this.debt = Math.min(this.debt + (now - this.last) / 1000, TICK * MAX_CATCH_UP);
    this.last = now;
    while (this.debt >= TICK) {
      this.debt -= TICK;
      for (const room of this.rooms.values()) {
        try {
          room.step(TICK);
        } catch (error) {
          // Uma sala com defeito não pode levar as outras junto.
          console.error(`Sala ${room.code} encerrada por erro`, error);
          this.rooms.delete(room.code);
          room.close();
        }
      }
    }
  }

  private freshCode(): string {
    for (;;) {
      const code = Array.from({ length: CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
      if (!this.rooms.has(code)) return code;
    }
  }
}
