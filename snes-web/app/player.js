// Tourne dans l'iframe player.html : configure EmulatorJS (cœur snes9x)
// et expose window.SNESPlayer à la page principale (même origine).
(() => {
  "use strict";

  const SUPERFX_OPTION = "snes9x_overclock_superfx";
  const ASPECTS = { "4:3": 4 / 3, "8:7": 8 / 7, "16:9": 16 / 9 };
  const gameEl = document.getElementById("game");
  const host = window.parent !== window ? window.parent.SNESHost : null;

  let aspectMode = "4:3";
  let started = false;

  const ejs = () => window.EJS_emulator;
  const canvasEl = () => gameEl.querySelector("canvas.ejs_canvas");

  function emit(type, data) {
    try {
      if (host) host.onPlayerEvent(type, data, window);
    } catch (err) {
      console.error("[SNES Web]", err);
    }
  }

  // --- Format d'image -------------------------------------------------------
  // RetroArch dessine l'image au format du cœur (4:3) au centre du canvas.
  // On redimensionne le canvas en CSS pour obtenir le format demandé.

  function baseAspect() {
    try {
      const a = ejs().gameManager.getVideoDimensions("aspect");
      if (a > 0.5 && a < 4) return a;
    } catch { /* cœur pas encore prêt */ }
    return 4 / 3;
  }

  function applyAspect() {
    const canvas = canvasEl();
    if (!canvas) return;
    const target = ASPECTS[aspectMode];
    const base = baseAspect();
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!started || !target || !w || !h || Math.abs(target - base) < 0.002) {
      canvas.style.transform = "";
      gameEl.classList.remove("stretched");
      return;
    }
    const box = w / h;
    const imgW = box >= base ? h * base : w;
    const imgH = box >= base ? h : w / base;
    const outW = box >= target ? h * target : w;
    const outH = box >= target ? h : w / target;
    canvas.style.transform = `scale(${(outW / imgW).toFixed(5)}, ${(outH / imgH).toFixed(5)})`;
    gameEl.classList.add("stretched");
  }

  new ResizeObserver(applyAspect).observe(gameEl);
  setInterval(applyAspect, 1500); // le jeu peut changer de résolution en cours de partie

  // --- Démarrage ------------------------------------------------------------

  function onGameStart() {
    started = true;
    let rom = null;
    let coreOptions = "";
    try {
      const name = ejs().fileName;
      if (name) rom = ejs().gameManager.FS.readFile("/" + name);
    } catch { /* lecture facultative */ }
    try {
      coreOptions = ejs().gameManager.getCoreOptions() || "";
    } catch { /* idem */ }
    applyAspect();
    setTimeout(applyAspect, 400);
    emit("started", { rom, coreOptions });
  }

  function onKeyDown(event) {
    if (!started || event.repeat) return;
    if (event.key === "F2" || event.key === "F4") {
      event.preventDefault();
      event.stopPropagation();
      emit(event.key === "F2" ? "quick-save" : "quick-load");
    }
  }
  window.addEventListener("keydown", onKeyDown, true);

  // Miniature de l'écran pour les emplacements d'état (facultative).
  async function snapshot() {
    try {
      const photo = ejs().capture.photo;
      const shot = await ejs().takeScreenshot(photo.source, "jpeg", photo.upscale);
      if (shot.blob) return shot.blob; // EmulatorJS 4.2.x
      if (shot.screenshot) return new Blob([shot.screenshot], { type: "image/" + (shot.format || "jpeg") });
    } catch { /* pas de miniature */ }
    return null;
  }

  function flushSaves() {
    return new Promise((resolve) => {
      try {
        if (!started) return resolve();
        ejs().gameManager.saveSaveFiles();
        ejs().gameManager.FS.syncfs(false, () => resolve());
        setTimeout(resolve, 1500); // ne jamais bloquer l'éjection
      } catch {
        resolve();
      }
    });
  }

  window.addEventListener("pagehide", () => {
    try { if (started) ejs().gameManager.saveSaveFiles(); } catch { /* rien */ }
  });

  window.SNESPlayer = {
    /**
     * @param {{file: Blob, fileName: string, gameName: string, aspect: string, overclock: string}} opts
     */
    start(opts) {
      aspectMode = opts.aspect in ASPECTS ? opts.aspect : "4:3";
      // EmulatorJS teste "instanceof File" : le fichier doit appartenir à cette page.
      const file = new File([opts.file], opts.fileName, { type: "application/octet-stream" });

      Object.assign(window, {
        EJS_player: "#game",
        EJS_core: "snes",
        EJS_pathtodata: "emulatorjs/data/",
        EJS_gameUrl: file,
        EJS_gameName: opts.gameName,
        EJS_language: "fr-FR",
        EJS_startOnLoaded: true,
        EJS_color: "#7c6cf0",
        EJS_backgroundColor: "#000000",
        EJS_Buttons: { netplay: false, exitEmulation: false },
        EJS_defaultOptions: { [SUPERFX_OPTION]: opts.overclock },
        EJS_onGameStart: onGameStart,
        // Les boutons « Sauvegarder / Charger l'état » d'EmulatorJS utilisent
        // nos emplacements (gérés par la page principale).
        EJS_onSaveState: async (data) => {
          emit("save-state-button", { state: data && data.state, thumb: await snapshot() });
        },
        EJS_onLoadState: () => emit("load-state-button"),
      });

      const script = document.createElement("script");
      script.src = "emulatorjs/data/loader.js";
      script.onerror = () => emit("error", "Impossible de charger EmulatorJS (emulatorjs/data/loader.js).");
      document.body.appendChild(script);
    },

    isStarted: () => started,

    setAspect(mode) {
      aspectMode = mode in ASPECTS ? mode : "4:3";
      applyAspect();
    },

    setOverclock(value) {
      if (!started) return;
      ejs().menuOptionChanged(SUPERFX_OPTION, value);
    },

    async captureState() {
      const state = ejs().gameManager.getState();
      return { state, thumb: await snapshot() };
    },

    loadState(bytes) {
      ejs().gameManager.loadState(bytes);
    },

    exportSave() {
      const data = ejs().gameManager.getSaveFile();
      const path = ejs().gameManager.getSaveFilePath() || "sauvegarde.srm";
      return data ? { data, name: path.split("/").pop() } : null;
    },

    importSave(bytes) {
      const gm = ejs().gameManager;
      const path = gm.getSaveFilePath();
      let dir = "";
      for (const part of path.split("/").slice(0, -1)) {
        if (!part) continue;
        dir += "/" + part;
        if (!gm.FS.analyzePath(dir).exists) gm.FS.mkdir(dir);
      }
      if (gm.FS.analyzePath(path).exists) gm.FS.unlink(path);
      gm.FS.writeFile(path, bytes);
      gm.loadSaveFiles();
      gm.restart(); // le jeu relit la cartouche au redémarrage
    },

    flushSaves,

    focus() {
      const canvas = canvasEl();
      if (canvas) canvas.focus();
      window.focus();
    },
  };

  emit("ready");
})();
