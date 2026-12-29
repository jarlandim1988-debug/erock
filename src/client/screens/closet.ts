import type { Loadout } from '../../core/room/protocol.ts';
import { itemById, itemsOf, type CosmeticItem, type Rarity, type Slot } from '../../meta/catalog.ts';
import { owns } from '../../meta/inventory.ts';
import type { App, Screen } from '../app/app.ts';
import { seatColor } from '../render/palette.ts';
import { ShowScene } from '../render/show-scene.ts';
import { button, coins, progress, screenHeader } from '../ui/components.ts';
import { fill, h, replay } from '../ui/dom.ts';
import { icon } from '../ui/icons.ts';

const SLOTS: readonly { slot: Slot; label: string }[] = [
  { slot: 'body', label: 'Personagem' },
  { slot: 'hat', label: 'Chapéu' },
  { slot: 'trail', label: 'Rastro' },
];
const RARITY: Record<Rarity, string> = { comum: 'Comum', raro: 'Raro', epico: 'Épico', lendario: 'Lendário' };
const RARITY_COLOR: Record<Rarity, string> = { comum: '#7d6a83', raro: '#1f66c4', epico: '#8a35cc', lendario: '#b85f00' };

interface ClosetOptions {
  /** Loja mostra só o que se vende, com promoções; skins mostra tudo, com cadeados. */
  shop: boolean;
  /** Mostra a pessoa vestindo o item escolhido. */
  preview: (wearing: Loadout, slot: Slot) => void;
  /** Vestiu ou comprou algo. */
  celebrate?: () => void;
  /** Mostrar atalhos para outras telas (não faz sentido dentro do lobby). */
  links: boolean;
}

/**
 * Miolo comum de Skins, Loja e da troca de roupa no lobby: abas, grade de itens
 * e o detalhe do item escolhido com a ação que cabe a ele.
 */
function createCloset(app: App, o: ClosetOptions): { el: HTMLElement; purse: HTMLElement; dispose: () => void } {
  const { economy } = app;
  let slot: Slot = 'body';
  let selected = economy.profile.equipped.body;
  let busy = false;
  const seen = new Set<string>();

  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  const grid = h('div', { class: 'panel items scroll' });
  const detail = h('div', { class: 'panel detail', 'aria-live': 'polite' });
  const purse = h('div', { class: 'purse' });
  const el = h('div', { class: 'side', 'data-cover': true }, tabs, grid, detail);

  const pick = (item: CosmeticItem): void => {
    selected = item.id;
    slot = item.slot;
    app.audio.play('click');
    paint();
  };

  const paint = (): void => {
    const { profile } = economy;
    fill(purse, coins(profile.coins));
    fill(
      tabs,
      SLOTS.map((s) => {
        const fresh = profile.unseen.some((id) => itemById(id)?.slot === s.slot);
        return h('button', {
          type: 'button', role: 'tab', 'aria-selected': String(s.slot === slot),
          on: { click: () => pick(itemById(profile.equipped[s.slot]) as CosmeticItem) },
        }, s.label, !o.shop && fresh && h('span', { class: 'badge' }, '!'));
      }),
    );
    const scroll = grid.scrollTop;
    fill(grid, o.shop ? shopItems() : itemsOf(slot).map((item) => card(item)));
    grid.scrollTop = scroll;

    const item = itemById(selected) as CosmeticItem;
    fill(detail, describe(item));
    o.preview({ ...profile.equipped, [item.slot]: item.id }, item.slot);
  };

  const shopItems = (): (HTMLElement | HTMLElement[])[] => {
    const forSale = itemsOf(slot).filter((item) => item.unlock.by === 'shop');
    return [
      h('h2', null, 'Ofertas de hoje', h('small', null, 'trocam à meia-noite')),
      economy.offers().map((offer) => card(offer.item, offer.fullPrice)),
      h('h2', null, SLOTS.find((s) => s.slot === slot)?.label),
      forSale.map((item) => card(item)),
    ];
  };

  const card = (item: CosmeticItem, fullPrice?: number): HTMLElement => {
    const { profile } = economy;
    const mine = owns(profile, item.id);
    const worn = profile.equipped[item.slot] === item.id;
    const price = economy.priceOf(item.id);
    const isNew = profile.unseen.includes(item.id);
    if (isNew && !o.shop) seen.add(item.id);
    return h(
      'button',
      {
        type: 'button', class: `item ${mine || o.shop ? '' : 'is-locked'}`, 'data-rarity': item.rarity, 'aria-pressed': String(item.id === selected),
        'aria-label': `${item.name}, ${worn ? 'em uso' : mine ? 'é seu' : price ? `${price} moedas` : 'bloqueado'}`,
        on: { click: () => pick(item) },
      },
      app.portraits.item(item, profile.equipped.body),
      h('b', null, item.name),
      !mine && price !== null && coins(price),
      !mine && fullPrice !== undefined && h('s', null, fullPrice),
      worn ? h('span', { class: 'item-on' }, icon('check', 17)) : !mine && !o.shop && h('span', { class: 'item-lock' }, icon('lock', 16)),
      o.shop && mine && !worn && h('span', { class: 'item-on' }, icon('check', 17)),
      isNew && !o.shop && h('span', { class: 'item-new' }, 'Novo'),
      !mine && fullPrice !== undefined && h('span', { class: 'item-off' }, '-30%'),
    );
  };

  const describe = (item: CosmeticItem): (HTMLElement | null)[] => {
    const { profile } = economy;
    const intro = [
      h('span', { class: 'rarity', style: { '--rarity': RARITY_COLOR[item.rarity] } }, RARITY[item.rarity]),
      h('h2', null, item.name),
      h('p', null, item.blurb),
    ];
    if (profile.equipped[item.slot] === item.id) return [...intro, button({ label: 'Em uso', icon: 'check', disabled: true, onClick: () => {} })];
    if (owns(profile, item.id)) return [...intro, button({ label: 'Usar', icon: 'shirt', tone: 'go', onClick: () => void wear(item) })];
    const price = economy.priceOf(item.id);
    if (price !== null) return [...intro, button({ label: `Comprar por ${price}`, icon: 'coin', tone: 'primary', onClick: () => void purchase(item, price) })];

    const reward = economy.rewards().find((r) => r.prize.item === item.id);
    return [
      ...intro,
      h('p', null, item.unlock.by === 'reward' ? `${item.unlock.hint} para ganhar` : ''),
      reward && reward.goal > 1 ? h('div', { style: { width: '100%' } }, progress(reward.progress, reward.goal)) : null,
      o.links ? button({ label: 'Ver recompensas', icon: 'gift', onClick: () => app.go('rewards') }) : null,
    ];
  };

  const wear = async (item: CosmeticItem): Promise<void> => {
    const result = await economy.equip(item.id);
    if (!result.ok) return;
    app.audio.play('equip');
    o.celebrate?.();
  };

  const purchase = async (item: CosmeticItem, price: number): Promise<void> => {
    if (busy) return; // clique duplo enquanto a compra está em andamento
    busy = true;
    const result = await economy.buy(item.id);
    busy = false;
    if (result.ok) {
      app.audio.play('buy');
      replay(purse, 'is-richer');
      app.toast(`${item.name} é seu!`, 'good', app.portraits.item(item, economy.profile.equipped.body));
      o.celebrate?.();
      return;
    }
    app.audio.play('deny');
    if (result.error !== 'no-coins') return;
    replay(purse, 'is-short');
    app.toast(`Faltam ${price - economy.profile.coins} moedas. Jogue ou resgate recompensas.`, 'bad');
  };

  const off = economy.events.on('change', paint);
  paint();
  return {
    el,
    purse,
    dispose() {
      off();
      economy.markSeen([...seen]);
    },
  };
}

function closetScreen(app: App, shop: boolean): Screen {
  const scene = new ShowScene('solo', app.stage.quality);
  app.stage.show(scene);
  const closet = createCloset(app, {
    shop,
    links: true,
    celebrate: () => scene.celebrate(),
    preview: (loadout, slot) =>
      scene.setFigures([{ id: 'eu', loadout, color: seatColor(0), action: slot === 'trail' ? 'run' : 'idle' }]),
  });
  const el = h(
    'div', { class: 'split' },
    screenHeader(shop ? 'Loja' : 'Skins', () => app.go('home'), closet.purse, shop
      ? button({ label: 'Skins', icon: 'shirt', size: 'small', onClick: () => app.go('skins') })
      : button({ label: 'Loja', icon: 'bag', size: 'small', onClick: () => app.go('shop') })),
    turntable(scene),
    closet.el,
  );
  return { el, dispose: closet.dispose };
}

/** Arrastar sobre o 3D gira o personagem. */
function turntable(scene: ShowScene): HTMLElement {
  let last: number | null = null;
  return h('div', {
    style: { 'grid-column': '1', 'grid-row': '2', 'pointer-events': 'auto', 'touch-action': 'none', cursor: 'grab' },
    'aria-hidden': 'true',
    on: {
      pointerdown: (event) => {
        last = event.clientX;
        (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
      },
      pointermove: (event) => {
        if (last === null) return;
        scene.turn((last - event.clientX) * 0.012);
        last = event.clientX;
      },
      pointerup: () => (last = null),
      pointercancel: () => (last = null),
    },
  });
}

export const skinsScreen = (app: App): Screen => closetScreen(app, false);
export const shopScreen = (app: App): Screen => closetScreen(app, true);

/** Troca de roupa sem sair do lobby. */
export function openCloset(app: App, onChange: () => void): void {
  const closet = createCloset(app, { shop: false, links: false, preview: () => {}, celebrate: onChange });
  app.openOverlay(
    h(
      'div', { class: 'scrim' },
      h(
        'div', { class: 'panel dialog' },
        h('header', null, h('h2', null, 'Trocar skin'), closet.purse, button({ label: 'Fechar', icon: 'close', iconOnly: true, onClick: () => app.closeOverlay() })),
        h('div', { style: { display: 'flex', 'flex-direction': 'column', padding: '14px', 'min-height': '0', flex: '1' } }, closet.el),
      ),
    ),
    closet.dispose,
  );
}
