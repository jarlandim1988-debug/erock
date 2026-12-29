import { describe, expect, test } from 'vitest';
import { itemById } from '../../src/meta/catalog.ts';
import { LocalEconomy } from '../../src/meta/economy.ts';
import { newProfile, parseProfile } from '../../src/meta/profile.ts';
import { DEFAULT_SETTINGS, SettingsStore, parseSettings } from '../../src/meta/settings.ts';
import { MemoryStorage } from '../../src/meta/storage.ts';

const clock = () => new Date(2026, 11, 29, 12);

describe('perfil salvo', () => {
  test('sobrevive a fechar e abrir o jogo', async () => {
    const storage = new MemoryStorage();
    const first = new LocalEconomy(storage, clock);
    first.rename('Bia');
    const reward = first.rewards().find((r) => r.state === 'ready');
    await first.claim(reward?.id as string);

    const second = new LocalEconomy(storage, clock);
    expect(second.profile.name).toBe('Bia');
    expect(second.profile.coins).toBe(first.profile.coins);
    expect(second.rewards().some((r) => r.state === 'ready')).toBe(false);
  });

  test.each([
    ['nada salvo', null],
    ['JSON quebrado', '{"coins": 12'],
    ['tipo errado', '"oi"'],
    ['lista', '[]'],
  ])('%s vira um perfil novo em vez de travar o jogo', (_name, raw) => {
    const profile = parseProfile(raw);
    expect(profile.coins).toBe(newProfile('').coins);
    expect(itemById(profile.equipped.body)?.slot).toBe('body');
  });

  test('salvamento antigo ou incompleto é completado sem perder o que havia', () => {
    const profile = parseProfile(JSON.stringify({ name: 'Leo', coins: 321 }));
    expect(profile).toMatchObject({ name: 'Leo', coins: 321 });
    expect(profile.stats.matches).toBe(0);
    expect(profile.rewards.login.streak).toBe(0);
  });

  test('valores impossíveis são corrigidos', () => {
    const profile = parseProfile(
      JSON.stringify({
        ...newProfile('Leo'),
        coins: -50,
        owned: ['skin-que-nao-existe', 'coxinha', 7],
        equipped: { body: 'et', hat: 'coxinha', trail: 'nada' },
      }),
    );
    expect(profile.coins).toBe(0);
    expect(profile.owned).not.toContain('skin-que-nao-existe');
    expect(profile.owned).toContain('coxinha');
    // 'et' não foi comprado; 'coxinha' não é chapéu; 'nada' não existe.
    const { equipped } = newProfile('');
    expect(profile.equipped).toEqual(equipped);
  });
});

describe('prêmio da partida', () => {
  const match = { id: 'k3x9', place: 1, players: 4, rounds: 3, roundWins: 2, hits: 5, kos: 2, seconds: 120 };

  test('a mesma partida não paga duas vezes, nem se a página recarregar no pódio', async () => {
    const storage = new MemoryStorage();
    const first = new LocalEconomy(storage, clock);
    const paid = await first.finishMatch(match);
    expect(paid.total).toBeGreaterThan(0);

    const reloaded = new LocalEconomy(storage, clock);
    expect(await reloaded.finishMatch(match)).toEqual({ total: 0, lines: [] });
    expect(reloaded.profile).toEqual(first.profile);
  });

  test('a partida seguinte paga normalmente', async () => {
    const economy = new LocalEconomy(new MemoryStorage(), clock);
    const paid = await economy.finishMatch(match);
    expect((await economy.finishMatch({ ...match, id: 'outra' })).total).toBe(paid.total);
    expect(economy.profile.stats.matches).toBe(2);
  });
});

describe('economia (fachada usada pelas telas)', () => {
  test('avisa quem está ouvindo a cada mudança, e só quando muda', async () => {
    const economy = new LocalEconomy(new MemoryStorage(), clock);
    let changes = 0;
    economy.events.on('change', () => changes++);
    expect((await economy.buy('et')).ok).toBe(false);
    expect(changes).toBe(0);
    economy.rename('Bia');
    expect(changes).toBe(1);
  });

  test('os selos somem quando não há mais o que ver', async () => {
    const economy = new LocalEconomy(new MemoryStorage(), clock);
    expect(economy.badges()).toEqual({ rewards: 1, skins: 0 });
    economy.finishMatch({ id: 'p1', place: 1, players: 4, rounds: 3, roundWins: 2, hits: 0, kos: 0, seconds: 100 });
    for (const r of economy.rewards().filter((x) => x.state === 'ready')) await economy.claim(r.id);
    expect(economy.badges().rewards).toBe(0);
    expect(economy.badges().skins).toBeGreaterThan(0);
    economy.markSeen(economy.profile.unseen);
    expect(economy.badges().skins).toBe(0);
  });
});

describe('configurações', () => {
  test('cada mudança é salva sozinha, sem botão de salvar', () => {
    const storage = new MemoryStorage();
    new SettingsStore(storage).update((s) => ({ ...s, audio: { ...s.audio, music: 0.25 } }));
    expect(new SettingsStore(storage).value.audio.music).toBe(0.25);
  });

  test('valores fora do limite são trazidos de volta', () => {
    const s = parseSettings(
      JSON.stringify({ audio: { music: 7, sfx: -1 }, graphics: { quality: 'ultra' }, controls: { sensitivity: 99 } }),
    );
    expect(s.audio.music).toBe(1);
    expect(s.audio.sfx).toBe(0);
    expect(s.graphics.quality).toBe(DEFAULT_SETTINGS.graphics.quality);
    expect(s.controls.sensitivity).toBeLessThanOrEqual(2);
  });

  test('dar a uma ação a tecla de outra troca as duas: nenhuma ação fica sem tecla', () => {
    const store = new SettingsStore(new MemoryStorage());
    const { up, dash } = store.value.controls.keys[0];
    store.bindKey(0, 'dash', up);
    expect(store.value.controls.keys[0].dash).toBe(up);
    expect(store.value.controls.keys[0].up).toBe(dash);
  });

  test('a troca vale também entre os dois jogadores do mesmo teclado', () => {
    const store = new SettingsStore(new MemoryStorage());
    const [p1, p2] = store.value.controls.keys;
    store.bindKey(0, 'dash', p2.left);
    expect(store.value.controls.keys[0].dash).toBe(p2.left);
    expect(store.value.controls.keys[1].left).toBe(p1.dash);
  });
});
