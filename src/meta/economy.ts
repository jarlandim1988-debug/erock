import { Emitter } from '../core/lib/emitter.ts';
import { fail, ok, type Result } from '../core/lib/result.ts';
import { cleanName } from '../core/room/protocol.ts';
import { itemById, type CosmeticItem } from './catalog.ts';
import { equip, markSeen, type EquipError } from './inventory.ts';
import { parseProfile, type Profile } from './profile.ts';
import {
  claim, countReady, dayKey, listRewards, recordMatch,
  type ClaimError, type Granted, type MatchSummary, type Payout, type RewardCard,
} from './rewards.ts';
import { buy, dailyOffers, priceOf, type BuyError, type Offer } from './shop.ts';
import type { KeyValueStorage } from './storage.ts';

/**
 * Tudo o que as telas podem pedir à economia.
 *
 * As operações que mexem em moeda ou inventário já são assíncronas: quando a
 * conta passar a morar num servidor, basta uma `RemoteEconomy` com esta mesma
 * interface, e nenhuma tela muda.
 */
export interface Economy {
  readonly profile: Profile;
  readonly events: Emitter<{ change: Profile }>;
  rename(name: string): void;
  finishTutorial(): void;
  markSeen(ids: readonly string[]): void;

  offers(): Offer[];
  /** Preço de hoje; null se não está à venda. */
  priceOf(itemId: string): number | null;
  rewards(): RewardCard[];
  /** Números dos selos de notificação da tela inicial. */
  badges(): { rewards: number; skins: number };

  buy(itemId: string): Promise<Result<CosmeticItem, BuyError>>;
  equip(itemId: string): Promise<Result<CosmeticItem, EquipError>>;
  claim(rewardId: string): Promise<Result<Granted, ClaimError>>;
  finishMatch(match: MatchSummary): Promise<Payout>;
}

const PROFILE_KEY = 'erock:perfil';

/**
 * Economia local: aplica as regras puras de shop/inventory/rewards e salva no
 * aparelho. Serve para jogar e testar já; por rodar no cliente, NÃO é segura
 * contra trapaça. Antes de valer dinheiro, as mesmas regras devem ir ao servidor.
 */
export class LocalEconomy implements Economy {
  readonly events = new Emitter<{ change: Profile }>();
  private readonly storage: KeyValueStorage;
  private readonly clock: () => Date;
  private current: Profile;

  constructor(storage: KeyValueStorage, clock: () => Date, fallbackName?: string) {
    this.storage = storage;
    this.clock = clock;
    this.current = parseProfile(storage.read(PROFILE_KEY), fallbackName);
  }

  get profile(): Profile {
    return this.current;
  }

  rename(name: string): void {
    this.commit({ ...this.current, name: cleanName(name) });
  }

  finishTutorial(): void {
    if (!this.current.tutorialDone) this.commit({ ...this.current, tutorialDone: true });
  }

  markSeen(ids: readonly string[]): void {
    const next = markSeen(this.current, ids);
    if (next !== this.current) this.commit(next);
  }

  offers(): Offer[] {
    return dailyOffers(this.today());
  }

  priceOf(itemId: string): number | null {
    return priceOf(itemId, this.today());
  }

  rewards(): RewardCard[] {
    return listRewards(this.current, this.clock());
  }

  badges(): { rewards: number; skins: number } {
    return { rewards: countReady(this.current, this.clock()), skins: this.current.unseen.length };
  }

  async buy(itemId: string): Promise<Result<CosmeticItem, BuyError>> {
    const result = buy(this.current, itemId, this.today());
    if (!result.ok) return fail(result.error);
    this.commit(result.value);
    return ok(itemById(itemId) as CosmeticItem);
  }

  async equip(itemId: string): Promise<Result<CosmeticItem, EquipError>> {
    const result = equip(this.current, itemId);
    if (!result.ok) return fail(result.error);
    this.commit(result.value);
    return ok(itemById(itemId) as CosmeticItem);
  }

  async claim(rewardId: string): Promise<Result<Granted, ClaimError>> {
    const result = claim(this.current, rewardId, this.clock());
    if (!result.ok) return fail(result.error);
    this.commit(result.value.profile);
    return ok(result.value.granted);
  }

  async finishMatch(match: MatchSummary): Promise<Payout> {
    const { profile, payout } = recordMatch(this.current, match, this.clock());
    this.commit(profile);
    return payout;
  }

  private today(): string {
    return dayKey(this.clock());
  }

  /** Único ponto que altera o perfil: grava e avisa as telas. */
  private commit(next: Profile): void {
    this.current = next;
    this.storage.write(PROFILE_KEY, JSON.stringify(next));
    this.events.emit('change', next);
  }
}
