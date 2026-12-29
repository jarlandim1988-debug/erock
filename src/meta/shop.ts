import { fail, ok, type Result } from '../core/lib/result.ts';
import { Rng, hashSeed } from '../core/lib/rng.ts';
import { CATALOG, itemById, type CosmeticItem } from './catalog.ts';
import { owns, unlock } from './inventory.ts';
import type { Profile } from './profile.ts';

export interface Offer {
  item: CosmeticItem;
  price: number;
  fullPrice: number;
}

const OFFERS_PER_DAY = 3;
const DISCOUNT = 0.3;

const fullPriceOf = (item: CosmeticItem): number | null => (item.unlock.by === 'shop' ? item.unlock.price : null);

/** Promoções do dia: sorteadas pela data, então são iguais para todo mundo. */
export function dailyOffers(day: string): Offer[] {
  const forSale: CosmeticItem[] = CATALOG.filter((item) => item.unlock.by === 'shop');
  return new Rng(hashSeed(`vitrine:${day}`))
    .shuffle(forSale)
    .slice(0, OFFERS_PER_DAY)
    .map((item) => {
      const fullPrice = fullPriceOf(item) as number;
      return { item, fullPrice, price: Math.round((fullPrice * (1 - DISCOUNT)) / 5) * 5 };
    });
}

/** Preço de hoje, já com promoção; null se o item não é vendido. */
export function priceOf(id: string, day: string): number | null {
  const offer = dailyOffers(day).find((o) => o.item.id === id);
  if (offer) return offer.price;
  const item = itemById(id);
  return item ? fullPriceOf(item) : null;
}

export type BuyError = 'not-for-sale' | 'owned' | 'no-coins';

export function buy(profile: Profile, id: string, day: string): Result<Profile, BuyError> {
  const price = priceOf(id, day);
  if (price === null) return fail('not-for-sale');
  if (owns(profile, id)) return fail('owned');
  if (profile.coins < price) return fail('no-coins');
  return ok({ ...unlock(profile, id), coins: profile.coins - price });
}
