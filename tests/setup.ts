import '@testing-library/jest-dom/vitest';

// Node 26 may expose an unavailable global localStorage that masks jsdom's storage.
// Install a deterministic Storage implementation on the jsdom window for tests.
const values = new Map<string, string>();
const storage: Storage = {
  get length() { return values.size; },
  clear: () => values.clear(),
  getItem: key => values.get(String(key)) ?? null,
  key: index => [...values.keys()][index] ?? null,
  removeItem: key => { values.delete(String(key)); },
  setItem: (key, value) => { values.set(String(key), String(value)); },
};
Object.defineProperty(window, 'localStorage', { configurable: true, value: storage });
