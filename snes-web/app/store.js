// Stockage des états de jeu (emplacements 1 à 9) dans IndexedDB,
// et des préférences dans localStorage. Tout reste dans ce navigateur.

const DB_NAME = "snes-web";
const DB_VERSION = 1;
let dbPromise = null;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("states")) {
          const store = db.createObjectStore("states", { keyPath: "key" });
          store.createIndex("game", "gameId");
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function run(mode, fn) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction("states", mode);
        const result = fn(tx.objectStore("states"));
        tx.oncomplete = () => resolve(result && "result" in result ? result.result : undefined);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      })
  );
}

const keyOf = (gameId, slot) => `${gameId}#${slot}`;

/** Enregistre un état : state = octets bruts, thumb = Blob image (facultatif). */
export function putState(gameId, slot, state, thumb) {
  const record = {
    key: keyOf(gameId, slot),
    gameId,
    slot,
    savedAt: Date.now(),
    state: new Blob([state], { type: "application/octet-stream" }),
    thumb: thumb || null,
  };
  return run("readwrite", (s) => s.put(record)).then(() => record);
}

export function getState(gameId, slot) {
  return run("readonly", (s) => s.get(keyOf(gameId, slot)));
}

export function deleteState(gameId, slot) {
  return run("readwrite", (s) => s.delete(keyOf(gameId, slot)));
}

export function listStates(gameId) {
  return run("readonly", (s) => s.index("game").getAll(gameId)).then((list) => list || []);
}

// --- Préférences (localStorage peut être bloqué : on ne plante jamais) ---

const PREFIX = "snesweb.";

export function getPref(name, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + name);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function setPref(name, value) {
  try {
    localStorage.setItem(PREFIX + name, JSON.stringify(value));
  } catch {
    /* stockage indisponible : la préférence ne sera simplement pas retenue */
  }
}
