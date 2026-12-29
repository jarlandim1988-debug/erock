import type { Loadout } from '../core/room/protocol.ts';
import { cleanName } from '../core/room/protocol.ts';
import { CATALOG, DEFAULT_LOADOUT, itemById, type Slot } from './catalog.ts';
import { asBoolean, asCount, asRecord, asString, asStrings, parseJson } from './read.ts';

/** Tudo o que é do jogador e precisa sobreviver ao fechar do jogo (menos configurações). */
export interface Profile {
  /** Versão do formato, para migrações futuras. */
  version: 1;
  name: string;
  coins: number;
  /** Ids de itens possuídos. */
  owned: string[];
  equipped: Loadout;
  /** Itens ganhos que ainda não foram vistos: alimentam o selo "novo". */
  unseen: string[];
  tutorialDone: boolean;
  /** Última partida paga. */
  lastMatch: string;
  stats: {
    matches: number;
    wins: number;
    podiums: number;
    roundWins: number;
    hits: number;
    kos: number;
    seconds: number;
  };
  rewards: {
    /** `last` é o dia (AAAA-MM-DD) do último resgate. */
    login: { last: string; streak: number };
    /** Progresso que zera à meia-noite. */
    day: { key: string; seconds: number; missions: Record<string, number>; claimed: string[] };
    /** Conquistas já resgatadas (permanentes). */
    claimed: string[];
  };
}

const STARTING_COINS = 150;
const STARTER_ITEMS = CATALOG.filter((item) => item.unlock.by === 'start').map((item) => item.id as string);

export function newProfile(name: string): Profile {
  return {
    version: 1,
    name,
    coins: STARTING_COINS,
    owned: [...STARTER_ITEMS],
    equipped: { ...DEFAULT_LOADOUT },
    unseen: [],
    tutorialDone: false,
    lastMatch: '',
    stats: { matches: 0, wins: 0, podiums: 0, roundWins: 0, hits: 0, kos: 0, seconds: 0 },
    rewards: {
      login: { last: '', streak: 0 },
      day: { key: '', seconds: 0, missions: {}, claimed: [] },
      claimed: [],
    },
  };
}

/**
 * Lê um perfil salvo. Aceita formato antigo, incompleto, corrompido ou editado
 * à mão: aproveita o que faz sentido e completa o resto.
 */
export function parseProfile(raw: string | null, fallbackName = 'Jogador'): Profile {
  const base = newProfile(fallbackName);
  const data = asRecord(parseJson(raw));
  const stats = asRecord(data.stats);
  const rewards = asRecord(data.rewards);
  const login = asRecord(rewards.login);
  const day = asRecord(rewards.day);

  const owned = [...new Set([...base.owned, ...asStrings(data.owned).filter((id) => itemById(id))])];
  const equippedRaw = asRecord(data.equipped);
  const wear = (slot: Slot): string => {
    const id = asString(equippedRaw[slot], '');
    return owned.includes(id) && itemById(id)?.slot === slot ? id : base.equipped[slot];
  };

  return {
    version: 1,
    name: cleanName(asString(data.name, fallbackName)),
    coins: asCount(data.coins, base.coins),
    owned,
    equipped: { body: wear('body'), hat: wear('hat'), trail: wear('trail') },
    unseen: asStrings(data.unseen).filter((id) => owned.includes(id)),
    tutorialDone: asBoolean(data.tutorialDone, false),
    lastMatch: asString(data.lastMatch, ''),
    stats: {
      matches: asCount(stats.matches),
      wins: asCount(stats.wins),
      podiums: asCount(stats.podiums),
      roundWins: asCount(stats.roundWins),
      hits: asCount(stats.hits),
      kos: asCount(stats.kos),
      seconds: asCount(stats.seconds),
    },
    rewards: {
      login: { last: asString(login.last, ''), streak: asCount(login.streak) },
      day: {
        key: asString(day.key, ''),
        seconds: asCount(day.seconds),
        missions: Object.fromEntries(Object.entries(asRecord(day.missions)).map(([id, n]) => [id, asCount(n)])),
        claimed: asStrings(day.claimed),
      },
      claimed: asStrings(rewards.claimed),
    },
  };
}
