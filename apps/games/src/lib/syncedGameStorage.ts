import type { GameStorage } from "@stoutalligator/engine";

/** The server side of a synced storage: the web's game actions, or the app's /storage route. */
export interface GameSaveRemote {
  /** `undefined` when the server can't say (signed out, offline): the engine then uses this device's copy. */
  load(key: string): Promise<unknown | null | undefined>;
  save(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
}

function local(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function readLocal(key: string): unknown | null {
  try {
    const raw = local()?.getItem(key);
    return raw == null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeLocal(key: string, value: unknown) {
  try {
    local()?.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the server copy still holds it */
  }
}

const SAVE_DELAY_MS = 400;

const isHistory = (key: string) => key.endsWith(":history");
const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Game storage that follows the player across devices. Every save goes to this
 * device's localStorage (which the hub's status tags read) and to the server;
 * a load prefers the server's copy, so a puzzle finished in the app opens
 * finished on the website and vice versa. History is merged day by day.
 *
 * If the server couldn't be read for a key, saves for it stay on this device,
 * so a fresh board made while offline never overwrites a finished one.
 */
export function syncedGameStorage(remote: GameSaveRemote): GameStorage {
  const offline = new Set<string>();
  const push = (key: string, value: unknown) => remote.save(key, value).catch(() => undefined);

  // The engine saves on every move: send the latest board for a key at most every SAVE_DELAY_MS,
  // and right away when the page is hidden or closed, without making the game wait on the network.
  const pending = new Map<string, unknown>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    for (const [key, value] of pending) void push(key, value);
    pending.clear();
  };
  const queue = (key: string, value: unknown) => {
    pending.set(key, value);
    timer ??= setTimeout(flush, SAVE_DELAY_MS);
  };
  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flush();
    });
  }

  return {
    async load<T>(key: string): Promise<T | null> {
      const mine = readLocal(key);
      let theirs: unknown | null | undefined;
      try {
        theirs = await remote.load(key);
      } catch {
        theirs = undefined;
      }
      if (theirs === undefined) {
        offline.add(key);
        return mine as T | null;
      }
      offline.delete(key);

      if (isHistory(key)) {
        if (!isRecord(mine) && !isRecord(theirs)) return null;
        const merged = { ...(isRecord(theirs) ? theirs : {}), ...(isRecord(mine) ? mine : {}) };
        writeLocal(key, merged);
        if (Object.keys(merged).length !== (isRecord(theirs) ? Object.keys(theirs).length : 0))
          void push(key, merged);
        return merged as T;
      }
      if (theirs !== null) {
        writeLocal(key, theirs);
        return theirs as T;
      }
      // Played here before the server kept boards: send this device's copy up.
      if (mine !== null) void push(key, mine);
      return mine as T | null;
    },
    async save<T>(key: string, value: T): Promise<void> {
      writeLocal(key, value);
      if (!offline.has(key)) queue(key, value);
    },
    async remove(key: string): Promise<void> {
      try {
        local()?.removeItem(key);
      } catch {
        /* nothing to remove */
      }
      pending.delete(key);
      if (!offline.has(key)) await remote.remove(key).catch(() => undefined);
    },
  };
}
