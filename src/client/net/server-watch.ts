import { Emitter } from '../../core/lib/emitter.ts';
import { PROTOCOL } from '../../core/room/protocol.ts';

/**
 * checking = procurando
 * waking   = existe, mas está dormindo (hospedagem grátis desliga sem uso)
 * online   = respondeu
 * offline  = não há servidor: resta jogar neste aparelho
 */
export type ServerState = 'checking' | 'waking' | 'online' | 'offline';

/** Uma tentativa de falar com o servidor: responde dentro de `timeoutMs`? */
export type Probe = (timeoutMs: number) => Promise<boolean>;

/** Um servidor acordado responde bem antes disto. */
const QUICK_MS = 2500;
/** Acordando, a hospedagem pode segurar o pedido até ficar pronta. */
const PATIENT_MS = 20_000;
const PAUSE_MS = 2000;
/** Por quanto tempo uma resposta dispensa perguntar de novo. */
const FRESH_MS = 20_000;
/** Acordar leva cerca de um minuto; passou disto, há algo errado. */
const GIVE_UP_MS = 110_000;

/** Procura o servidor de salas e, se ele estiver dormindo, espera acordar. */
export class ServerWatch {
  readonly events = new Emitter<{ change: ServerState }>();
  state: ServerState = 'checking';
  private readonly probe: Probe;
  /** Só vale esperar se há um endereço configurado; senão, não existe quem acordar. */
  private readonly patient: boolean;
  private searching: Promise<boolean> | null = null;
  private answeredAt = -Infinity;

  constructor(probe: Probe, options: { patient: boolean }) {
    this.probe = probe;
    this.patient = options.patient;
  }

  /** Procura (de novo). Chamado ao abrir o jogo, já acorda o servidor enquanto a pessoa escolhe. */
  check(): void {
    void this.ready();
  }

  /** Resolve quando a busca termina: true se há servidor. */
  ready(): Promise<boolean> {
    if (this.state === 'online' && Date.now() - this.answeredAt < FRESH_MS) return Promise.resolve(true);
    this.searching ??= this.search().finally(() => (this.searching = null));
    return this.searching;
  }

  private async search(): Promise<boolean> {
    if (this.state === 'offline') this.set('checking');
    const startedAt = Date.now();
    let found = await this.probe(QUICK_MS);
    while (!found && this.patient && Date.now() - startedAt < GIVE_UP_MS) {
      this.set('waking');
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
      found = await this.probe(PATIENT_MS);
    }
    if (found) this.answeredAt = Date.now();
    this.set(found ? 'online' : 'offline');
    return found;
  }

  private set(state: ServerState): void {
    if (state === this.state) return;
    this.state = state;
    this.events.emit('change', state);
  }
}

/** Tentativa de verdade: abre uma conexão e fecha assim que ela for aceita. */
export const socketProbe =
  (url: string): Probe =>
  (timeoutMs) =>
    new Promise((resolve) => {
      let socket: WebSocket;
      try {
        socket = new WebSocket(`${url}?v=${PROTOCOL}`);
      } catch {
        resolve(false);
        return;
      }
      const finish = (ok: boolean): void => {
        clearTimeout(timer);
        socket.onopen = socket.onerror = socket.onclose = null;
        socket.close();
        resolve(ok);
      };
      const timer = setTimeout(() => finish(false), timeoutMs);
      socket.onopen = () => finish(true);
      socket.onerror = socket.onclose = () => finish(false);
    });
