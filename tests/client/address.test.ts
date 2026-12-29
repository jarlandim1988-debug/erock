import { describe, expect, test } from 'vitest';
import { inviteUrl, readInvite } from '../../src/client/net/invite.ts';
import { toSocketUrl } from '../../src/client/net/server-url.ts';

describe('convite por link', () => {
  test('o link leva o código da sala, e o jogo o lê de volta', () => {
    const url = inviteUrl('KBCD', { origin: 'https://exemplo.github.io', pathname: '/erock/' });
    expect(url).toBe('https://exemplo.github.io/erock/#sala=KBCD');
    expect(readInvite(new URL(url).hash)).toBe('KBCD');
  });

  test('aceita letra minúscula: tem aplicativo de mensagem que mexe no link', () => {
    expect(readInvite('#sala=kb2d')).toBe('KB2D');
  });

  test.each(['', '#', '#sala=', '#sala=ABCDE', '#sala=<b>', '#outra=KBCD'])('ignora endereço sem convite válido: "%s"', (hash) => {
    expect(readInvite(hash)).toBeNull();
  });
});

describe('endereço do servidor', () => {
  test.each([
    ['https://erock.onrender.com', 'wss://erock.onrender.com/ws'],
    ['https://erock.onrender.com/', 'wss://erock.onrender.com/ws'],
    ['erock.onrender.com', 'wss://erock.onrender.com/ws'],
    ['http://localhost:3000', 'ws://localhost:3000/ws'],
    ['wss://meu-servidor.com/ws', 'wss://meu-servidor.com/ws'],
    ['wss://meu-servidor.com/jogo/ws', 'wss://meu-servidor.com/jogo/ws'],
  ])('entende o que a pessoa colar: %s', (typed, url) => {
    expect(toSocketUrl(typed)).toBe(url);
  });
});
