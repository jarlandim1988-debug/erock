type Child = Node | string | number | false | null | undefined | readonly Child[];

type Handlers = { [K in keyof HTMLElementEventMap]?: (event: HTMLElementEventMap[K]) => void };

export interface Props {
  class?: string;
  /** Ouvintes de evento: { click: ..., input: ... }. */
  on?: Handlers;
  /** Variáveis e estilos: { '--cor': '#f00' }. */
  style?: Record<string, string>;
  [attribute: string]: unknown;
}

/**
 * Cria um elemento. É o suficiente para telas pequenas sem trazer um framework.
 * Texto entra sempre como texto (nunca como HTML): nome de jogador vindo da
 * rede não consegue injetar nada na página.
 */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') el.className = String(value);
    else if (key === 'on') for (const [type, fn] of Object.entries(value as Handlers)) el.addEventListener(type, fn as EventListener);
    else if (key === 'style') for (const [name, v] of Object.entries(value as Record<string, string>)) el.style.setProperty(name, v);
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  append(el, children);
  return el;
}

function append(parent: Node, children: readonly Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) append(parent, child);
    else parent.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

/** Troca todo o conteúdo de um elemento. */
export function fill(el: Element, ...children: Child[]): void {
  el.replaceChildren();
  append(el, children);
}

/** Toca uma animação CSS uma vez, do começo, e limpa a classe quando ela termina. */
export function replay(el: Element, className: string): void {
  el.classList.remove(className);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(className);
  el.addEventListener('animationend', () => el.classList.remove(className), { once: true });
}
