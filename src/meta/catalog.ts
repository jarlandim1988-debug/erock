import type { Rng } from '../core/lib/rng.ts';
import type { Loadout } from '../core/room/protocol.ts';

export type Slot = 'body' | 'hat' | 'trail';
export type Rarity = 'comum' | 'raro' | 'epico' | 'lendario';

/** Como o item chega ao jogador. `hint` é o que a tela de skins mostra no cadeado. */
export type Unlock =
  | { by: 'start' }
  | { by: 'shop'; price: number }
  | { by: 'reward'; hint: string };

export interface CosmeticItem {
  id: string;
  slot: Slot;
  name: string;
  rarity: Rarity;
  blurb: string;
  unlock: Unlock;
}

const start: Unlock = { by: 'start' };
const shop = (price: number): Unlock => ({ by: 'shop', price });
const reward = (hint: string): Unlock => ({ by: 'reward', hint });

/**
 * Todos os cosméticos do jogo. Para criar um: some a linha aqui e o desenho em
 * client/render/characters.ts (o TypeScript cobra o desenho que faltar).
 */
export const CATALOG = [
  { id: 'pao-de-queijo', slot: 'body', name: 'Pão de Queijo', rarity: 'comum', blurb: 'Quentinho, redondo e perigoso.', unlock: start },
  { id: 'coxinha', slot: 'body', name: 'Coxinha', rarity: 'comum', blurb: 'Começa pela ponta ou pela base?', unlock: start },
  { id: 'brigadeiro', slot: 'body', name: 'Brigadeiro', rarity: 'comum', blurb: 'Some da mesa antes do parabéns.', unlock: shop(150) },
  { id: 'caramelo', slot: 'body', name: 'Vira-lata Caramelo', rarity: 'raro', blurb: 'Dono da rua, do bairro e da partida.', unlock: shop(400) },
  { id: 'capivara', slot: 'body', name: 'Capivara', rarity: 'raro', blurb: 'Nada abala. Nem a bomba.', unlock: shop(500) },
  { id: 'abacaxi', slot: 'body', name: 'Abacaxi', rarity: 'raro', blurb: 'Problema difícil de descascar.', unlock: reward('Vença 3 partidas') },
  { id: 'tucano', slot: 'body', name: 'Tucano', rarity: 'epico', blurb: 'O bico chega antes.', unlock: shop(900) },
  { id: 'onca', slot: 'body', name: 'Onça', rarity: 'epico', blurb: 'Hora de beber água.', unlock: shop(1100) },
  { id: 'tv', slot: 'body', name: 'TV de Tubo', rarity: 'epico', blurb: 'Um tapa do lado e volta a funcionar.', unlock: reward('Entre 7 dias seguidos') },
  { id: 'et', slot: 'body', name: 'E.T. de Varginha', rarity: 'lendario', blurb: 'Nega tudo. Vence tudo.', unlock: reward('Vença 20 partidas') },

  { id: 'sem-chapeu', slot: 'hat', name: 'Sem Chapéu', rarity: 'comum', blurb: 'Cabeça fresca.', unlock: start },
  { id: 'bone', slot: 'hat', name: 'Boné Virado', rarity: 'comum', blurb: 'Aba para trás, juízo também.', unlock: shop(80) },
  { id: 'festa', slot: 'hat', name: 'Chapéu de Festa', rarity: 'comum', blurb: 'O elástico machuca, mas é bonito.', unlock: reward('Jogue 1 partida') },
  { id: 'chinelo', slot: 'hat', name: 'Chinelo Voador', rarity: 'raro', blurb: 'Arremessado por uma mãe a 30 metros.', unlock: shop(250) },
  { id: 'panela', slot: 'hat', name: 'Panela', rarity: 'raro', blurb: 'Capacete aprovado pela vó.', unlock: shop(300) },
  { id: 'cone', slot: 'hat', name: 'Cone de Trânsito', rarity: 'raro', blurb: 'Ninguém sabe de onde veio.', unlock: shop(350) },
  { id: 'laranja', slot: 'hat', name: 'Laranja', rarity: 'epico', blurb: 'Equilíbrio é tudo.', unlock: shop(650) },
  { id: 'cangaceiro', slot: 'hat', name: 'Chapéu de Couro', rarity: 'epico', blurb: 'Respeito no sertão e na arena.', unlock: reward('Vença 10 partidas') },
  { id: 'coroa', slot: 'hat', name: 'Coroa', rarity: 'lendario', blurb: 'Pesada, chamativa, merecida.', unlock: shop(2000) },

  { id: 'poeira', slot: 'trail', name: 'Poeira', rarity: 'comum', blurb: 'O clássico.', unlock: start },
  { id: 'confete', slot: 'trail', name: 'Confete', rarity: 'comum', blurb: 'Quem limpa é o último colocado.', unlock: shop(120) },
  { id: 'bolhas', slot: 'trail', name: 'Bolha de Sabão', rarity: 'raro', blurb: 'Limpinho até no empurrão.', unlock: shop(320) },
  { id: 'fogo', slot: 'trail', name: 'Fogo', rarity: 'epico', blurb: 'Não tente na cozinha.', unlock: shop(700) },
  { id: 'arco-iris', slot: 'trail', name: 'Arco-Íris', rarity: 'lendario', blurb: 'No fim dele tem um pote de knockback.', unlock: shop(1500) },
] as const satisfies readonly CosmeticItem[];

type Entry = (typeof CATALOG)[number];
/** Ids por espaço: quem desenha usa estes tipos, e esquecer um desenho vira erro de compilação. */
export type BodyId = Extract<Entry, { slot: 'body' }>['id'];
export type HatId = Extract<Entry, { slot: 'hat' }>['id'];
export type TrailId = Extract<Entry, { slot: 'trail' }>['id'];

export const DEFAULT_LOADOUT: Loadout = { body: 'pao-de-queijo', hat: 'sem-chapeu', trail: 'poeira' };

const byId = new Map<string, CosmeticItem>(CATALOG.map((item) => [item.id, item]));

export const itemById = (id: string): CosmeticItem | undefined => byId.get(id);

export const itemsOf = (slot: Slot): CosmeticItem[] => CATALOG.filter((item) => item.slot === slot);

/** Troca qualquer id desconhecido ou no espaço errado pelo padrão. */
export function cleanLoadout(loadout: Loadout): Loadout {
  const pick = (slot: Slot): string => (itemById(loadout[slot])?.slot === slot ? loadout[slot] : DEFAULT_LOADOUT[slot]);
  return { body: pick('body'), hat: pick('hat'), trail: pick('trail') };
}

/** Visual sorteado para bots. */
export const randomLoadout = (rng: Rng): Loadout => ({
  body: rng.pick(itemsOf('body')).id,
  hat: rng.pick(itemsOf('hat')).id,
  trail: rng.pick(itemsOf('trail')).id,
});
