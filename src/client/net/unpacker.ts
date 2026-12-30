import { Inflate } from 'fflate';

/**
 * Abre o que o servidor comprimiu (ver server/pipe.ts): uma mensagem por linha,
 * e cada uma só faz sentido com as anteriores. Um por conexão.
 *
 * É código nosso, e não a compressão do próprio WebSocket, porque há hospedagem
 * que descarta aquela no caminho sem avisar.
 */
export class Unpacker {
  private readonly inflate: Inflate;
  private readonly decoder = new TextDecoder();
  private text = '';

  constructor() {
    this.inflate = new Inflate((chunk) => (this.text += this.decoder.decode(chunk, { stream: true })));
  }

  /** Devolve as mensagens que se completaram. Lança erro se os dados vierem corrompidos. */
  push(data: Uint8Array): string[] {
    this.inflate.push(data);
    const lines = this.text.split('\n');
    this.text = lines.pop() as string;
    return lines;
  }
}
