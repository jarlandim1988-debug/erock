import { h, type Props } from './dom.ts';
import { icon, type IconName } from './icons.ts';

type Tone = 'primary' | 'light' | 'dark' | 'go';

interface ButtonOptions {
  label: string;
  icon?: IconName;
  tone?: Tone;
  /** Tamanho: `big` é a ação principal da tela. */
  size?: 'big' | 'small';
  onClick: () => void;
  disabled?: boolean;
  /** Só o ícone aparece; o rótulo fica para leitor de tela. */
  iconOnly?: boolean;
  attrs?: Props;
}

export function button(o: ButtonOptions): HTMLButtonElement {
  const classes = ['btn', `btn-${o.tone ?? 'light'}`, o.size && `btn-${o.size}`, o.iconOnly && 'btn-icon'].filter(Boolean).join(' ');
  return h(
    'button',
    { type: 'button', class: classes, disabled: o.disabled, 'aria-label': o.iconOnly ? o.label : undefined, on: { click: o.onClick }, ...o.attrs },
    o.icon && icon(o.icon),
    !o.iconOnly && h('span', null, o.label),
  );
}

/** Valor em moedas, sempre com o mesmo desenho. */
export const coins = (amount: number | string, className = ''): HTMLElement =>
  h('span', { class: `coins ${className}` }, icon('coin', 22), h('b', null, amount));

/** Bolinha de notificação; some quando a contagem é zero. */
export const badge = (count: number): HTMLElement | null =>
  count > 0 ? h('span', { class: 'badge', 'aria-label': `${count} novidades` }, count > 9 ? '9+' : count) : null;

export const progress = (value: number, goal: number): HTMLElement =>
  h(
    'div',
    { class: 'progress', role: 'progressbar', 'aria-valuenow': value, 'aria-valuemin': 0, 'aria-valuemax': goal },
    h('i', { style: { width: `${Math.min(100, (value / goal) * 100)}%` } }),
    h('span', null, `${value}/${goal}`),
  );

/** Cabeçalho das telas de menu: voltar, título e o que vier à direita. */
export const screenHeader = (title: string, onBack: () => void, ...right: (Node | null)[]): HTMLElement =>
  h(
    'header',
    { class: 'screen-header' },
    button({ label: 'Voltar', icon: 'back', iconOnly: true, onClick: onBack }),
    h('h1', null, title),
    h('div', { class: 'header-side' }, right),
  );

interface ChoiceOptions<T extends string | number> {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onPick: (value: T) => void;
  disabled?: boolean;
}

/** Escolha entre poucas opções, todas à vista. */
export function segmented<T extends string | number>(o: ChoiceOptions<T>): HTMLElement {
  const group = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': o.label });
  const paint = (value: T): void => {
    group.replaceChildren(
      ...o.options.map((option) =>
        h('button', {
          type: 'button', role: 'radio', 'aria-checked': String(option.value === value), disabled: o.disabled,
          on: {
            click: () => {
              paint(option.value);
              o.onPick(option.value);
            },
          },
        }, option.label),
      ),
    );
  };
  paint(o.value);
  return group;
}

export function toggle(label: string, value: boolean, onChange: (value: boolean) => void, hint?: string): HTMLElement {
  const input = h('input', { type: 'checkbox', role: 'switch', on: { change: () => onChange(input.checked) } });
  input.checked = value;
  return h('label', { class: 'row' }, h('span', { class: 'row-text' }, label, hint && h('small', null, hint)), h('span', { class: 'switch' }, input, h('i')));
}

interface SliderOptions {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
  onChange: (value: number) => void;
  hint?: string;
}

export function slider(o: SliderOptions): HTMLElement {
  const output = h('output', null, o.format(o.value));
  const input = h('input', {
    type: 'range', min: o.min, max: o.max, step: o.step, 'aria-label': o.label,
    on: {
      input: () => {
        const value = Number(input.value);
        output.textContent = o.format(value);
        paint();
        o.onChange(value);
      },
    },
  });
  input.value = String(o.value);
  const paint = (): void => input.style.setProperty('--fill', `${((Number(input.value) - o.min) / (o.max - o.min)) * 100}%`);
  paint();
  return h('div', { class: 'row' }, h('span', { class: 'row-text' }, o.label, o.hint && h('small', null, o.hint)), h('span', { class: 'slider' }, input, output));
}
