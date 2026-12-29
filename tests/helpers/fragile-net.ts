import { connect, createServer, type Server, type Socket } from 'node:net';
import type { AddressInfo } from 'node:net';

/** Um trecho de rede entre o jogo e o servidor que o teste pode cortar ou emudecer. */
export class FragileNet {
  port = 0;
  private readonly target: number;
  private readonly server: Server;
  private readonly pairs = new Set<[Socket, Socket]>();
  /** Recusa conexões novas (sem sinal). */
  private down = false;
  /** Conexões abertas ficam de pé, mas nada passa: é o celular que trocou de rede. */
  private mute = false;

  constructor(target: number) {
    this.target = target;
    this.server = createServer((near) => {
      if (this.down) {
        near.destroy();
        return;
      }
      const far = connect(this.target, '127.0.0.1');
      const pair: [Socket, Socket] = [near, far];
      const muted = (): boolean => this.mute && this.old.has(pair);
      this.pairs.add(pair);
      near.on('data', (data) => !muted() && far.write(data));
      far.on('data', (data) => !muted() && near.write(data));
      for (const [a, b] of [[near, far], [far, near]] as const) {
        a.on('error', () => b.destroy());
        a.on('close', () => {
          this.pairs.delete(pair);
          b.destroy();
        });
      }
    });
  }

  private old = new Set<[Socket, Socket]>();

  async open(): Promise<this> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.port = (this.server.address() as AddressInfo).port;
    return this;
  }

  /** Derruba tudo o que está aberto. Com `stay`, também não deixa voltar. */
  cut(stay = false): void {
    this.down = stay;
    for (const pair of this.pairs) for (const socket of pair) socket.destroy();
  }

  restore(): void {
    this.down = false;
  }

  /** As conexões de agora param de funcionar sem avisar ninguém; as novas funcionam. */
  silence(): void {
    this.old = new Set(this.pairs);
    this.mute = true;
  }

  close(): void {
    this.cut(true);
    this.server.close();
  }
}
