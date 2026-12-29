import type { Keepsake } from './socket-transport.ts';

const KEY = 'erock:lugar';

/**
 * Lembra o lugar na sala enquanto a aba existir. O celular costuma recarregar
 * a página de quem foi responder uma mensagem: é isto que devolve a pessoa ao jogo.
 */
export const seatMemory: Keepsake & { recall(): string | null } = {
  save: (token) => attempt((store) => store.setItem(KEY, token)),
  clear: () => attempt((store) => store.removeItem(KEY)),
  recall: () => attempt((store) => store.getItem(KEY)) ?? null,
};

/** Alguns navegadores bloqueiam o armazenamento: aí só não dá para voltar depois de recarregar. */
function attempt<T>(use: (store: Storage) => T): T | undefined {
  try {
    return use(window.sessionStorage);
  } catch {
    return undefined;
  }
}
