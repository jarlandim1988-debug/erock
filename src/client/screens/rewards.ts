import { itemById } from '../../meta/catalog.ts';
import type { RewardCard } from '../../meta/rewards.ts';
import type { App, Screen } from '../app/app.ts';
import { seatColor } from '../render/palette.ts';
import { ShowScene } from '../render/show-scene.ts';
import { button, coins, progress, screenHeader } from '../ui/components.ts';
import { fill, h, replay } from '../ui/dom.ts';
import { icon } from '../ui/icons.ts';

const GROUPS: readonly { group: RewardCard['group']; title: string }[] = [
  { group: 'missoes', title: 'Missões de hoje' },
  { group: 'tempo', title: 'Tempo de jogo' },
  { group: 'conquistas', title: 'Conquistas' },
];

/** Recompensas: login diário, missões, tempo jogado e conquistas. */
export function rewardsScreen(app: App): Screen {
  const { economy } = app;
  const scene = new ShowScene('solo', app.stage.quality);
  const dress = (): void => scene.setFigures([{ id: 'eu', loadout: economy.profile.equipped, color: seatColor(0) }]);
  dress();
  app.stage.show(scene);

  const purse = h('div', { class: 'purse' });
  const list = h('div', { class: 'panel rewards scroll' });

  const claim = async (card: RewardCard): Promise<void> => {
    const result = await economy.claim(card.id);
    if (!result.ok) return;
    const item = result.value.item ? itemById(result.value.item) : undefined;
    app.audio.play(item ? 'win' : 'coin');
    replay(purse, 'is-richer');
    scene.celebrate(item ? 2.6 : 1);
    if (!item) {
      app.toast(`+${result.value.coins} moedas`, 'good');
      return;
    }
    // Item ganho: aparece vestido na hora, para dar vontade de usar.
    scene.setFigures([{ id: 'eu', loadout: { ...economy.profile.equipped, [item.slot]: item.id }, color: seatColor(0), action: item.slot === 'trail' ? 'run' : 'idle' }]);
    const extra = result.value.coins > 0 ? ` e ${result.value.coins} moedas` : '';
    app.toast(`Você ganhou: ${item.name}${extra}!`, 'good', app.portraits.item(item, economy.profile.equipped.body));
  };

  const prize = (card: RewardCard): (HTMLElement | null)[] => {
    const item = card.prize.item ? itemById(card.prize.item) : undefined;
    return [item ? app.portraits.item(item, economy.profile.equipped.body) : null, card.prize.coins ? coins(card.prize.coins) : null];
  };

  const day = (card: RewardCard): HTMLElement => {
    const content = [h('b', null, card.title), ...prize(card), card.state === 'claimed' ? h('span', { class: 'tick' }, icon('check', 18)) : null];
    return card.state === 'ready'
      ? h('button', { type: 'button', class: 'day is-ready', 'aria-label': `Resgatar ${card.title}`, on: { click: () => void claim(card) } }, content)
      : h('div', { class: `day is-${card.state}` }, content);
  };

  const row = (card: RewardCard): HTMLElement =>
    h(
      'div', { class: `reward is-${card.state}` },
      h('b', null, card.title),
      progress(card.progress, card.goal),
      h(
        'div', { class: 'reward-end' },
        card.state === 'ready'
          ? button({ label: 'Resgatar', tone: 'go', size: 'small', onClick: () => void claim(card) })
          : card.state === 'claimed' ? h('span', { class: 'tick', role: 'img', 'aria-label': 'Resgatada' }, icon('check', 18)) : null,
        ...(card.state === 'claimed' ? [] : prize(card)),
      ),
    );

  const paint = (): void => {
    fill(purse, coins(economy.profile.coins));
    const cards = economy.rewards();
    const scroll = list.scrollTop;
    fill(
      list,
      h('section', null, h('h2', null, 'Login diário'), h('div', { class: 'week' }, cards.filter((c) => c.group === 'login').map(day))),
      GROUPS.map(({ group, title }) =>
        h('section', null, h('h2', null, title), h('div', { class: 'reward-list' }, cards.filter((c) => c.group === group).map(row))),
      ),
    );
    list.scrollTop = scroll;
  };
  const off = economy.events.on('change', paint);
  paint();

  return {
    el: h(
      'div', { class: 'split' },
      screenHeader('Recompensas', () => app.go('home'), purse),
      h('div', { class: 'side', 'data-cover': true }, list),
    ),
    dispose: off,
  };
}
