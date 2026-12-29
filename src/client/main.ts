import '@fontsource/bagel-fat-one/latin-400.css';
import '@fontsource-variable/rubik/wght.css';
import './ui/theme.css';
import { LocalEconomy } from '../meta/economy.ts';
import { DEFAULT_SETTINGS, SettingsStore } from '../meta/settings.ts';
import { App } from './app/app.ts';
import { BrowserStorage } from './app/browser-storage.ts';
import { AudioEngine } from './audio/audio.ts';
import { InputManager } from './input/input.ts';
import { prefersTouch } from './input/touch-pad.ts';
import { hasRemoteServer, serverUrl } from './net/server-url.ts';
import { ServerWatch, socketProbe } from './net/server-watch.ts';
import { Portraits } from './render/portraits.ts';
import { Stage } from './render/stage.ts';
import { h } from './ui/dom.ts';

/** Ponto de montagem: cria os serviços, entrega ao App e sai de cena. */
async function boot(): Promise<void> {
  document.documentElement.classList.toggle('has-touch', prefersTouch());
  // Os textos dentro do 3D são desenhados em textura: a fonte precisa estar pronta antes.
  await Promise.race([
    Promise.all([document.fonts.load('40px "Bagel Fat One"'), document.fonts.load('16px "Rubik Variable"')]),
    new Promise((resolve) => setTimeout(resolve, 2500)),
  ]);

  const storage = new BrowserStorage();
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const settings = new SettingsStore(storage, { ...DEFAULT_SETTINGS, graphics: { ...DEFAULT_SETTINGS.graphics, shake: !calm } });
  const economy = new LocalEconomy(storage, () => new Date(), `Visitante ${10 + Math.floor(Math.random() * 90)}`);
  const app = new App({
    settings,
    economy,
    audio: new AudioEngine(settings),
    input: new InputManager(settings),
    stage: new Stage(document.getElementById('stage') as HTMLCanvasElement),
    portraits: new Portraits(),
    server: new ServerWatch(socketProbe(serverUrl()), { patient: hasRemoteServer }),
  });
  app.start();
}

boot().catch((error: unknown) => {
  console.error(error);
  document.getElementById('screen')?.replaceChildren(
    h('div', { class: 'fatal' }, h('div', { class: 'panel' }, h('h1', null, 'Não deu para abrir o jogo'), h('p', null, 'Este navegador não conseguiu iniciar o 3D (WebGL). Tente atualizar o navegador ou ligar a aceleração de vídeo nas configurações dele.'))),
  );
});
