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

Precisa do Node 22.18 ou mais novo.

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

Qualquer hospedagem que rode Node e aceite WebSocket serve. Instale com `npm ci`, compile com `npm run build` e inicie com `npm start`. Se o jogo e o servidor ficarem em endereços diferentes, compile com `VITE_SERVER_URL=wss://seu-servidor/ws`.

Sem servidor (por exemplo, em hospedagem só de arquivos), o jogo funciona no modo local: contra bots ou a dois no mesmo teclado.

### Link público no GitHub Pages

O fluxo `.github/workflows/pages.yml` publica o jogo em https://jarlandim1988-debug.github.io/erock/ a cada mudança na `main`. Ele precisa de um ajuste único: em **Settings > Pages**, escolha **GitHub Actions** em **Source**. O Pages só entrega arquivos, então lá vale o modo local; as salas online precisam de um servidor.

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
