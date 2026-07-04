const STORAGE_KEY = "brilliant-chess-engine:state";

function createTweaks(schema) {
  const values = Object.fromEntries(
    Object.entries(schema).map(([key, item]) => [key, item.value]),
  );
  const listeners = new Map();

  return {
    get(key) {
      return values[key];
    },
    subscribe(key, callback) {
      if (!listeners.has(key)) listeners.set(key, new Set());
      listeners.get(key).add(callback);
      return () => listeners.get(key)?.delete(callback);
    },
    set(key, value) {
      values[key] = value;
      listeners.get(key)?.forEach((cb) => cb(value));
    },
  };
}

const runtime = {
  async ready() {
    return { connected: true };
  },
  leaderboard: {
    async submit() {},
  },
  gameState: {
    async save(state) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return { ok: true };
    },
    async load() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    },
    async clear() {
      localStorage.removeItem(STORAGE_KEY);
    },
  },
  tweaks: {
    async init(schema) {
      return createTweaks(schema);
    },
  },
  assets: {
    async register(mapping) {
      return mapping;
    },
  },
  device: {
    haptics: {
      isSupported() {
        return typeof navigator !== "undefined" && "vibrate" in navigator;
      },
      async vibrate(pattern) {
        navigator.vibrate?.(pattern);
      },
      async cancel() {
        navigator.vibrate?.(0);
      },
    },
  },
};

export default runtime;
