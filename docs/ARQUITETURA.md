# Arquitetura do erock

Party game 3D de empurrão: 5 minigames curtos, até 8 pessoas, com amigos, desconhecidos ou bots.

**Ideia central:** a simulação do jogo é código puro, que não sabe o que é tela, rede ou navegador. A mesma simulação roda na aba (sala local) e no servidor (sala online). Tudo o que é visual, som e interface fica em volta dela e pode ser trocado sem mexer nas regras.

## Stack e por quê

| Escolha | Motivo |
|---|---|
| TypeScript estrito | A mesma linguagem no navegador e no servidor permite **compartilhar a simulação** em vez de escrevê-la duas vezes. |
| Three.js para o 3D | Leve (o jogo inteiro tem ~215 KB comprimido), abre por link no celular e não impõe física própria. |
| Física própria (~320 linhas) | Precisa rodar igual sem tela, no servidor e nos testes. A de uma engine viria presa à renderização. |
| WebSocket com servidor autoritativo | O cliente só envia direção e botão. Ninguém ganha adulterando o próprio jogo. |
| Interface em HTML/CSS por cima do 3D | Texto nítido, acessível e responsivo, sem recriar botões dentro do WebGL. |
| Node executa os `.ts` direto | O servidor não tem etapa de compilação. |

## Camadas

```mermaid
flowchart TB
  subgraph cliente["src/client (navegador)"]
    telas["screens/ e ui/<br/>telas em HTML"]
    app["app/<br/>máquina de telas"]
    render["render/<br/>palco 3D, câmera, efeitos"]
    io["input/ e audio/"]
    net["net/<br/>sessão, interpolação, transporte"]
  end
  subgraph puro["Núcleo puro (sem DOM, sem Node)"]
    meta["src/meta<br/>economia, skins, loja,<br/>recompensas, configurações"]
    core["src/core<br/>simulação, bots, partida, sala"]
    logic["src/minigames/*/logic.ts<br/>regras de cada minigame"]
  end
  view["src/minigames/*/view.ts<br/>visual de cada minigame"]
  servidor["src/server<br/>HTTP + WebSocket"]

  telas --> app --> net --> core
  telas --> meta
  render --> view --> logic --> core
  app --> render & io
  servidor --> core & logic
```

**Regra de dependência:** as setas só apontam para dentro. `core`, `meta` e os `logic.ts` são compilados por um `tsconfig.core.json` sem as bibliotecas de navegador e de Node: usar `window`, `document` ou `setTimeout` ali **quebra o typecheck**. A regra é verificada, não combinada.

```
src/
  core/        simulação, partida e sala (puro)
    lib/         RNG com semente, eventos, máquina de estados, interpolação
    sim/         mundo, física e TODOS os números de "sensação" (tuning.ts)
    minigame/    contrato Minigame e Round (o loop base)
    bots/        direção por perigo e vontade; quem controla os bots
    match/       fases, rotação e placar
    room/        lobby, anfitrião, protocolo e validação
  minigames/   uma pasta por minigame: logic.ts (regras) + view.ts (visual)
    catalog.ts   registro das regras     views.ts  registro dos visuais
  meta/        perfil, inventário, loja, recompensas, configurações (puro)
  client/      app, telas, 3D, controles, áudio, rede
  server/      salas online e entrega dos arquivos
tests/         espelha src/
scripts/       balance.ts: mede o ritmo dos minigames sem abrir tela
```

## Fluxo de estados

São **duas máquinas**, com a mesma classe (`core/lib/fsm.ts`). Transição que não está na tabela lança erro na hora, com origem e destino.

### Telas (`client/app/flow.ts`)

```mermaid
stateDiagram-v2
  [*] --> boot
  boot --> home
  home --> play
  home --> skins
  home --> shop
  home --> rewards
  home --> tutorial
  skins --> shop
  shop --> skins
  tutorial --> play
  play --> lobby
  play --> match: rápida contra bots
  lobby --> match
  match --> podium
  podium --> lobby: revanche
  podium --> home
  match --> home: saiu ou caiu
  lobby --> home
```

Skins, loja, recompensas e tutorial também voltam para `home`. **Opções não é um estado**: é uma sobreposição que abre por cima de qualquer tela, então o fluxo nunca se perde. Em sala local ela pausa a partida; online a partida segue, e a tela avisa.

### Partida (`core/match/match.ts`)

```mermaid
stateDiagram-v2
  [*] --> intro
  intro --> countdown: 4 s, ou todos pulam
  countdown --> playing: 3, 2, 1, VALENDO!
  playing --> finish: sobrou um, chegou ou acabou o tempo
  finish --> result: 2 s de comemoração
  result --> intro: próxima rodada
  result --> over: última rodada
  over --> [*]
```

Quem manda nesta é a sala (local ou servidor); o cliente apenas exibe a fase anunciada. A rotação funciona como um baralho: joga todos os minigames antes de repetir algum. A última rodada vale o dobro.

## Do aperto do botão ao pixel

```mermaid
sequenceDiagram
  participant I as InputManager
  participant S as RoomSession
  participant R as Room, Match, Round
  participant B as SnapshotBuffer
  participant G as GameScene + ArenaView
  I->>S: direção (já girada pela câmera) + contador de apertos
  S->>R: input (mesma aba ou WebSocket)
  R->>R: física e regras a 60 passos por segundo
  R->>B: estado + acontecimentos (60/s local, 30/s online)
  B->>G: estado interpolado, sempre andando para a frente
  G->>G: posiciona bonecos, cenário, partículas e som
```

Dois detalhes que evitam defeitos clássicos:

- O botão de ação viaja como **contador**, não como "está apertado". Um toque rápido entre dois pacotes não se perde.
- A interpolação funciona para o estado de **qualquer** minigame sem código extra, com três regras: número é coisa contínua, valor discreto é texto, e itens que nascem e morrem têm `id`.

## Como criar um minigame

O núcleo já cuida de movimento, investida, knockback, queda, tempo, placar e bots com reflexo. Um minigame responde só ao que é dele. São **dois arquivos e dois registros**, sem tocar em `core/`.

**1. Regras** em `src/minigames/tapete-voador/logic.ts`:

```ts
import { steer, wander } from '../../core/bots/steering.ts';
import type { Vec } from '../../core/lib/math.ts';
import { Minigame, type Arena, type BotMind, type Intent, type MinigameDef } from '../../core/minigame/minigame.ts';
import { SOLID, type Surface } from '../../core/sim/types.ts';
import type { Player } from '../../core/sim/world.ts';

export interface TapeteState { width: number }

/** Um tapete que encurta: quem sobrar em cima vence. */
class TapeteVoador extends Minigame<TapeteState, null> {
  readonly arena: Arena = { width: 20, height: 8, walls: false };
  private width = 20;

  spawn(index: number, total: number): Vec {
    return { x: 6 + (index / total) * 8, y: 2 + (index % 3) * 2 };
  }
  surfaceAt(x: number, y: number): Surface | null {
    const inside = Math.abs(x - 10) < this.width / 2 && y > 0 && y < 8;
    return inside ? SOLID : null;
  }
  update(dt: number): void {
    this.width = Math.max(0, this.width - dt * 0.6);
  }
  state(): TapeteState {
    return { width: this.width };
  }
  layout(): null {
    return null;
  }
  think(me: Player, mind: BotMind): Intent {
    const want = wander(mind, me, this.arena, this.world.time);
    const dir = steer(me, want, (x, y) => (this.surfaceAt(x, y) ? 0 : 1));
    return { ...dir, dash: mind.rng.chance(0.03) };
  }
}

export const tapeteVoador: MinigameDef = {
  id: 'tapete-voador',
  name: 'Tapete Voador',
  rule: 'O tapete encolhe. Não seja o primeiro a cair!',
  hint: 'Fique no meio e empurre quem chegar.',
  seconds: 45,
  create: (world) => new TapeteVoador(world),
};
```

**2. Visual** em `src/minigames/tapete-voador/view.ts`:

```ts
import { BoxGeometry, MeshStandardMaterial, type Mesh } from 'three';
import { ArenaView, type ArenaKit } from '../../client/render/arena-view.ts';
import type { CameraShot } from '../../client/render/framing.ts';
import type { SkyLook } from '../../client/render/sky.ts';
import type { TapeteState } from './logic.ts';

export class TapeteView extends ArenaView<TapeteState, null> {
  readonly look: SkyLook = {
    sky: ['#5a2a83', '#f28a5b', '#ffd08a'],
    sun: { color: '#fff0d0', power: 3, from: [-6, 16, 8] },
    ambient: { sky: '#ffe6d0', ground: '#a0608a', power: 0.9 },
  };
  private readonly rug: Mesh;

  constructor(kit: ArenaKit) {
    super(kit, null);
    this.rug = this.mesh(new BoxGeometry(1, 0.3, 8), new MeshStandardMaterial({ color: '#e2264a' }));
    this.rug.position.set(10, -0.15, 4);
  }
  shot(): CameraShot {
    return { x: 10, y: 4, width: 21, depth: 9, headroom: 2, yaw: 0, pitch: 50 };
  }
  update(state: TapeteState): void {
    this.rug.scale.x = Math.max(0.01, state.width);
  }
}
```

**3. Registros:** some `tapeteVoador` à lista em `catalog.ts` e `'tapete-voador': (kit) => new TapeteView(kit)` em `views.ts`.

Pronto: ele entra no sorteio, no tutorial, na vitrine da tela inicial e nos **testes de contrato** (`tests/minigames/contract.test.ts`), que conferem sozinhos se ele termina, se classifica todo mundo, se ninguém nasce no vazio e se o estado sobrevive à rede. Este exemplo foi executado e passa em todos.

Ganchos opcionais, com padrão de "último em pé vence": `start`, `obstacles`, `onHit`, `onTouch`, `onFall`, `isOver`, `ranking`. Depois, rode `npm run balance` para ver quanto dura uma rodada com 2, 4 e 8 jogadores.

## Rede

`RoomSession` é a única coisa que as telas conhecem. Ela fala com um `Transport`, e há dois: `local-transport` (a sala dentro da página) e `socket-transport` (WebSocket). Dos dois lados está a mesma classe `Room`, por isso jogar com bots e jogar online se comportam igual.

- **Autoridade:** toda mensagem passa por `parseClientMessage`, que devolve só campos conhecidos com os tipos certos. A sala confere se o lugar pertence a quem mandou, e a física corta entrada maior que 1.
- **Abuso:** mensagens limitadas a 2 KB e ~120 por segundo; passou disso, desconecta.
- **Queda:** quem cai no meio da partida é substituído por um bot, e a partida continua.
- **Salas:** privada por código (sem vogais, para nunca formar palavra), pública para desconhecidos (começa sozinha em 20 s e completa com bots) e local.

## Economia e persistência

Comprar, equipar, resgatar e pagar a partida são **funções puras**: recebem um perfil e devolvem outro (`meta/shop.ts`, `inventory.ts`, `rewards.ts`). As telas usam a interface `Economy`, cujas operações já são assíncronas.

Hoje a implementação é `LocalEconomy`, que salva no aparelho. **Ela não resiste a trapaça**, porque roda no cliente. Para valer de verdade: guarde o perfil num banco, rode as mesmas funções no servidor e escreva uma `RemoteEconomy` com a mesma interface. Nenhuma tela muda.

Dados salvos são lidos de forma defensiva: arquivo corrompido, antigo ou editado à mão vira um perfil válido em vez de travar o jogo. Se o navegador bloquear o armazenamento, o jogo funciona e só não lembra depois.

## Testes

`npm test` cobre física, regras de cada minigame, contrato comum, partida, sala, protocolo, economia, configurações, interpolação, câmera e o servidor com WebSockets reais. A simulação usa RNG com semente: mesma semente e mesmas entradas dão a mesma rodada.

## Limites conhecidos

| Hoje | Próximo passo |
|---|---|
| Online, o próprio boneco aparece com um pequeno atraso (interpolação, sem predição) | Prever o movimento local com a mesma física e corrigir com o servidor |
| Quem cai vira bot e não volta para a mesma partida | Token de reconexão com o lugar reservado por alguns segundos |
| Economia salva no aparelho | `RemoteEconomy` + contas |
| Um processo de servidor, limitado a 400 salas. Medido: 100 salas cheias usam ~13% de um núcleo na simulação, sem contar o envio pela rede | Medir com tráfego real e, se preciso, dividir salas entre processos |
| Estados enviados em JSON completo (1,2 a 2,6 KB cada, 30 por segundo) | Formato binário ou só as diferenças |
