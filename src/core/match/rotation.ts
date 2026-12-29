import type { Rng } from '../lib/rng.ts';

/**
 * Sorteia a ordem dos minigames como um baralho: usa todos antes de embaralhar
 * de novo, e não deixa o último de um baralho repetir no começo do outro.
 */
export function buildPlaylist(ids: readonly string[], rounds: number, rng: Rng): string[] {
  const playlist: string[] = [];
  while (playlist.length < rounds) {
    const deck = rng.shuffle(ids);
    if (deck.length > 1 && deck[0] === playlist.at(-1)) deck.push(deck.shift() as string);
    playlist.push(...deck);
  }
  return playlist.slice(0, rounds);
}
