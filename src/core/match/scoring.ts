/** Colocação de um jogador numa rodada ou na partida. */
export interface Placing {
  id: string;
  /** 1 = primeiro. Empates dividem o lugar. */
  place: number;
  points: number;
}

/** Pontos por colocação. O salto do 1º para o 2º premia vencer; o resto mantém todos no jogo. */
const POINTS = [10, 7, 5, 4, 3, 2, 1, 0] as const;

/** Transforma a classificação de uma rodada em pontos. */
export function scoreRound(ranking: readonly (readonly string[])[], multiplier: number): Placing[] {
  const out: Placing[] = [];
  for (const group of ranking) {
    const place = out.length + 1;
    const points = (POINTS[place - 1] ?? 0) * multiplier;
    for (const id of group) out.push({ id, place, points });
  }
  return out;
}

/** Classificação geral: pontos e, no empate, rodadas vencidas. */
export function standings(scores: Record<string, number>, wins: Record<string, number>): Placing[] {
  const rows = Object.entries(scores)
    .map(([id, points]) => ({ id, points, wins: wins[id] ?? 0 }))
    .sort((a, b) => b.points - a.points || b.wins - a.wins);
  return rows.map(({ id, points, wins: won }) => ({
    id,
    place: rows.findIndex((r) => r.points === points && r.wins === won) + 1,
    points,
  }));
}
