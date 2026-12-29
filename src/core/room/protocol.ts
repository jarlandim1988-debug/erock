import type { MatchHeader } from '../match/match.ts';
import type { RoundSnapshot } from '../minigame/round.ts';
import type { GameEvent } from '../sim/types.ts';

/** Itens cosméticos equipados. São ids do catálogo; a simulação nem olha para eles. */
export interface Loadout {
  body: string;
  hat: string;
  trail: string;
}

export interface Profile {
  name: string;
  loadout: Loadout;
}

export interface SeatInfo {
  id: string;
  name: string;
  loadout: Loadout;
  /** Índice da cor que identifica o jogador na sala (0 a 7). */
  color: number;
  bot: boolean;
  ready: boolean;
  /** Conexão que controla este lugar; null para bots. */
  client: string | null;
}

export type RoomKind = 'local' | 'private' | 'public';

export interface RoomInfo {
  code: string;
  kind: RoomKind;
  stage: 'lobby' | 'match';
  /** Conexão do anfitrião; null em sala pública. */
  host: string | null;
  rounds: number;
  seats: SeatInfo[];
  /** Segundos até o início automático (sala pública), no momento do envio. */
  startsIn: number | null;
  paused: boolean;
}

export type RoomErrorCode =
  | 'not-found'
  | 'full'
  | 'in-match'
  | 'not-host'
  | 'not-ready'
  | 'need-players'
  | 'bad-message';

/** Pedidos que uma conexão faz dentro de uma sala. */
export type RoomCommand =
  | { t: 'profile'; profile: Profile }
  | { t: 'ready'; ready: boolean }
  | { t: 'config'; rounds: number }
  | { t: 'addBot' }
  | { t: 'addGuest'; profile: Profile }
  | { t: 'remove'; seat: string }
  | { t: 'start' }
  | { t: 'lobby' }
  | { t: 'pause'; on: boolean }
  | { t: 'input'; seat: string; x: number; y: number; press: number }
  | { t: 'leave' };

/** Pedidos feitos antes de estar numa sala. */
export type EntryCommand =
  | { t: 'create'; profile: Profile }
  | { t: 'join'; code: string; profile: Profile }
  | { t: 'quick'; profile: Profile };

export type ClientMessage = RoomCommand | EntryCommand;

export type ServerMessage =
  | { t: 'welcome'; client: string }
  | { t: 'room'; room: RoomInfo }
  | { t: 'match'; match: MatchHeader | null }
  /** `at` é o relógio da sala, em segundos: base para interpolar. */
  | { t: 'snap'; at: number; snap: RoundSnapshot; events: GameEvent[] }
  | { t: 'error'; code: RoomErrorCode }
  /** A sala acabou para você. */
  | { t: 'closed'; reason: 'removed' | 'lost' };

export const NAME_LIMIT = 14;

/** Nome seguro para exibir: sem caracteres de controle, sem espaço sobrando, nunca vazio. */
export function cleanName(raw: string): string {
  const tidy = raw
    .replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Array.from conta caracteres inteiros: não corta um emoji no meio.
  return Array.from(tidy).slice(0, NAME_LIMIT).join('').trim() || 'Sem Nome';
}

/**
 * Valida uma mensagem vinda da rede. Devolve só campos conhecidos, com os tipos
 * certos, ou null. Nada que um cliente mande chega à sala sem passar por aqui.
 */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (!isRecord(raw)) return null;
  switch (raw.t) {
    case 'create':
    case 'quick':
    case 'profile':
    case 'addGuest': {
      const profile = parseProfile(raw.profile);
      return profile && { t: raw.t, profile };
    }
    case 'join': {
      const profile = parseProfile(raw.profile);
      if (!profile || typeof raw.code !== 'string') return null;
      return { t: 'join', code: raw.code.trim().toUpperCase().slice(0, 8), profile };
    }
    case 'ready':
      return typeof raw.ready === 'boolean' ? { t: 'ready', ready: raw.ready } : null;
    case 'pause':
      return typeof raw.on === 'boolean' ? { t: 'pause', on: raw.on } : null;
    case 'config':
      return isFiniteNumber(raw.rounds) ? { t: 'config', rounds: raw.rounds } : null;
    case 'remove':
      return typeof raw.seat === 'string' ? { t: 'remove', seat: raw.seat } : null;
    case 'input': {
      const { seat, x, y, press } = raw;
      if (typeof seat !== 'string' || !isFiniteNumber(x) || !isFiniteNumber(y)) return null;
      if (!isFiniteNumber(press) || press < 0) return null;
      return { t: 'input', seat, x, y, press };
    }
    case 'addBot':
    case 'start':
    case 'lobby':
    case 'leave':
      return { t: raw.t };
    default:
      return null;
  }
}

function parseProfile(raw: unknown): Profile | null {
  if (!isRecord(raw) || typeof raw.name !== 'string' || !isRecord(raw.loadout)) return null;
  const { body, hat, trail } = raw.loadout;
  if (typeof body !== 'string' || typeof hat !== 'string' || typeof trail !== 'string') return null;
  return { name: cleanName(raw.name), loadout: { body, hat, trail } };
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
