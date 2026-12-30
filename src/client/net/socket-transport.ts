import { PROTOCOL, type ClientMessage, type ServerMessage } from '../../core/room/protocol.ts';
import type { Connect, Transport, TransportHandlers } from './transport.ts';
import { Unpacker } from './unpacker.ts';

/**
 * A página está à vista? No celular, trocar de app esconde a página, congela os
 * timers e, depois de um tempo, mata a conexão sem avisar.
 */
export interface PageLife {
  readonly hidden: boolean;
  /** Avisa quando a página some ou volta e quando a internet retorna. Devolve como parar de ouvir. */
  watch(listener: () => void): () => void;
}

/** Onde fica guardada a chave do lugar na sala, para o caso de a página recarregar. */
export interface Keepsake {
  save(token: string): void;
  clear(): void;
}

/** Tempos, em milissegundos. */
const TIMING = {
  /** Intervalo entre medições. As primeiras são bem mais rápidas. */
  ping: 2000,
  /** Com a tela à vista, este silêncio significa conexão morta. */
  silence: 6000,
  /** Presa em "conectando" por mais que isto: tenta outra. */
  connect: 10_000,
  /** De volta ao app, uma conexão viva responde dentro disto. */
  proof: 2500,
  /** Espera antes da primeira nova tentativa; dobra a cada falha, até 4 s. */
  retry: 300,
  /** Desiste depois disto: um pouco mais do que o maior tempo que o servidor guarda o lugar. */
  giveUp: 15.5 * 60_000,
};
const MAX_RETRY = 4000;
const QUICK_PINGS = 4;
const MAX_WAITING = 20;

export interface SocketOptions {
  page: PageLife;
  keep?: Keepsake;
  /** Chave de um lugar já ocupado: em vez de entrar, volta para ele. */
  resume?: string;
  timing?: Partial<typeof TIMING>;
}

/** Uma sala num servidor, por WebSocket. Se a conexão cair, volta sozinho para o mesmo lugar. */
export const socketTransport =
  (url: string, options: SocketOptions): Connect =>
  (handlers) =>
    new SocketTransport(url, options, handlers);

class SocketTransport implements Transport {
  readonly online = true;
  private readonly url: string;
  private readonly handlers: TransportHandlers;
  private readonly page: PageLife;
  private readonly keep: Keepsake | undefined;
  private readonly timing: typeof TIMING;
  private readonly unwatch: () => void;
  private readonly heartbeat: ReturnType<typeof setInterval>;

  private socket: WebSocket | null = null;
  /** Segredo que leva de volta ao lugar. Vazio enquanto não há lugar. */
  private token: string;
  private seated: boolean;
  private done = false;
  /** Pedidos feitos sem conexão, enviados assim que ela abrir. */
  private readonly waiting: string[] = [];

  private wasHidden = false;
  private downSince: number | null;
  private failures = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private heardAt = 0;
  private pingedAt = 0;
  private pongs = 0;

  constructor(url: string, options: SocketOptions, handlers: TransportHandlers) {
    this.url = `${url}?v=${PROTOCOL}&z=1`;
    this.handlers = handlers;
    this.page = options.page;
    this.keep = options.keep;
    this.timing = { ...TIMING, ...options.timing };
    this.token = options.resume ?? '';
    this.seated = this.token !== '';
    this.downSince = this.seated ? performance.now() : null;
    this.unwatch = this.page.watch(() => this.pageChanged());
    this.heartbeat = setInterval(() => this.beat(), Math.min(250, this.timing.ping));
    this.open();
  }

  send(message: ClientMessage): void {
    if (this.done) return;
    const text = JSON.stringify(message);
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(text);
    // Comando de movimento velho não serve para nada; os outros pedidos esperam.
    else if (message.t !== 'input' && message.t !== 'ping' && this.waiting.length < MAX_WAITING) this.waiting.push(text);
  }

  tick(): void {}

  close(): void {
    if (this.done) return;
    this.done = true;
    this.keep?.clear();
    this.unwatch();
    clearInterval(this.heartbeat);
    clearTimeout(this.retryTimer);
    const { socket } = this;
    this.socket = null;
    socket?.close();
  }

  // --------------------------------------------------------------- conexão

  private open(): void {
    clearTimeout(this.retryTimer);
    const socket = new WebSocket(this.url);
    const unpacker = new Unpacker();
    socket.binaryType = 'arraybuffer';
    this.socket = socket;
    this.heardAt = performance.now();
    socket.onopen = () => {
      if (this.seated) socket.send(JSON.stringify({ t: 'resume', token: this.token } satisfies ClientMessage));
      for (const text of this.waiting.splice(0)) socket.send(text);
      this.ping();
    };
    socket.onmessage = ({ data }) => {
      if (socket !== this.socket) return;
      this.heardAt = performance.now();
      let texts: string[];
      try {
        texts = typeof data === 'string' ? [data] : unpacker.push(new Uint8Array(data as ArrayBuffer));
      } catch (error) {
        // Perdeu o fio da compressão, que depende das mensagens anteriores: só recomeçando.
        console.error('Dados corrompidos', error);
        this.replace();
        return;
      }
      for (const text of texts) {
        if (socket !== this.socket) return;
        try {
          this.receive(JSON.parse(text) as ServerMessage);
        } catch (error) {
          console.error('Mensagem inválida do servidor', error);
        }
      }
    };
    socket.onclose = () => {
      if (socket === this.socket) this.dropped();
    };
  }

  private receive(message: ServerMessage): void {
    switch (message.t) {
      case 'pong':
        this.pongs++;
        this.handlers.trip((performance.now() - message.at) / 1000);
        return;
      case 'welcome':
        this.token = message.token;
        break;
      case 'room':
        this.seated = true;
        this.keep?.save(this.token);
        this.restored();
        break;
      case 'error':
        // O lugar que se tentava retomar não existe mais.
        if (message.code === 'gone') return this.giveUp();
        break;
      case 'closed':
        this.seated = false;
        this.keep?.clear();
        break;
    }
    this.handlers.message(message);
  }

  private restored(): void {
    // Voltou com o app ainda em segundo plano: a pessoa continua fora.
    if (this.downSince !== null && this.page.hidden) this.send({ t: 'away', on: true });
    this.failures = 0;
    if (this.downSince === null) return;
    this.downSince = null;
    this.handlers.link(true);
  }

  private dropped(): void {
    if (this.done) return;
    // Nem chegou a entrar numa sala: não há lugar para onde voltar.
    if (!this.seated) return this.giveUp();
    const now = performance.now();
    if (this.downSince === null) {
      this.downSince = now;
      this.pongs = 0;
      this.handlers.link(false);
    }
    if (now - this.downSince > this.timing.giveUp) return this.giveUp();
    const wait = Math.min(MAX_RETRY, this.timing.retry * 2 ** this.failures++);
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.open(), wait);
  }

  /** Abandona a conexão atual, que não responde, e abre outra. */
  private replace(): void {
    const { socket } = this;
    this.socket = null;
    socket?.close();
    this.failures = 0;
    this.dropped();
  }

  private giveUp(): void {
    if (this.done) return;
    this.close();
    this.handlers.lost();
  }

  // -------------------------------------------------------------- vigilância

  private pageChanged(): void {
    const { hidden } = this.page;
    if (hidden !== this.wasHidden) this.send({ t: 'away', on: hidden });
    this.wasHidden = hidden;
    if (hidden) return;
    if (this.socket?.readyState === WebSocket.OPEN) this.prove();
    else if (this.downSince !== null) this.open();
  }

  /** Pergunta se a conexão ainda vive; sem resposta logo, troca por outra. */
  private prove(): void {
    const { socket } = this;
    const asked = performance.now();
    this.ping();
    setTimeout(() => {
      if (!this.done && socket === this.socket && this.heardAt < asked) this.replace();
    }, this.timing.proof);
  }

  private beat(): void {
    if (this.page.hidden || !this.socket) return;
    const now = performance.now();
    const quiet = now - this.heardAt;
    if (this.socket.readyState !== WebSocket.OPEN) {
      if (quiet > this.timing.connect) this.replace();
      return;
    }
    if (quiet > this.timing.silence) return this.replace();
    const interval = this.pongs < QUICK_PINGS ? this.timing.ping / 5 : this.timing.ping;
    if (now - this.pingedAt >= interval) this.ping();
  }

  private ping(): void {
    this.pingedAt = performance.now();
    this.send({ t: 'ping', at: this.pingedAt });
  }
}
