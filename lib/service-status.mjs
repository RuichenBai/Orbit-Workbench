import {createConnection} from 'node:net';

export async function portReachable({hosts, port}) {
  for (const host of hosts) {
    const open = await new Promise(resolve => {
      const socket = createConnection({host, port});
      function finish(value) { socket.destroy(); resolve(value); }
      socket.setTimeout(1200, () => finish(false));
      socket.once('connect', () => finish(true));
      socket.once('error', () => finish(false));
    });
    if (open) return true;
  }
  return false;
}
