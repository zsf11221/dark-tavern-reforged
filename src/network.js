/* Transport and command contracts for a future authoritative co-op host. */
globalThis.TavernNetwork = (() => {
  class NetworkTransport extends EventTarget {
    send() { throw Error('Transport must implement send'); }
    close() {}
  }

  class DataChannelTransport extends NetworkTransport {
    constructor(channel) {
      super();
      this.channel = channel;
      channel.addEventListener('message', event => {
        if (typeof event.data !== 'string' || event.data.length > 65536) return;
        try {
          this.dispatchEvent(new CustomEvent('packet', { detail: JSON.parse(event.data) }));
        } catch {
          // Ignore malformed packets.
        }
      });
    }
    send(packet) {
      if (this.channel.readyState !== 'open') return false;
      this.channel.send(JSON.stringify(packet));
      return true;
    }
    close() { this.channel.close(); }
  }

  function random(seed) {
    let state = seed >>> 0;
    return Object.freeze({
      next() {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
      },
      snapshot: () => state
    });
  }

  const actions = new Set(['move', 'aim', 'attack', 'skill', 'roll', 'interact', 'swap']);
  function command(playerId, tick, action, x = 0, y = 0) {
    if (!playerId || !Number.isSafeInteger(tick) || tick < 0 || !actions.has(action) ||
        !Number.isFinite(x) || !Number.isFinite(y)) throw Error('Invalid input command');
    return { playerId, tick, action, x, y };
  }

  function snapshot(tick, randomState, entities) {
    return { tick, randomState, entities: entities.map(({ id, x, y, hp, kind }) => ({ id, x, y, hp, kind })) };
  }

  return Object.freeze({ NetworkTransport, DataChannelTransport, command, snapshot, random });
})();
