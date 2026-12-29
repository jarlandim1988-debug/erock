import { MemoryStorage, type KeyValueStorage } from '../../meta/storage.ts';

/**
 * localStorage quando dá; memória quando não dá (janela anônima, iframe
 * restrito, cota cheia). O jogo funciona igual, só não lembra na próxima vez.
 */
export class BrowserStorage implements KeyValueStorage {
  private readonly fallback = new MemoryStorage();

  read(key: string): string | null {
    try {
      return window.localStorage.getItem(key) ?? this.fallback.read(key);
    } catch {
      return this.fallback.read(key);
    }
  }

  write(key: string, value: string): void {
    this.fallback.write(key, value);
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Sem armazenamento persistente: a cópia em memória segura até fechar.
    }
  }
}
