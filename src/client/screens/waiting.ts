import type { App } from '../app/app.ts';
import { button } from '../ui/components.ts';
import { h } from '../ui/dom.ts';

interface WaitingOptions {
  title: string;
  text: string;
  /** Botão de desistir; também vale para Esc. */
  cancel: string;
  onCancel: () => void;
}

export interface Waiting {
  say(title: string, text: string): void;
  /** Acabou a espera (não conta como desistência). */
  close(): void;
}

/** Painel de espera: diz o que está acontecendo e sempre deixa sair. */
export function openWaiting(app: App, o: WaitingOptions): Waiting {
  const title = h('h2', null, o.title);
  const text = h('p', null, o.text);
  let over = false;
  app.openOverlay(
    h(
      'div', { class: 'scrim' },
      h(
        'div', { class: 'panel dialog waiting', role: 'alertdialog', 'aria-label': o.title, 'aria-live': 'polite' },
        h('div', { class: 'juggle', 'aria-hidden': 'true' }, h('i', null), h('i', null), h('i', null)),
        title,
        text,
        button({ label: o.cancel, onClick: () => app.closeOverlay(), attrs: { 'data-focus': true } }),
      ),
    ),
    () => {
      if (!over) o.onCancel();
      over = true;
    },
  );
  return {
    say(newTitle, newText) {
      title.textContent = newTitle;
      text.textContent = newText;
    },
    close() {
      if (over) return;
      over = true;
      app.closeOverlay();
    },
  };
}
