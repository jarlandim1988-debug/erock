import { describe, expect, test } from 'vitest';
import { itemById } from '../../src/meta/catalog.ts';
import { owns } from '../../src/meta/inventory.ts';
import { newProfile, type Profile } from '../../src/meta/profile.ts';
import { claim, countReady, listRewards, recordMatch, type MatchSummary, type RewardCard } from '../../src/meta/rewards.ts';

const at = (day: number, hour = 12) => new Date(2026, 11, day, hour, 0, 0);
const start = () => newProfile('Bia');
const group = (p: Profile, now: Date, name: RewardCard['group']) => listRewards(p, now).filter((r) => r.group === name);
const loginCard = (p: Profile, now: Date) => group(p, now, 'login').find((r) => r.state !== 'claimed') as RewardCard;

const take = (p: Profile, id: string, now: Date): Profile => {
  const result = claim(p, id, now);
  if (!result.ok) throw new Error(`${id}: ${result.error}`);
  return result.value.profile;
};
const claimLogin = (p: Profile, now: Date): Profile => {
  const ready = group(p, now, 'login').find((r) => r.state === 'ready');
  if (!ready) throw new Error('login não disponível');
  return take(p, ready.id, now);
};

let played = 0;
const summary = (over: Partial<MatchSummary> = {}): MatchSummary => ({
  id: `partida${++played}`,
  place: 2, players: 6, rounds: 5, roundWins: 1, hits: 4, kos: 2, seconds: 240, ...over,
});

describe('login diário', () => {
  test('rende uma vez por dia', () => {
    const day1 = claimLogin(start(), at(1));
    expect(day1.coins).toBeGreaterThan(start().coins);
    expect(group(day1, at(1, 23), 'login').some((r) => r.state === 'ready')).toBe(false);
    expect(group(day1, at(2, 0), 'login').some((r) => r.state === 'ready')).toBe(true);
  });

  test('dias seguidos aumentam a sequência; pular um dia recomeça', () => {
    let p = claimLogin(start(), at(1));
    p = claimLogin(p, at(2));
    expect(p.rewards.login.streak).toBe(2);
    p = claimLogin(p, at(4));
    expect(p.rewards.login.streak).toBe(1);
  });

  test('a virada do mês conta como dia seguido', () => {
    const p = claimLogin(claimLogin(start(), at(31)), new Date(2027, 0, 1, 8));
    expect(p.rewards.login.streak).toBe(2);
  });

  test('o sétimo dia seguido dá um item exclusivo', () => {
    let p = start();
    for (let day = 1; day <= 7; day++) p = claimLogin(p, at(day));
    const gained = p.owned.filter((id) => !start().owned.includes(id));
    expect(gained).toHaveLength(1);
    expect(itemById(gained[0] as string)?.unlock.by).toBe('reward');
  });

  test('repetir o ciclo paga em moedas o item que já é seu', () => {
    let p = start();
    for (let day = 1; day <= 13; day++) p = claimLogin(p, at(day));
    const before = p.coins;
    p = claimLogin(p, at(14));
    expect(p.coins).toBeGreaterThan(before + 200);
  });
});

describe('missões do dia', () => {
  test('são três, as mesmas o dia todo, e trocam no dia seguinte', () => {
    const ids = (day: number) => group(start(), at(day), 'missoes').map((r) => r.id);
    expect(ids(1)).toHaveLength(3);
    expect(new Set(ids(1)).size).toBe(3);
    expect(ids(1)).toEqual(ids(1));
    expect(new Set([1, 2, 3, 4, 5].map((d) => ids(d).join())).size).toBeGreaterThanOrEqual(3);
  });

  test('avançam com as partidas, liberam o prêmio uma única vez e zeram no outro dia', () => {
    const now = at(1);
    let p = start();
    for (let i = 0; i < 12; i++) p = recordMatch(p, summary({ place: 1, roundWins: 3, hits: 10, kos: 5 }), now).profile;
    const missions = group(p, now, 'missoes');
    expect(missions.every((m) => m.state === 'ready' && m.progress === m.goal)).toBe(true);
    const first = missions[0] as RewardCard;
    const paid = take(p, first.id, now);
    expect(paid.coins).toBe(p.coins + (first.prize.coins ?? 0));
    expect(claim(paid, first.id, now)).toEqual({ ok: false, error: 'claimed' });
    expect(group(paid, at(2), 'missoes').every((m) => m.progress === 0 && m.state === 'locked')).toBe(true);
  });
});

describe('tempo jogado', () => {
  test('libera por minutos do dia e recomeça no dia seguinte', () => {
    const now = at(1);
    let p = start();
    expect(group(p, now, 'tempo').every((r) => r.state === 'locked')).toBe(true);
    p = recordMatch(p, summary({ seconds: 11 * 60 }), now).profile;
    const [first, second] = group(p, now, 'tempo');
    expect(first?.state).toBe('ready');
    expect(second?.state).toBe('locked');
    p = take(p, first?.id as string, now);
    expect(group(p, now, 'tempo')[0]?.state).toBe('claimed');
    expect(group(p, at(2), 'tempo')[0]).toMatchObject({ state: 'locked', progress: 0 });
  });
});

describe('conquistas', () => {
  test('a primeira partida já libera um item, para mostrar como o jogo recompensa', () => {
    const p = recordMatch(start(), summary(), at(1)).profile;
    const ready = group(p, at(1), 'conquistas').filter((r) => r.state === 'ready');
    expect(ready).toHaveLength(1);
    const item = ready[0]?.prize.item as string;
    expect(owns(take(p, ready[0]?.id as string, at(1)), item)).toBe(true);
  });

  test('vitórias acumulam entre dias', () => {
    let p = start();
    p = recordMatch(p, summary({ place: 1 }), at(1)).profile;
    p = recordMatch(p, summary({ place: 1 }), at(5)).profile;
    expect(p.stats).toMatchObject({ matches: 2, wins: 2, roundWins: 2, hits: 8, kos: 4 });
  });

  test('recompensa trancada ou inexistente não é paga', () => {
    const locked = group(start(), at(1), 'conquistas')[0]?.id as string;
    expect(claim(start(), locked, at(1))).toEqual({ ok: false, error: 'locked' });
    expect(claim(start(), 'conquista:inventada', at(1))).toEqual({ ok: false, error: 'unknown' });
  });
});

describe('fim de partida', () => {
  test('o extrato mostrado soma exatamente o que entrou na carteira', () => {
    const { profile, payout } = recordMatch(start(), summary(), at(1));
    expect(payout.lines.reduce((sum, l) => sum + l.coins, 0)).toBe(payout.total);
    expect(profile.coins).toBe(start().coins + payout.total);
  });

  test('vencer paga mais que terminar em último; participar sempre paga algo', () => {
    const paid = (place: number) => recordMatch(start(), summary({ place, roundWins: 0, kos: 0 }), at(1)).payout.total;
    expect(paid(1)).toBeGreaterThan(paid(6));
    expect(paid(6)).toBeGreaterThan(0);
  });

  test('partida mais longa paga mais', () => {
    const paid = (rounds: number) => recordMatch(start(), summary({ rounds }), at(1)).payout.total;
    expect(paid(10)).toBeGreaterThan(paid(3));
  });
});

test('o selo de notificação conta exatamente o que dá para resgatar', () => {
  expect(countReady(start(), at(1))).toBe(1); // login do dia
  const claimed = claimLogin(start(), at(1));
  expect(countReady(claimed, at(1))).toBe(0);
  const played = recordMatch(claimed, summary(), at(1)).profile;
  expect(countReady(played, at(1))).toBe(listRewards(played, at(1)).filter((r) => r.state === 'ready').length);
  expect(countReady(played, at(1))).toBeGreaterThan(0);
  expect(loginCard(claimed, at(1)).state).toBe('locked');
});
