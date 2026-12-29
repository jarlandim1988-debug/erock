import type { MinigameDef } from '../core/minigame/minigame.ts';
import { areaInstavel } from './area-instavel/logic.ts';
import { bombaCaotica } from './bomba-caotica/logic.ts';
import { chaoQueCai } from './chao-que-cai/logic.ts';
import { chuvaCaotica } from './chuva-caotica/logic.ts';
import { pistaInsana } from './pista-insana/logic.ts';

/**
 * Catálogo de regras (roda no servidor e no navegador).
 * Minigame novo: crie a pasta, some a ficha aqui e a view em views.ts. Só isso.
 */
export const MINIGAMES: readonly MinigameDef[] = [chaoQueCai, bombaCaotica, pistaInsana, areaInstavel, chuvaCaotica];

export function minigameById(id: string): MinigameDef {
  const def = MINIGAMES.find((m) => m.id === id);
  if (!def) throw new Error(`Minigame desconhecido: ${id}`);
  return def;
}
