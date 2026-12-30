# erock

Party game 3D de empurrão no navegador: cinco minigames caóticos para até 8 pessoas, com amigos, desconhecidos ou bots. Um botão só: a **investida**, que salta buracos e arremessa quem estiver na frente.

| Minigame | Em uma frase |
|---|---|
| Chão que Cai | Pisou, caiu. Não pare de correr. |
| Bomba Caótica | Está com a bomba? Encoste em alguém, rápido. |
| Pista Insana | Corrida numa pista diferente a cada rodada. |
| Área Instável | Uma boia gigante que anda, gira e encolhe. Jogue os outros na água. |
| Chuva Caótica | Está chovendo fruta. Fuja das sombras. |

## Rodar

Precisa do Node 22.18 a 24.

```bash
npm install
npm run dev
```

Abra http://localhost:5173. O servidor de salas online sobe junto, na mesma porta. Para jogar com alguém na mesma rede Wi-Fi, use `npm run dev -- --host` e mande o endereço que aparecer.

| Comando | O que faz |
|---|---|
| `npm test` | Testes de física, minigames, partida, sala, economia, rede e servidor |
| `npm run typecheck` | Tipos, incluindo a regra de que o núcleo não usa navegador nem Node |
| `npm run balance` | Joga centenas de rodadas só com bots e mostra o ritmo de cada minigame |
| `npm run build` | Compila o jogo em `dist/` |
| `npm start` | Serve `dist/` e as salas online num processo só (porta 3000 ou `PORT`) |

## Colocar no ar

São duas partes, e elas podem morar em lugares diferentes:

| Parte | O que faz | Onde está |
|---|---|---|
| O jogo | Arquivos que o navegador abre. Sozinho já dá para jogar contra bots ou a dois no teclado | GitHub Pages: https://jarlandim1988-debug.github.io/erock/ |
| O servidor | Junta as pessoas nas salas online | Render, no plano grátis: https://erock.onrender.com |

### O servidor das salas, na Render

Já está criado. Ele só se atualiza sozinho a cada mudança na `main` se o GitHub estiver conectado dentro da Render. Sem isso, depois de mudar algo em `src/server` ou `src/core`, abra o serviço na Render e use **Manual Deploy > Deploy latest commit**; senão o site e o servidor ficam em versões diferentes.

Para criar outro (numa cópia do projeto, por exemplo):

1. Abra o [link de criação](https://render.com/deploy?repo=https://github.com/jarlandim1988-debug/erock) e entre com a sua conta do GitHub. A Render lê o `render.yaml` daqui e já preenche tudo.
2. Confirme a criação e espere aparecer **Live** (alguns minutos).
3. Copie o endereço que ela mostra, algo como `https://erock.onrender.com`.
4. Cole esse endereço em [`.env.production`](.env.production), depois de `VITE_SERVER_URL=`, e envie para a `main`. O site se atualiza sozinho.

O que esperar do plano grátis:

- **Dorme sem uso.** Depois de 15 minutos sem ninguém, leva até 1 minuto para acordar. O jogo avisa e espera.
- **5 GB de tráfego por mês**, o que dá umas 80 horas de partida com 4 amigos e 4 bots. Se acabar, a Render desliga o servidor até o mês virar.
- **Fica nos Estados Unidos** (a Render não tem servidor no Brasil). O jogo prevê o movimento para esconder a distância.
- Se a Render pedir cartão, confira se o plano escolhido é **Free**.

### Em outra hospedagem

Qualquer uma que rode Node 22.18 a 24 e aceite WebSocket serve: `npm ci --include=dev`, `npm run build` e `npm start` (usa a porta de `PORT`). Esse processo entrega o jogo e as salas juntos; se for abrir por ele mesmo, deixe `VITE_SERVER_URL` vazio.

### O jogo, no GitHub Pages

O fluxo `.github/workflows/pages.yml` publica a cada mudança na `main`. Ele precisa de um ajuste único: em **Settings > Pages**, escolha **GitHub Actions** em **Source**.

## Controles

| | Mover | Investida |
|---|---|---|
| Jogador 1 | WASD | Espaço |
| Jogador 2 | Setas | Enter |
| Toque | Arrastar do lado esquerdo | Botão **Empurra!** |
| Gamepad | Analógico esquerdo | Qualquer botão da frente |

Jogando sozinho, os dois conjuntos de teclas funcionam. Tudo pode ser trocado em Opções.

## Entender e expandir

[docs/ARQUITETURA.md](docs/ARQUITETURA.md) explica as camadas, o fluxo de estados, a rede e a economia, e mostra como criar um minigame novo com dois arquivos.
