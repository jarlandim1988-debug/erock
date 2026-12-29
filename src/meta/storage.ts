/** Onde os dados ficam. Trocar por um servidor é escrever outra classe com estes dois métodos. */
export interface KeyValueStorage {
  read(key: string): string | null;
  write(key: string, value: string): void;
}

/** Guarda só em memória: usada em testes e quando o navegador bloqueia o armazenamento. */
export class MemoryStorage implements KeyValueStorage {
  private readonly data = new Map<string, string>();

  read(key: string): string | null {
    return this.data.get(key) ?? null;
  }

  write(key: string, value: string): void {
    this.data.set(key, value);
  }
}
