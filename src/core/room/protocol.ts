import type { MatchHeader } from '../match/match.ts';
import type { RoundSnapshot } from '../minigame/round.ts';
import type { GameEvent } from '../sim/types.ts';

/**
 * Versão da conversa entre cliente e servidor. Suba a cada mudança que uma
 * página antiga, guardada em cache no celular, não entenderia.
 */
export const PROTOCOL = 2;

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
  /** Quem controla este lugar; null para bots. */
  client: string | null;
  /** A pessoa caiu ou saiu do app: o lugar é dela, e um bot joga até a volta. */
  away: boolean;
}

export type RoomKind = 'local' | 'private' | 'public';

export interface RoomInfo {
  code: string;
  kind: RoomKind;
  stage: 'lobby' | 'match';
  /** Quem é o anfitrião; null em sala pública. */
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
  | 'bad-message'
  /** O lugar que se tentou retomar não existe mais. */
  | 'gone';

/** Pedidos que uma pessoa faz dentro de uma sala. */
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
  | { t: 'input'; seat: string; x: number; y: number; press: number; n: number }
  /** Trocou de app (`on`) ou voltou, com a conexão ainda viva. */
  | { t: 'away'; on: boolean }
  | { t: 'leave' };

/** Pedidos feitos antes de estar numa sala. */
export type EntryCommand =
  | { t: 'create'; profile: Profile }
  | { t: 'join'; code: string; profile: Profile }
  | { t: 'quick'; profile: Profile };

/** Pedidos sobre a própria conexão, dentro ou fora de uma sala. */
export type LinkCommand =
  /** Volta ao lugar guardado depois de perder a conexão. */
  | { t: 'resume'; token: string }
  /** Mede o atraso e prova que a conexão está viva. `at` volta igual. */
  | { t: 'ping'; at: number };

export type ClientMessage = RoomCommand | EntryCommand | LinkCommand;

export type ServerMessage =
  /** Quem você é nesta sala. `token` é segredo seu: com ele se volta ao lugar. */
  | { t: 'welcome'; client: string; token: string }
  | { t: 'room'; room: RoomInfo }
  | { t: 'match'; match: MatchHeader | null }
  /** `at` é o relógio da sala, em segundos: base para interpolar. */
  | { t: 'snap'; at: number; snap: RoundSnapshot; events: GameEvent[] }
  | { t: 'error'; code: RoomErrorCode }
  | { t: 'pong'; at: number }
  /** A sala acabou para você. */
  | { t: 'closed'; reason: CloseReason };

/**
 * removed  = o anfitrião tirou você
 * lost     = a conexão caiu e não deu para voltar
 * moved    = a sala foi aberta em outra aba
 * outdated = a página é de uma versão antiga do jogo
 */
export type CloseReason = 'removed' | 'lost' | 'moved' | 'outdated';

export const NAME_LIMIT = 14;
const TOKEN_LIMIT = 64;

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
    case 'away':
      return typeof raw.on === 'boolean' ? { t: raw.t, on: raw.on } : null;
    case 'resume': {
      const { token } = raw;
      return typeof token === 'string' && token.length <= TOKEN_LIMIT ? { t: 'resume', token } : null;
    }
    case 'ping':
      return isFiniteNumber(raw.at) ? { t: 'ping', at: raw.at } : null;
    case 'config':
      return isFiniteNumber(raw.rounds) ? { t: 'config', rounds: raw.rounds } : null;
    case 'remove':
      return typeof raw.seat === 'string' ? { t: 'remove', seat: raw.seat } : null;
    case 'input': {
      const { seat, x, y, press, n } = raw;
      if (typeof seat !== 'string' || !isFiniteNumber(x) || !isFiniteNumber(y)) return null;
      if (!isFiniteNumber(press) || press < 0 || !isFiniteNumber(n)) return null;
      return { t: 'input', seat, x, y, press, n };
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
