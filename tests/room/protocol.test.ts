import { describe, expect, test } from 'vitest';
import { parseClientMessage } from '../../src/core/room/protocol.ts';

const profile = { name: 'Bia', loadout: { body: 'coxinha', hat: 'none', trail: 'poeira' } };

describe('parseClientMessage (tudo que vem da rede é suspeito)', () => {
  test.each([
    ['lixo que nem é objeto', 'oi'],
    ['null', null],
    ['lista', []],
    ['tipo desconhecido', { t: 'darMoedas', amount: 9999 }],
    ['criar sem perfil', { t: 'create' }],
    ['perfil sem visual', { t: 'create', profile: { name: 'Bia' } }],
    ['entrar sem código', { t: 'join', profile }],
    ['pronto que não é booleano', { t: 'ready', ready: 'sim' }],
    ['entrada com NaN', { t: 'input', seat: 's1', x: Number.NaN, y: 0, press: 0, n: 1 }],
    ['entrada com Infinity', { t: 'input', seat: 's1', x: Infinity, y: 0, press: 0, n: 1 }],
    ['entrada com texto', { t: 'input', seat: 's1', x: '1', y: 0, press: 0, n: 1 }],
    ['contador negativo', { t: 'input', seat: 's1', x: 0, y: 0, press: -1, n: 1 }],
    ['entrada sem número de ordem', { t: 'input', seat: 's1', x: 0, y: 0, press: 0 }],
    ['voltar sem chave', { t: 'resume' }],
    ['chave absurda de grande', { t: 'resume', token: 'x'.repeat(500) }],
  ])('recusa %s', (_name, raw) => {
    expect(parseClientMessage(raw)).toBeNull();
  });

  test('entende os pedidos de presença: voltar, sair do app e ping', () => {
    expect(parseClientMessage({ t: 'resume', token: 'abc', x: 1 })).toEqual({ t: 'resume', token: 'abc' });
    expect(parseClientMessage({ t: 'away', on: true })).toEqual({ t: 'away', on: true });
    expect(parseClientMessage({ t: 'ping', at: 12.5 })).toEqual({ t: 'ping', at: 12.5 });
    expect(parseClientMessage({ t: 'ping' })).toBeNull();
    expect(parseClientMessage({ t: 'away' })).toBeNull();
  });

  test('aceita e devolve só os campos conhecidos', () => {
    expect(parseClientMessage({ t: 'input', seat: 's1', x: 0.5, y: -1, press: 3, n: 8, admin: true })).toEqual({
      t: 'input', seat: 's1', x: 0.5, y: -1, press: 3, n: 8,
    });
  });

  test('limpa o nome: tira controle e espaço sobrando, corta no limite, nunca fica vazio', () => {
    const name = (raw: string) => {
      const msg = parseClientMessage({ t: 'create', profile: { ...profile, name: raw } });
      return msg?.t === 'create' ? msg.profile.name : null;
    };
    expect(name('  Bia \u0000\n Silva ')).toBe('Bia Silva');
    expect(name('x'.repeat(60))).toHaveLength(14);
    expect(name('   ')).toBe('Sem Nome');
    // Emoji não pode ser cortado ao meio.
    expect(name('😀'.repeat(20))).toBe('😀'.repeat(14));
  });

  test('código de sala é normalizado: quem digita minúsculo também entra', () => {
    expect(parseClientMessage({ t: 'join', code: ' kbca ', profile })).toMatchObject({ code: 'KBCA' });
  });
});
