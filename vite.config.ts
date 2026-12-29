import type { Server } from 'node:http';
import { defineConfig, type Plugin } from 'vite';
import { attachGameServer } from './src/server/game-server.ts';

/** Em desenvolvimento o servidor de salas sobe junto com o Vite, na mesma porta. */
const gameServer = (): Plugin => ({
  name: 'erock-game-server',
  configureServer(server) {
    const http = server.httpServer as Server | null;
    if (!http) return;
    const game = attachGameServer(http);
    http.once('close', () => game.close());
  },
});

export default defineConfig({
  plugins: [gameServer()],
  // Caminhos relativos: o build roda em qualquer subpasta (itch.io, GitHub Pages...).
  base: './',
  build: {
    target: 'es2022',
    // O Three.js sozinho passa do limite padrão de aviso.
    chunkSizeWarningLimit: 1200,
  },
});
