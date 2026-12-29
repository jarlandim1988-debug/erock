/**
 * Convite por link: o código da sala vai depois do `#`, que não é enviado ao
 * site e funciona em hospedagem só de arquivos.
 */

export const inviteUrl = (code: string, { origin, pathname }: Pick<Location, 'origin' | 'pathname'>): string =>
  `${origin}${pathname}#sala=${code}`;

/** Código do convite presente num endereço, ou null. */
export function readInvite(hash: string): string | null {
  return /^#sala=([a-z0-9]{4})$/i.exec(hash)?.[1]?.toUpperCase() ?? null;
}
