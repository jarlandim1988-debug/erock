import type { ServerMessage } from '../../core/room/protocol.ts';
import type { Connect } from './transport.ts';

/** Endereço do servidor de salas: o de VITE_SERVER_URL ou o mesmo site da página. */
export function serverUrl(): string {
  const configured = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (configured) return configured;
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
}

export const socketTransport =
  (url: string): Connect =>
  (handlers) => {
    const socket = new WebSocket(url);
    const waiting: string[] = [];
    let closing = false;
    socket.addEventListener('open', () => {
      for (const text of waiting.splice(0)) socket.send(text);
    });
    socket.addEventListener('message', (event) => {
      try {
        handlers.message(JSON.parse(String(event.data)) as ServerMessage);
      } catch (error) {
        console.error('Mensagem inválida do servidor', error);
      }
    });
    socket.addEventListener('close', () => {
      if (!closing) handlers.lost();
    });
    return {
      online: true,
      send(message) {
        const text = JSON.stringify(message);
        if (socket.readyState === WebSocket.OPEN) socket.send(text);
        else if (socket.readyState === WebSocket.CONNECTING) waiting.push(text);
      },
      tick() {},
      close() {
        closing = true;
        socket.close();
      },
    };
  };

/** O servidor responde? Decide entre partida online e sala local. */
export function probeServer(url: string, timeoutMs = 2500): Promise<boolean> {
  return new Promise((resolve) => {
    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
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
}
