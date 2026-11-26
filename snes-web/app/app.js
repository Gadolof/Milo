// Page principale de SNES Web : ludothèque, réglages, sauvegardes.
// L'émulateur lui-même tourne dans une iframe (player.html) recréée à chaque jeu.
import { parseRom, isArchive } from "./rom-info.js";
import * as store from "./store.js";

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const els = {
  status: $("#status"),
  stage: $("#stage"),
  placeholder: $("#placeholder"),
  cartridge: $("#cartridge"),
  cartTitle: $("#cart-title"),
  cartMeta: $("#cart-meta"),
  library: $("#library"),
  libraryEmpty: $("#library-empty"),
  libraryTools: $("#library-tools"),
  librarySearch: $("#library-search"),
  librarySuperfx: $("#library-superfx"),
  fileInput: $("#file-input"),
  sramInput: $("#sram-input"),
  stateInput: $("#state-input"),
  superfx: $("#superfx-speed"),
  chipState: $("#chip-state"),
  slots: $("#slots"),
};

const SLOT_COUNT = 9;
const ASPECTS = ["4:3", "8:7", "16:9"];
const SPEEDS = [...els.superfx.options].map((o) => o.value);

const app = {
  game: null, // { id, fileName, baseName, source, info }
  iframe: null,
  player: null,
  pendingStart: null,
  started: false,
  aspect: ASPECTS.includes(store.getPref("aspect")) ? store.getPref("aspect") : "4:3",
  overclock: SPEEDS.includes(store.getPref("superfx")) ? store.getPref("superfx") : "100%",
  slot: Math.min(SLOT_COUNT, Math.max(1, Number(store.getPref("slot", 1)) || 1)),
  slotRecords: new Map(),
  thumbUrls: [],
  library: [],
  launchToken: 0,
};

// --- Utilitaires -------------------------------------------------------------

function setStatus(message, kind = "") {
  els.status.textContent = message;
  els.status.className = "status" + (kind ? " is-" + kind : "");
}

function formatSize(bytes) {
  if (bytes >= 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1).replace(".", ",") + " Mo";
  return Math.round(bytes / 1024) + " Ko";
}

const dateFmt = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const dateLongFmt = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short" });

function baseNameOf(fileName) {
  return fileName.replace(/\.[^.]+$/, "");
}

async function hashBytes(bytes, fallback) {
  try {
    const digest = await crypto.subtle.digest("SHA-1", bytes);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return fallback;
  }
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function pickFile(input) {
  return new Promise((resolve) => {
    input.value = "";
    input.onchange = () => resolve(input.files[0] || null);
    input.click();
  });
}

function focusGame() {
  if (!app.iframe) return;
  app.iframe.focus();
  try { app.player && app.player.focus(); } catch { /* rien */ }
}

// --- Lancement / éjection ----------------------------------------------------

async function launch(blob, fileName, source) {
  const token = ++app.launchToken;
  setStatus(`Chargement de « ${fileName} »…`);
  let bytes;
  try {
    bytes = new Uint8Array(await blob.arrayBuffer());
  } catch {
    setStatus("Impossible de lire ce fichier.", "error");
    return;
  }
  if (bytes.length < 1024) {
    setStatus("Ce fichier est trop petit pour être une ROM Super Nintendo.", "error");
    return;
  }
  const id = await hashBytes(bytes, `${fileName}:${bytes.length}`);
  const info = isArchive(fileName, bytes) ? null : parseRom(bytes);

  await eject({ keepGame: true });
  if (token !== app.launchToken) return; // un autre jeu a été demandé entre-temps

  app.game = { id, fileName, baseName: baseNameOf(fileName), source, info };
  app.pendingStart = {
    file: blob,
    fileName,
    gameName: baseNameOf(fileName),
    aspect: app.aspect,
    overclock: app.overclock,
  };

  const iframe = document.createElement("iframe");
  iframe.src = "player.html";
  iframe.title = `Émulateur Super Nintendo — ${app.game.baseName}`;
  iframe.allow = "autoplay; fullscreen; gamepad; screen-wake-lock";
  iframe.allowFullscreen = true;
  app.iframe = iframe;
  els.placeholder.hidden = true;
  els.stage.append(iframe);

  renderCartridge();
  renderChip();
  renderLibrary();
  await refreshSlots();
  updateButtons();
}

async function eject({ keepGame = false } = {}) {
  if (app.player && app.started) {
    try { await app.player.flushSaves(); } catch { /* on éjecte quand même */ }
  }
  if (app.iframe) app.iframe.remove();
  app.iframe = null;
  app.player = null;
  app.started = false;
  if (!keepGame) {
    const name = app.game ? app.game.baseName : null;
    app.game = null;
    els.placeholder.hidden = false;
    renderCartridge();
    renderChip();
    renderLibrary();
    await refreshSlots();
    if (name) setStatus(`« ${name} » éjecté. Ses sauvegardes restent dans le navigateur.`);
  }
  updateButtons();
}

// --- Événements venant de l'iframe -------------------------------------------

const playerHandlers = {
  ready(_data, source) {
    app.player = source.SNESPlayer;
    app.player.start(app.pendingStart);
  },
  started(data) {
    app.started = true;
    if (!app.game.info && data && data.rom) {
      app.game.info = parseRom(data.rom); // archive .zip/.7z : on lit la ROM extraite
      renderCartridge();
    }
    const hasOption = !data || !data.coreOptions || data.coreOptions.includes("snes9x_overclock_superfx");
    els.superfx.disabled = !hasOption;
    renderChip(hasOption);
    updateButtons();
    setStatus(`En jeu : ${app.game.info?.title || app.game.baseName}`, "ok");
    focusGame();
  },
  "quick-save": () => saveSlot(),
  "quick-load": () => loadSlot(),
  "save-state-button": (data) => saveSlot(data && data.state ? data : null),
  "load-state-button": () => loadSlot(),
  error: (message) => setStatus(message, "error"),
};

window.SNESHost = {
  onPlayerEvent(type, data, source) {
    if (!app.iframe || source !== app.iframe.contentWindow) return; // ancienne iframe
    const handler = playerHandlers[type];
    if (handler) handler(data, source);
  },
};

// --- Cartouche ---------------------------------------------------------------

function badge(text, extraClass) {
  const span = document.createElement("span");
  span.className = "badge" + (extraClass ? " " + extraClass : "");
  span.textContent = text;
  return span;
}

function renderCartridge() {
  const game = app.game;
  els.cartridge.hidden = !game;
  if (!game) return;
  const info = game.info;
  els.cartTitle.textContent = info && info.title ? `${info.title}` : game.baseName;
  els.cartMeta.replaceChildren();
  if (!info) {
    els.cartMeta.append("Archive — analyse de la cartouche au démarrage…");
    return;
  }
  if (info.chip) els.cartMeta.append(badge(info.chip, info.superfx ? "badge-fx" : ""));
  els.cartMeta.append(badge(info.pal ? "PAL 50 Hz" : "NTSC 60 Hz"));
  const parts = [info.region, `${info.romKB >= 1024 ? (info.romKB / 1024).toFixed(1).replace(".", ",") + " Mo" : info.romKB + " Ko"}`];
  if (info.battery) parts.push("sauvegarde sur pile");
  els.cartMeta.append(" " + parts.join(" · "));
  els.cartTitle.title = game.fileName;
}

function renderChip(optionAvailable = true) {
  const info = app.game && app.game.info;
  els.chipState.classList.toggle("is-fx", Boolean(info && info.superfx));
  if (!app.game) {
    els.chipState.textContent = "Aucun jeu en cours.";
  } else if (!info) {
    els.chipState.textContent = "Analyse de la cartouche au démarrage…";
  } else if (info.superfx) {
    els.chipState.textContent = "Puce Super FX détectée sur cette cartouche : le réglage ci-dessous s'applique en direct.";
  } else if (info.chip) {
    els.chipState.textContent = `Cette cartouche utilise la puce ${info.chip}, gérée automatiquement. Le réglage Super FX n'a pas d'effet sur elle.`;
  } else {
    els.chipState.textContent = "Pas de puce Super FX sur cette cartouche : ce réglage n'a pas d'effet.";
  }
  if (!optionAvailable) {
    els.chipState.textContent += " (Réglage indisponible avec ce cœur.)";
  }
}

// --- Ludothèque --------------------------------------------------------------

async function loadLibrary() {
  try {
    const res = await fetch("api/roms", { cache: "no-store" });
    if (!res.ok) throw new Error(String(res.status));
    app.library = (await res.json()).games || [];
    els.libraryEmpty.innerHTML = "Pose tes fichiers de jeu dans le dossier <code>roms</code> du projet, puis clique sur « Actualiser ».";
  } catch {
    app.library = [];
    els.libraryEmpty.textContent = "Ludothèque indisponible : lance le projet avec « Lancer SNES Web.bat ». Tu peux quand même ouvrir une ROM.";
  }
  renderLibrary();
}

function renderLibrary() {
  const query = els.librarySearch.value.trim().toLowerCase();
  const onlyFx = els.librarySuperfx.checked;
  const games = app.library.filter((g) => {
    if (onlyFx && !(g.header && g.header.superfx)) return false;
    if (!query) return true;
    return (g.file + " " + (g.header?.title || "")).toLowerCase().includes(query);
  });

  els.libraryTools.hidden = app.library.length === 0;
  els.library.replaceChildren();
  for (const game of games) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "game-btn";
    const isCurrent = app.game && app.game.source === "dossier" && app.game.fileName === game.file;
    btn.setAttribute("aria-current", isCurrent ? "true" : "false");

    const name = document.createElement("span");
    name.className = "game-name";
    name.textContent = baseNameOf(game.file);
    const sub = document.createElement("span");
    sub.className = "game-sub";
    const details = [formatSize(game.size)];
    if (game.header?.title) details.unshift(game.header.title);
    if (!game.header) details.push("archive");
    sub.textContent = details.join(" · ");
    btn.append(name, sub);
    if (game.header?.chip) btn.append(badge(game.header.chip, game.header.superfx ? "badge-fx" : ""));

    btn.addEventListener("click", () => openFromLibrary(game));
    li.append(btn);
    els.library.append(li);
  }

  if (app.library.length > 0 && games.length === 0) {
    els.libraryEmpty.hidden = false;
    els.libraryEmpty.textContent = "Aucun jeu ne correspond.";
  } else {
    els.libraryEmpty.hidden = app.library.length > 0;
  }
}

async function openFromLibrary(game) {
  setStatus(`Chargement de « ${game.file} »…`);
  try {
    const res = await fetch("roms/" + encodeURIComponent(game.file));
    if (!res.ok) throw new Error(String(res.status));
    await launch(await res.blob(), game.file, "dossier");
  } catch {
    setStatus(`Impossible de lire « ${game.file} ». Clique sur « Actualiser ».`, "error");
  }
}

// --- États de jeu (emplacements) ---------------------------------------------

async function refreshSlots() {
  app.slotRecords.clear();
  app.thumbUrls.forEach((u) => URL.revokeObjectURL(u));
  app.thumbUrls = [];
  if (app.game) {
    try {
      for (const rec of await store.listStates(app.game.id)) app.slotRecords.set(rec.slot, rec);
    } catch (err) {
      console.error(err);
      setStatus("Stockage du navigateur indisponible : les états ne peuvent pas être gardés.", "error");
    }
  }
  renderSlots();
}

function renderSlots() {
  const hadFocus = els.slots.contains(document.activeElement);
  els.slots.replaceChildren();
  for (let n = 1; n <= SLOT_COUNT; n++) {
    const rec = app.slotRecords.get(n);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "slot";
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", String(n === app.slot));
    btn.tabIndex = n === app.slot ? 0 : -1;
    btn.dataset.slot = String(n);
    btn.setAttribute(
      "aria-label",
      rec ? `Emplacement ${n}, sauvegardé le ${dateLongFmt.format(rec.savedAt)}` : `Emplacement ${n}, vide`
    );

    const thumb = document.createElement("span");
    thumb.className = "slot-thumb";
    thumb.setAttribute("aria-hidden", "true");
    if (rec && rec.thumb) {
      const url = URL.createObjectURL(rec.thumb);
      app.thumbUrls.push(url);
      thumb.style.backgroundImage = `url("${url}")`;
    } else {
      thumb.textContent = rec ? "État" : "Vide";
    }
    const label = document.createElement("span");
    label.className = "slot-label";
    label.setAttribute("aria-hidden", "true");
    label.textContent = `Emplacement ${n}`;
    const date = document.createElement("span");
    date.className = "slot-date";
    date.setAttribute("aria-hidden", "true");
    date.textContent = rec ? dateFmt.format(rec.savedAt) : "";

    btn.append(thumb, label, date);
    els.slots.append(btn);
  }
  if (hadFocus) els.slots.querySelector('[tabindex="0"]')?.focus();
  updateButtons();
}

function selectSlot(n, focus) {
  app.slot = n;
  store.setPref("slot", n);
  for (const btn of els.slots.children) {
    const on = Number(btn.dataset.slot) === n;
    btn.setAttribute("aria-checked", String(on));
    btn.tabIndex = on ? 0 : -1;
    if (on && focus) btn.focus();
  }
  updateButtons();
}

els.slots.addEventListener("click", (e) => {
  const btn = e.target.closest(".slot");
  if (btn) selectSlot(Number(btn.dataset.slot), true);
});

els.slots.addEventListener("keydown", (e) => {
  const moves = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 };
  let next = null;
  if (e.key in moves) next = app.slot + moves[e.key];
  if (e.key === "Home") next = 1;
  if (e.key === "End") next = SLOT_COUNT;
  if (next === null) return;
  e.preventDefault();
  selectSlot(Math.min(SLOT_COUNT, Math.max(1, next)), true);
});

async function saveSlot(captured) {
  if (!app.started || !app.player) return;
  const slot = app.slot;
  try {
    const data = captured || (await app.player.captureState());
    if (!data || !data.state) throw new Error("état vide");
    const thumb = data.thumb ? new Blob([data.thumb], { type: data.thumb.type || "image/png" }) : null;
    await store.putState(app.game.id, slot, data.state, thumb);
    await refreshSlots();
    setStatus(`État sauvegardé dans l'emplacement ${slot}.`, "ok");
  } catch (err) {
    console.error(err);
    setStatus("La sauvegarde de l'état a échoué.", "error");
  }
}

async function loadSlot() {
  if (!app.started || !app.player) return;
  const slot = app.slot;
  try {
    const rec = await store.getState(app.game.id, slot);
    if (!rec) {
      setStatus(`L'emplacement ${slot} est vide.`, "error");
      return;
    }
    app.player.loadState(new Uint8Array(await rec.state.arrayBuffer()));
    setStatus(`État de l'emplacement ${slot} chargé.`, "ok");
    focusGame();
  } catch (err) {
    console.error(err);
    setStatus("Le chargement de l'état a échoué.", "error");
  }
}

async function exportSlot() {
  const rec = app.game && app.slotRecords.get(app.slot);
  if (!rec) return;
  download(rec.state, `${app.game.baseName} - emplacement ${app.slot}.state`);
}

async function importSlot() {
  if (!app.game) return;
  const file = await pickFile(els.stateInput);
  if (!file) return;
  if (app.slotRecords.has(app.slot) && !confirm(`Remplacer le contenu de l'emplacement ${app.slot} ?`)) return;
  try {
    await store.putState(app.game.id, app.slot, new Uint8Array(await file.arrayBuffer()), null);
    await refreshSlots();
    setStatus(`État importé dans l'emplacement ${app.slot}. Clique sur « Charger » pour le reprendre.`, "ok");
  } catch (err) {
    console.error(err);
    setStatus("L'import de l'état a échoué.", "error");
  }
}

async function deleteSlot() {
  if (!app.game || !app.slotRecords.has(app.slot)) return;
  if (!confirm(`Supprimer définitivement l'état de l'emplacement ${app.slot} ?`)) return;
  await store.deleteState(app.game.id, app.slot);
  await refreshSlots();
  setStatus(`Emplacement ${app.slot} vidé.`);
}

// --- Sauvegarde de cartouche (SRAM) ------------------------------------------

function exportSram() {
  if (!app.started) return;
  const save = app.player.exportSave();
  if (!save) {
    setStatus("Ce jeu n'a pas encore de sauvegarde de cartouche.", "error");
    return;
  }
  download(new Blob([save.data]), save.name);
  setStatus(`Sauvegarde exportée : ${save.name}`, "ok");
}

async function importSram() {
  if (!app.started) return;
  const file = await pickFile(els.sramInput);
  if (!file) return;
  if (!confirm("Remplacer la sauvegarde de cartouche de ce jeu ? Le jeu va redémarrer.")) return;
  try {
    app.player.importSave(new Uint8Array(await file.arrayBuffer()));
    setStatus("Sauvegarde de cartouche importée, le jeu redémarre.", "ok");
    focusGame();
  } catch (err) {
    console.error(err);
    setStatus("L'import de la sauvegarde a échoué.", "error");
  }
}

// --- Boutons -----------------------------------------------------------------

function updateButtons() {
  const hasRecord = Boolean(app.game && app.slotRecords.has(app.slot));
  for (const btn of $$("[data-needs-game]")) btn.disabled = !app.started;
  $$('[data-action="load-slot"]').forEach((b) => (b.disabled = !app.started || !hasRecord));
  $$('[data-action="export-slot"], [data-action="delete-slot"]').forEach((b) => (b.disabled = !hasRecord));
}

const actions = {
  "open-file": async () => {
    const file = await pickFile(els.fileInput);
    if (file) launch(file, file.name, "fichier");
  },
  "refresh-library": async () => {
    await loadLibrary();
    setStatus(`${app.library.length} jeu${app.library.length > 1 ? "x" : ""} dans le dossier roms.`);
  },
  fullscreen: async () => {
    try {
      await els.stage.requestFullscreen();
      focusGame();
    } catch {
      setStatus("Le plein écran a été refusé par le navigateur.", "error");
    }
  },
  eject: () => eject(),
  "save-slot": () => saveSlot(),
  "load-slot": () => loadSlot(),
  "export-slot": exportSlot,
  "import-slot": importSlot,
  "delete-slot": deleteSlot,
  "export-sram": exportSram,
  "import-sram": importSram,
};

document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-action]");
  if (btn && !btn.disabled && actions[btn.dataset.action]) actions[btn.dataset.action]();
});

document.addEventListener("keydown", (e) => {
  if (e.repeat || !app.started) return;
  if (e.key === "F2") { e.preventDefault(); saveSlot(); }
  if (e.key === "F4") { e.preventDefault(); loadSlot(); }
});

// --- Réglages ----------------------------------------------------------------

function applyAspect(mode) {
  app.aspect = mode;
  els.stage.dataset.aspect = mode;
  store.setPref("aspect", mode);
  if (app.player) app.player.setAspect(mode);
}

for (const radio of $$('input[name="aspect"]')) {
  radio.checked = radio.value === app.aspect;
  radio.addEventListener("change", () => {
    if (!radio.checked) return;
    applyAspect(radio.value);
    setStatus(`Format d'image : ${radio.value.replace(":", "/")}.`);
  });
}
els.stage.dataset.aspect = app.aspect;

els.superfx.value = app.overclock;
els.superfx.addEventListener("change", () => {
  app.overclock = els.superfx.value;
  store.setPref("superfx", app.overclock);
  if (app.started) app.player.setOverclock(app.overclock);
  setStatus(`Vitesse Super FX : ${app.overclock.replace("%", " %")}.`);
});

els.librarySearch.addEventListener("input", renderLibrary);
els.librarySuperfx.addEventListener("change", renderLibrary);

// --- Glisser-déposer ---------------------------------------------------------

let dragDepth = 0;
const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes("Files");

window.addEventListener("dragenter", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth++;
  document.body.classList.add("is-dragging");
});
window.addEventListener("dragover", (e) => {
  if (hasFiles(e)) e.preventDefault();
});
window.addEventListener("dragleave", () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) document.body.classList.remove("is-dragging");
});
window.addEventListener("drop", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  document.body.classList.remove("is-dragging");
  const file = e.dataTransfer.files[0];
  if (file) launch(file, file.name, "fichier");
});

// --- Fermeture : on écrit la sauvegarde de cartouche --------------------------

function flushNow() {
  if (app.player && app.started) app.player.flushSaves();
}
window.addEventListener("pagehide", flushNow);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") flushNow();
});

// --- Démarrage ---------------------------------------------------------------

renderSlots();
renderChip();
loadLibrary();
