import { describe, expect, test } from 'vitest';
import { CATALOG, itemById } from '../../src/meta/catalog.ts';
import { equip, markSeen, owns, unlock } from '../../src/meta/inventory.ts';
import { newProfile, type Profile } from '../../src/meta/profile.ts';
import { buy, dailyOffers, priceOf } from '../../src/meta/shop.ts';

const DAY = '2026-12-29';
const rich = (coins = 5000): Profile => ({ ...newProfile('Bia'), coins });
/** Item à venda que não está em promoção no dia, para o preço ser o de tabela. */
const regular = () => {
  const offers = new Set(dailyOffers(DAY).map((o) => o.item.id));
  const item = CATALOG.find((i) => i.unlock.by === 'shop' && !offers.has(i.id));
  if (item?.unlock.by !== 'shop') throw new Error('catálogo sem item fora da vitrine');
  return { id: item.id, price: item.unlock.price };
};

describe('comprar', () => {
  test('desconta o preço, entrega o item e marca como novidade', () => {
    const { id, price } = regular();
    const result = buy(rich(5000), id, DAY);
    if (!result.ok) throw new Error(result.error);
    expect(result.value.coins).toBe(5000 - price);
    expect(owns(result.value, id)).toBe(true);
    expect(result.value.unseen).toContain(id);
  });

  test('sem saldo: nada é cobrado nem entregue', () => {
    const { id, price } = regular();
    const poor = rich(price - 1);
    expect(buy(poor, id, DAY)).toEqual({ ok: false, error: 'no-coins' });
    expect(owns(poor, id)).toBe(false);
  });

  test('com o valor exato, compra e zera', () => {
    const { id, price } = regular();
    const result = buy(rich(price), id, DAY);
    expect(result.ok && result.value.coins).toBe(0);
  });

  test('clicar duas vezes não cobra duas vezes', () => {
    const { id, price } = regular();
    const first = buy(rich(5000), id, DAY);
    if (!first.ok) throw new Error(first.error);
    expect(buy(first.value, id, DAY)).toEqual({ ok: false, error: 'owned' });
    expect(first.value.coins).toBe(5000 - price);
  });

  test('item que só sai em recompensa não está à venda, nem para quem tem moeda', () => {
    const prize = CATALOG.find((i) => i.unlock.by === 'reward');
    expect(buy(rich(99999), prize?.id as string, DAY)).toEqual({ ok: false, error: 'not-for-sale' });
  });

  test('id inventado é recusado', () => {
    expect(buy(rich(), 'skin-hackeada', DAY)).toEqual({ ok: false, error: 'not-for-sale' });
  });
});

describe('vitrine do dia', () => {
  test('é a mesma o dia inteiro e muda ao longo da semana', () => {
    const ids = (day: string) => dailyOffers(day).map((o) => o.item.id).join();
    expect(ids(DAY)).toBe(ids(DAY));
    const week = ['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'];
    expect(new Set(week.map(ids)).size).toBeGreaterThanOrEqual(4);
  });

  test('o desconto anunciado é o que se paga', () => {
    const offer = dailyOffers(DAY)[0];
    if (!offer) throw new Error('vitrine vazia');
    expect(offer.price).toBeLessThan(offer.fullPrice);
    expect(priceOf(offer.item.id, DAY)).toBe(offer.price);
    const result = buy(rich(1000 + offer.price), offer.item.id, DAY);
    expect(result.ok && result.value.coins).toBe(1000);
  });
});

describe('equipar', () => {
  test('quem começa já tem algo para vestir em cada espaço', () => {
    const { equipped } = newProfile('Bia');
    for (const slot of ['body', 'hat', 'trail'] as const) {
      expect(itemById(equipped[slot])?.slot).toBe(slot);
      expect(owns(newProfile('Bia'), equipped[slot])).toBe(true);
    }
  });

  test('só veste o que possui, e cada item vai para o seu espaço', () => {
    const hat = CATALOG.find((i) => i.slot === 'hat' && i.unlock.by !== 'start')?.id as string;
    expect(equip(newProfile('Bia'), hat)).toEqual({ ok: false, error: 'locked' });
    const owner = unlock(newProfile('Bia'), hat);
    const result = equip(owner, hat);
    if (!result.ok) throw new Error(result.error);
    expect(result.value.equipped).toEqual({ ...owner.equipped, hat });
  });

  test('a novidade some depois de vista', () => {
    const hat = CATALOG.find((i) => i.slot === 'hat' && i.unlock.by !== 'start')?.id as string;
    const owner = unlock(newProfile('Bia'), hat);
    expect(owner.unseen).toEqual([hat]);
    expect(markSeen(owner, [hat]).unseen).toEqual([]);
  });

  test('desbloquear de novo não duplica', () => {
    const hat = CATALOG.find((i) => i.slot === 'hat' && i.unlock.by !== 'start')?.id as string;
    const twice = unlock(unlock(newProfile('Bia'), hat), hat);
    expect(twice.owned.filter((id) => id === hat)).toHaveLength(1);
  });
});

test('catálogo: ids únicos e exatamente um item inicial por espaço, no mínimo', () => {
  expect(new Set(CATALOG.map((i) => i.id)).size).toBe(CATALOG.length);
  for (const slot of ['body', 'hat', 'trail'] as const) {
    expect(CATALOG.some((i) => i.slot === slot && i.unlock.by === 'start')).toBe(true);
  }
});
