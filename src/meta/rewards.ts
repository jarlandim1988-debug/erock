import { fail, ok, type Result } from '../core/lib/result.ts';
import { Rng, hashSeed } from '../core/lib/rng.ts';
import { itemById, type Rarity } from './catalog.ts';
import { owns, unlock } from './inventory.ts';
import type { Profile } from './profile.ts';

/** O que uma recompensa entrega: moedas, um item, ou os dois. */
export interface Prize {
  coins?: number;
  item?: string;
}

/** Uma linha da tela de recompensas, pronta para exibir. */
export interface RewardCard {
  id: string;
  group: 'login' | 'missoes' | 'tempo' | 'conquistas';
  title: string;
  progress: number;
  goal: number;
  prize: Prize;
  state: 'locked' | 'ready' | 'claimed';
}

/** O que uma partida terminada conta para a economia. */
export interface MatchSummary {
  /** Identidade da partida: a mesma nunca é paga duas vezes. */
  id: string;
  place: number;
  players: number;
  rounds: number;
  roundWins: number;
  hits: number;
  kos: number;
  /** Tempo de partida, em segundos. */
  seconds: number;
}

// ------------------------------------------------------------------ tabelas

const LOGIN_CYCLE: readonly Prize[] = [
  { coins: 50 },
  { coins: 60 },
  { coins: 75 },
  { coins: 90 },
  { coins: 110 },
  { coins: 140 },
  { coins: 200, item: 'tv' },
];

const PLAYTIME: readonly { minutes: number; coins: number }[] = [
  { minutes: 10, coins: 40 },
  { minutes: 20, coins: 60 },
  { minutes: 40, coins: 100 },
];

interface Mission {
  id: string;
  title: string;
  goal: number;
  coins: number;
  gain: (match: MatchSummary) => number;
}

/** Três destas são sorteadas por dia. */
const MISSIONS: readonly Mission[] = [
  { id: 'partidas', title: 'Jogue 2 partidas', goal: 2, coins: 70, gain: () => 1 },
  { id: 'rodadas', title: 'Jogue 12 rodadas', goal: 12, coins: 70, gain: (m) => m.rounds },
  { id: 'rodadas-vencidas', title: 'Vença 3 rodadas', goal: 3, coins: 90, gain: (m) => m.roundWins },
  { id: 'empurroes', title: 'Acerte 15 empurrões', goal: 15, coins: 80, gain: (m) => m.hits },
  { id: 'tombos', title: 'Derrube 5 adversários', goal: 5, coins: 90, gain: (m) => m.kos },
  { id: 'podio', title: 'Termine 2 vezes no pódio', goal: 2, coins: 100, gain: (m) => (m.place <= 3 ? 1 : 0) },
  { id: 'vitoria', title: 'Vença 1 partida', goal: 1, coins: 120, gain: (m) => (m.place === 1 ? 1 : 0) },
];
const MISSIONS_PER_DAY = 3;

const MILESTONES: readonly { stat: 'matches' | 'wins'; goal: number; title: string; prize: Prize }[] = [
  { stat: 'matches', goal: 1, title: 'Jogue 1 partida', prize: { item: 'festa' } },
  { stat: 'wins', goal: 1, title: 'Vença 1 partida', prize: { coins: 100 } },
  { stat: 'wins', goal: 3, title: 'Vença 3 partidas', prize: { item: 'abacaxi' } },
  { stat: 'wins', goal: 5, title: 'Vença 5 partidas', prize: { coins: 250 } },
  { stat: 'wins', goal: 10, title: 'Vença 10 partidas', prize: { item: 'cangaceiro' } },
  { stat: 'wins', goal: 20, title: 'Vença 20 partidas', prize: { item: 'et' } },
];

/** Prêmio que já é seu vira moedas, para um resgate nunca vir vazio. */
const DUPLICATE_COINS: Record<Rarity, number> = { comum: 60, raro: 200, epico: 400, lendario: 1000 };

// -------------------------------------------------------------------- dias

/** Dia no fuso do jogador, como AAAA-MM-DD. */
export function dayKey(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const yesterdayOf = (now: Date): string => dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));

/** Progresso de hoje; se virou o dia, começa do zero. */
function todayOf(profile: Profile, now: Date): Profile['rewards']['day'] {
  const key = dayKey(now);
  return profile.rewards.day.key === key ? profile.rewards.day : { key, seconds: 0, missions: {}, claimed: [] };
}

const missionsOf = (now: Date): Mission[] =>
  new Rng(hashSeed(`missoes:${dayKey(now)}`)).shuffle(MISSIONS).slice(0, MISSIONS_PER_DAY);

/** Dias seguidos ainda valendo, sem contar o de hoje. Pular um dia zera. */
function streakSoFar(profile: Profile, now: Date): number {
  const { last, streak } = profile.rewards.login;
  if (last === dayKey(now)) return streak - 1;
  return last === yesterdayOf(now) ? streak : 0;
}

// ----------------------------------------------------------------- consulta

/** Todas as recompensas, no estado em que estão agora. */
export function listRewards(profile: Profile, now: Date): RewardCard[] {
  const day = todayOf(profile, now);
  const card = (
    id: string, group: RewardCard['group'], title: string, value: number, goal: number, prize: Prize, claimed: boolean,
  ): RewardCard => {
    const progress = Math.min(value, goal);
    return { id, group, title, progress, goal, prize, state: claimed ? 'claimed' : progress >= goal ? 'ready' : 'locked' };
  };

  return [
    ...loginCards(profile, now),
    ...missionsOf(now).map((m) =>
      card(`missao:${m.id}`, 'missoes', m.title, day.missions[m.id] ?? 0, m.goal, { coins: m.coins }, day.claimed.includes(`missao:${m.id}`)),
    ),
    ...PLAYTIME.map(({ minutes, coins }) =>
      card(`tempo:${minutes}`, 'tempo', `Jogue ${minutes} minutos hoje`, Math.floor(day.seconds / 60), minutes, { coins }, day.claimed.includes(`tempo:${minutes}`)),
    ),
    ...MILESTONES.map(({ stat, goal, title, prize }) => {
      const id = `conquista:${stat}-${goal}`;
      return card(id, 'conquistas', title, profile.stats[stat], goal, prize, profile.rewards.claimed.includes(id));
    }),
  ];
}

function loginCards(profile: Profile, now: Date): RewardCard[] {
  const claimedToday = profile.rewards.login.last === dayKey(now);
  const position = streakSoFar(profile, now) % LOGIN_CYCLE.length;
  return LOGIN_CYCLE.map((prize, i) => {
    const claimed = i < position || (i === position && claimedToday);
    const state = claimed ? 'claimed' : i === position ? 'ready' : 'locked';
    return { id: `login:${i + 1}`, group: 'login', title: `Dia ${i + 1}`, progress: claimed ? 1 : 0, goal: 1, prize, state };
  });
}

export const countReady = (profile: Profile, now: Date): number =>
  listRewards(profile, now).filter((r) => r.state === 'ready').length;

// ------------------------------------------------------------------ resgate

export type ClaimError = 'unknown' | 'locked' | 'claimed';

/** O que de fato entrou na conta (um item repetido vira moedas). */
export interface Granted {
  coins: number;
  item: string | null;
}

export function claim(profile: Profile, id: string, now: Date): Result<{ profile: Profile; granted: Granted }, ClaimError> {
  const card = listRewards(profile, now).find((r) => r.id === id);
  if (!card) return fail('unknown');
  if (card.state !== 'ready') return fail(card.state);
  const { profile: paid, granted } = grant(profile, card.prize);
  return ok({ profile: markClaimed(paid, card, now), granted });
}

function grant(profile: Profile, prize: Prize): { profile: Profile; granted: Granted } {
  let coins = prize.coins ?? 0;
  let item: string | null = null;
  let next = profile;
  if (prize.item) {
    const rarity = itemById(prize.item)?.rarity;
    if (owns(profile, prize.item)) coins += rarity ? DUPLICATE_COINS[rarity] : 0;
    else {
      next = unlock(profile, prize.item);
      item = prize.item;
    }
  }
  return { profile: { ...next, coins: next.coins + coins }, granted: { coins, item } };
}

function markClaimed(profile: Profile, card: RewardCard, now: Date): Profile {
  const { rewards } = profile;
  if (card.group === 'login') {
    const login = { last: dayKey(now), streak: streakSoFar(profile, now) + 1 };
    return { ...profile, rewards: { ...rewards, login } };
  }
  if (card.group === 'conquistas') {
    return { ...profile, rewards: { ...rewards, claimed: [...rewards.claimed, card.id] } };
  }
  const day = todayOf(profile, now);
  return { ...profile, rewards: { ...rewards, day: { ...day, claimed: [...day.claimed, card.id] } } };
}

// ----------------------------------------------------------- fim de partida

export interface Payout {
  total: number;
  /** Extrato para a tela de pódio. */
  lines: { label: string; coins: number }[];
}

/** Moedas por rodada disputada, conforme a colocação final. */
const PLACE_COINS = [10, 7, 5, 3] as const;

/** Paga a partida, soma estatísticas e avança missões e tempo jogado. */
export function recordMatch(profile: Profile, match: MatchSummary, now: Date): { profile: Profile; payout: Payout } {
  // Recarregar a página no pódio volta ao pódio, mas não ao caixa.
  if (match.id === profile.lastMatch) return { profile, payout: { total: 0, lines: [] } };
  const lines = [
    { label: 'Participação', coins: match.rounds * 5 },
    { label: `${match.place}º lugar`, coins: match.rounds * (PLACE_COINS[match.place - 1] ?? 1) },
    { label: `Rodadas vencidas (${match.roundWins})`, coins: match.roundWins * 10 },
    { label: `Tombos causados (${match.kos})`, coins: match.kos * 2 },
  ].filter((line) => line.coins > 0);
  const total = lines.reduce((sum, line) => sum + line.coins, 0);

  const day = todayOf(profile, now);
  const missions = { ...day.missions };
  for (const m of missionsOf(now)) missions[m.id] = Math.min(m.goal, (missions[m.id] ?? 0) + m.gain(match));

  const { stats } = profile;
  return {
    payout: { total, lines },
    profile: {
      ...profile,
      lastMatch: match.id,
      coins: profile.coins + total,
      stats: {
        matches: stats.matches + 1,
        wins: stats.wins + (match.place === 1 ? 1 : 0),
        podiums: stats.podiums + (match.place <= 3 ? 1 : 0),
        roundWins: stats.roundWins + match.roundWins,
        hits: stats.hits + match.hits,
        kos: stats.kos + match.kos,
        seconds: stats.seconds + Math.round(match.seconds),
      },
      rewards: { ...profile.rewards, day: { ...day, seconds: day.seconds + Math.round(match.seconds), missions } },
    },
  };
}
