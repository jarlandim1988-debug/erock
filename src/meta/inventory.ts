import { fail, ok, type Result } from '../core/lib/result.ts';
import { itemById } from './catalog.ts';
import type { Profile } from './profile.ts';

/**
 * Regras do inventário. Todas são funções puras: recebem um perfil e devolvem
 * outro. As mesmas funções podem rodar num servidor sobre o perfil do banco.
 */

export const owns = (profile: Profile, id: string): boolean => profile.owned.includes(id);

export function unlock(profile: Profile, id: string): Profile {
  if (owns(profile, id) || !itemById(id)) return profile;
  return { ...profile, owned: [...profile.owned, id], unseen: [...profile.unseen, id] };
}

export type EquipError = 'locked';

export function equip(profile: Profile, id: string): Result<Profile, EquipError> {
  const item = itemById(id);
  if (!item || !owns(profile, id)) return fail('locked');
  return ok({ ...profile, equipped: { ...profile.equipped, [item.slot]: id } });
}

export function markSeen(profile: Profile, ids: readonly string[]): Profile {
  const unseen = profile.unseen.filter((id) => !ids.includes(id));
  return unseen.length === profile.unseen.length ? profile : { ...profile, unseen };
}
