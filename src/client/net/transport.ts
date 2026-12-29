import type { ClientMessage, ServerMessage } from '../../core/room/protocol.ts';

/** Para onde o transporte entrega o que recebe. */
export interface TransportHandlers {
  message(message: ServerMessage): void;
  /** Uma ida e volta até a sala foi medida, em segundos. */
  trip(seconds: number): void;
  /** A conexão caiu (false) ou voltou para o mesmo lugar (true). Enquanto isso, um bot joga. */
  link(up: boolean): void;
  /** Não deu para voltar: a sala acabou para esta tela. */
  lost(): void;
}

/**
 * O caminho até a sala. É a ÚNICA diferença entre jogar local e online: os dois
 * falam o mesmo protocolo com a mesma classe Room.
 */
export interface Transport {
  readonly online: boolean;
  send(message: ClientMessage): void;
  /** Chamado uma vez por quadro; a sala local usa para andar, a online ignora. */
  tick(dt: number): void;
  close(): void;
}

export type Connect = (handlers: TransportHandlers) => Transport;
