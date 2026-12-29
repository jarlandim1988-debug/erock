/** Endereço configurado na compilação, para quando o jogo e o servidor moram em lugares diferentes. */
const configured = ((import.meta.env?.VITE_SERVER_URL as string | undefined) ?? '').trim();

/** Há um servidor prometido? Então vale a pena esperar ele acordar. */
export const hasRemoteServer = configured !== '';

/** Aceita o endereço como a hospedagem mostra (https://...) ou já em formato de conexão. */
export function toSocketUrl(address: string): string {
  const url = new URL(/^[a-z]+:\/\//i.test(address) ? address : `https://${address}`);
  const scheme = url.protocol === 'http:' || url.protocol === 'ws:' ? 'ws' : 'wss';
  return `${scheme}://${url.host}${url.pathname === '/' ? '/ws' : url.pathname}`;
}

/** Endereço do servidor de salas: o configurado ou o mesmo site da página. */
export const serverUrl = (): string => toSocketUrl(hasRemoteServer ? configured : location.origin);
