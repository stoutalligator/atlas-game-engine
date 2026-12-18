import type { GameStorage } from "@stoutalligator/engine";

/** Game storage that lives only as long as the page: a guest's practice round leaves no trace. */
export function memoryGameStorage(): GameStorage {
  const data = new Map<string, unknown>();
  return {
    load: async <T>(key: string) => (data.has(key) ? (data.get(key) as T) : null),
    save: async <T>(key: string, value: T) => {
      data.set(key, value);
    },
    remove: async (key: string) => {
      data.delete(key);
    },
  };
}
