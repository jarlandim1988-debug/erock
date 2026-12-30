import { constants, createDeflateRaw } from 'node:zlib';
import { WebSocket } from 'ws';

/** O caminho de ida até um cliente. */
export interface Pipe {
  /** Entupido: melhor pular um estado do que mostrar o passado. */
  readonly clogged: boolean;
  send(text: string): void;
  /** Fecha a conexão depois de entregar o que falta. */
  close(): void;
  /** A conexão acabou: devolve a memória. */
  dispose(): void;
}

/** Texto puro, para páginas que não sabem abrir o comprimido. */
export const plainPipe = (socket: WebSocket): Pipe => ({
  get clogged() {
    return socket.bufferedAmount > 24_000;
  },
  send: (text) => socket.send(text),
  close: () => socket.close(),
  dispose() {},
});

/**
 * Comprime com memória entre mensagens. Um estado é quase igual ao anterior,
 * então encolhe ~10 vezes, e a franquia de dados das hospedagens grátis é curta.
 *
 * O WebSocket tem compressão própria, mas os intermediários podem descartá-la
 * sem avisar (na Render, os dados chegavam inteiros). Esta passa por qualquer
 * um, porque para eles são só bytes. Quem abre é client/net/unpacker.ts.
 */
export function packedPipe(socket: WebSocket): Pipe {
  // Janela de 13 bits: metade da memória do padrão, com o mesmo resultado.
  const deflate = createDeflateRaw({ windowBits: 13, memLevel: 7, level: 6 });
  let ready: Buffer[] = [];
  let packing = 0;
  let closing = false;
  deflate.on('data', (chunk: Buffer) => ready.push(chunk));
  deflate.on('error', () => socket.terminate());

  const finish = (): void => {
    packing--;
    const data = Buffer.concat(ready);
    ready = [];
    if (socket.readyState === WebSocket.OPEN) socket.send(data);
    if (closing && packing === 0) socket.close();
  };
  return {
    get clogged() {
      return socket.bufferedAmount > 3000 || packing > 4;
    },
    send(text) {
      packing++;
      deflate.write(`${text}\n`);
      deflate.flush(constants.Z_SYNC_FLUSH, finish);
    },
    close() {
      closing = true;
      if (packing === 0) socket.close();
    },
    dispose() {
      deflate.close();
    },
  };
}
