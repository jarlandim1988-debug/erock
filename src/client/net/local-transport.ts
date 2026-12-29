import { Room } from '../../core/room/room.ts';
import { TICK } from '../../core/sim/tuning.ts';
import { cleanLoadout, randomLoadout } from '../../meta/catalog.ts';
import { MINIGAMES } from '../../minigames/catalog.ts';
import type { Transport, TransportHandlers } from './transport.ts';

const ME = 'local';
/** Depois de uma travada longa, desiste de recuperar o tempo perdido. */
const MAX_STEPS = 8;

/** Sala simulada dentro da própria página: jogar com bots ou com alguém no mesmo teclado. */
export function localTransport(handlers: TransportHandlers): Transport {
  const room = new Room({
    code: 'LOCAL',
    kind: 'local',
    seed: Math.floor(Math.random() * 2 ** 31),
    minigames: MINIGAMES,
    cleanLoadout,
    randomLoadout,
    send: (_client, message) => handlers.message(message),
  });
  let pending = 0;
  return {
    online: false,
    send(message) {
      switch (message.t) {
        case 'create':
        case 'quick':
        case 'join':
          handlers.message({ t: 'welcome', client: ME, token: '' });
          room.join(ME, message.profile);
          break;
        case 'ping':
        case 'resume':
          break; // Não há conexão para medir nem retomar.
        default:
          room.handle(ME, message);
      }
    },
    tick(dt) {
      pending += dt;
      for (let steps = 0; pending >= TICK; steps++) {
        if (steps === MAX_STEPS) {
          pending = 0;
          return;
        }
        room.step(TICK);
        pending -= TICK;
      }
    },
    close() {
      room.leave(ME);
    },
  };
}
