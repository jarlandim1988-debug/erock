import type { ArenaKit, ArenaView } from '../client/render/arena-view.ts';
import type { AreaLayout } from './area-instavel/logic.ts';
import { AreaView } from './area-instavel/view.ts';
import type { BombaLayout } from './bomba-caotica/logic.ts';
import { BombaView } from './bomba-caotica/view.ts';
import type { ChaoLayout } from './chao-que-cai/logic.ts';
import { ChaoView } from './chao-que-cai/view.ts';
import type { ChuvaLayout } from './chuva-caotica/logic.ts';
import { ChuvaView } from './chuva-caotica/view.ts';
import type { PistaLayout } from './pista-insana/logic.ts';
import { PistaView } from './pista-insana/view.ts';
import type { TreinoLayout } from './treino/logic.ts';
import { TreinoView } from './treino/view.ts';

export type ViewFactory = (kit: ArenaKit, layout: unknown) => ArenaView;

/** Lado visual de cada minigame (só no navegador). O par de catalog.ts. */
export const VIEWS: Readonly<Record<string, ViewFactory>> = {
  'chao-que-cai': (kit, layout) => new ChaoView(kit, layout as ChaoLayout),
  'bomba-caotica': (kit, layout) => new BombaView(kit, layout as BombaLayout),
  'pista-insana': (kit, layout) => new PistaView(kit, layout as PistaLayout),
  'area-instavel': (kit, layout) => new AreaView(kit, layout as AreaLayout),
  'chuva-caotica': (kit, layout) => new ChuvaView(kit, layout as ChuvaLayout),
  treino: (kit, layout) => new TreinoView(kit, layout as TreinoLayout),
};

export function viewFor(id: string): ViewFactory {
  const factory = VIEWS[id];
  if (!factory) throw new Error(`Falta registrar a view do minigame "${id}" em src/minigames/views.ts`);
  return factory;
}
