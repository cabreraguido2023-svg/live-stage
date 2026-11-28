/* Live Stage — Main Application Controller */
(() => {
  const $ = (id) => document.getElementById(id);
  const SE = window.SongbookEngine;
  const CL = window.LiveStageCloud;
  const HAS_ANDROID = typeof window.LiveStageAndroid === "object" && window.LiveStageAndroid !== null;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const S = {
    catalogSongs: [],
    personalSongs: [],
    hiddenIds: new Set(),
    mergedSongs: [],
    filter: "__ALL__",
    sort: "title",
    activeSong: null,
    transpose: 0,
    capo: 0,
    fontSize: 15,
    scrolling: false,
    scrollTimer: 0,
    metroTimer: 0,
    groups: [],
    groupInvites: [],
    activeGroupId: null,
    friends: [],
    incomingReqs: [],
    outgoingReqs: [],
    directShares: [],
    submissions: [],
    cofIdx: 0,
    cofMinor: false,
    tunerRunning: false,
    tunerStrobe: false,
    tunerCtx: null,
    tunerStream: null,
    tunerRaf: 0,
    strobePhase: 0,
    riffs: [],
    recMedia: null,
    recChunks: [],
  };

  let toastTimer = 0;
  function toast(msg, err = false) {
    const el = $("lsToast");
    el.textContent = msg;
    el.classList.toggle("err", !!err);
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 3000);
  }

  function openModal(html, onBind) {
    const box = $("lsModalBox");
    box.innerHTML = html;
    $("lsModal").classList.remove("hidden");
    if (onBind) onBind(box);
  }
  function closeModal() { $("lsModal").classList.add("hidden"); }
  $("lsModal").addEventListener("click", (e) => { if (e.target === $("lsModal")) closeModal(); });

  /* ==================== NAVIGATION ==================== */
  function switchPage(pg) {
    document.querySelectorAll(".ls-page").forEach((p) => p.classList.toggle("active", p.id === `pg-${pg}`));
    document.querySelectorAll("#lsDock button").forEach((b) => b.classList.toggle("active", b.dataset.pg === pg));
    if (pg === "groups") refreshGroups();
    if (pg === "social") refreshSocial();
    if (pg === "studio") initStudioIfNeeded();
    if (pg === "profile") renderProfile();
  }
  document.querySelectorAll("#lsDock button").forEach((b) => b.addEventListener("click", () => switchPage(b.dataset.pg)));

  $("btnToggleTheme").addEventListener("click", () => {
    const light = document.body.classList.toggle("light-theme");
    localStorage.setItem("ls_theme", light ? "light" : "dark");
  });
  if (localStorage.getItem("ls_theme") === "light") document.body.classList.add("light-theme");

  /* ==================== REPERTOIRE MERGE (PERSONAL + PROTECTED MASTER CATALOG) ==================== */
  function rebuildMergedSongs() {
    const byId = new Map();
    const hidden = S.hiddenIds || new Set();
    for (const cs of S.catalogSongs) {
      if (hidden.has(cs.id)) continue;
      byId.set(cs.id, { ...cs, source: "catalog" });
    }
    for (const ps of S.personalSongs) {
      byId.set(ps.id, { ...ps, source: "personal" });
    }
    S.mergedSongs = [...byId.values()];
    renderSongsList();
  }

  async function loadMasterCatalog(fromCloud = false) {
    let list = [];
    try {
      const repo = localStorage.getItem(CL.LS.OTA_REPO) || CL.DEFAULT_OTA_REPO;
      const url = fromCloud
        ? `https://raw.githubusercontent.com/${repo}/main/web/worship-catalog.json?t=${Date.now()}`
        : "worship-catalog.json";
      const resp = await fetch(url, { cache: "no-store" });
      if (resp.ok) {
        const pack = await resp.json();
        if (Array.isArray(pack.songs)) list = pack.songs;
        try { localStorage.setItem("ls_cached_catalog_v1", JSON.stringify(list)); } catch (_) {}
      }
    } catch (_) {}
    if (!list.length) {
      try { list = JSON.parse(localStorage.getItem("ls_cached_catalog_v1") || "[]"); } catch (_) {}
    }
    S.catalogSongs = list;
  }

  async function syncAllSongData(forceCloudCatalog = false) {
    if (!S.catalogSongs.length || forceCloudCatalog) await loadMasterCatalog(forceCloudCatalog);
    const st = await CL.fetchCloudPersonalState();
    S.personalSongs = st.personalSongs || [];
    S.hiddenIds = st.hiddenIds || new Set();
    if (st.cloudCatalogExtra?.length) {
      const byId = new Map(S.catalogSongs.map((s) => [s.id, s]));
      st.cloudCatalogExtra.forEach((s) => byId.set(s.id, s));
      S.catalogSongs = [...byId.values()];
    }
    rebuildMergedSongs();
  }

  function renderSongsList() {
    const chipsEl = $("songFilterChips");
    const listEl = $("songList");
    const cats = Array.from(new Set(S.mergedSongs.map((s) => (s.setlist || "").trim()).filter(Boolean))).sort();
    const chipDefs = [
      { id: "__ALL__", label: `Todas (${S.mergedSongs.length})` },
      { id: "__MINE__", label: `Mías (${S.personalSongs.length})` },
      { id: "__FAV__", label: `★ Favoritas` },
      ...cats.map((c) => ({ id: `cat:${c}`, label: c })),
    ];
    chipsEl.innerHTML = chipDefs.map((c) =>
      `<button class="chip ${S.filter === c.id ? "active" : ""}" data-f="${esc(c.id)}">${esc(c.label)}</button>`
    ).join("");
    chipsEl.querySelectorAll(".chip").forEach((b) => b.addEventListener("click", () => { S.filter = b.dataset.f; renderSongsList(); }));

    const q = ($("songSearch").value || "").trim().toLowerCase();
    let arr = S.mergedSongs.filter((s) => {
      if (S.filter === "__MINE__" && s.source !== "personal") return false;
      if (S.filter === "__FAV__" && !s.fav) return false;
      if (S.filter.startsWith("cat:") && (s.setlist || "").trim() !== S.filter.slice(4)) return false;
      if (!q) return true;
      return `${s.title || ""} ${s.artist || ""} ${s.key || ""} ${s.setlist || ""}`.toLowerCase().includes(q);
    });
    arr.sort((a, b) => {
      if (S.sort === "artist") return (a.artist || "").localeCompare(b.artist || "") || (a.title || "").localeCompare(b.title || "");
      if (S.sort === "key") return (a.key || "Z").localeCompare(b.key || "Z") || (a.title || "").localeCompare(b.title || "");
      return (a.title || "").localeCompare(b.title || "");
    });

    $("songCountLabel").textContent = `${arr.length} de ${S.mergedSongs.length} canciones · Repertorio sincronizado`;
    listEl.innerHTML = "";
    const show = arr.slice(0, 120);
    if (!show.length) {
      listEl.innerHTML = `<div class="card hint" style="text-align:center;padding:24px;">No hay canciones con ese filtro. Tocá <strong>＋ Nueva</strong> o <strong>🌐 Importar</strong> para sumar una.</div>`;
      return;
    }
    const frag = document.createDocumentFragment();
    show.forEach((s) => {
      const row = document.createElement("div");
      row.className = "song-row";
      const srcBadge = s.source === "personal"
        ? `<span class="ls-badge violet">Personal</span>`
        : `<span class="ls-badge ok">Catálogo</span>`;
      row.innerHTML = `
        <div style="min-width:0;">
          <div class="song-row-title">${s.fav ? "★ " : ""}${esc(s.title)}</div>
          <div class="song-row-sub">
            <span>${esc(s.artist || "Sin artista")}</span>
            <span>·</span><span>${Number(s.bpm) || 80} BPM</span>
            ${srcBadge}
          </div>
        </div>
        <span class="key-pill">${esc(s.key || "—")}</span>
      `;
      row.addEventListener("click", () => openSongViewer(s));
      frag.appendChild(row);
    });
    listEl.appendChild(frag);
    if (arr.length > 120) {
      const more = document.createElement("div");
      more.className = "hint";
      more.style.textAlign = "center";
      more.textContent = `Mostrando 120 de ${arr.length} · Usá el buscador para filtrar más rápido.`;
      listEl.appendChild(more);
    }
  }

  let searchTid = 0;
  $("songSearch").addEventListener("input", () => { clearTimeout(searchTid); searchTid = setTimeout(renderSongsList, 60); });
  $("btnSortSongs").addEventListener("click", () => {
    const order = ["title", "artist", "key"];
    const labels = { title: "↕ A–Z", artist: "↕ Artista", key: "↕ Tono" };
    S.sort = order[(order.indexOf(S.sort) + 1) % order.length];
    $("btnSortSongs").textContent = labels[S.sort];
    renderSongsList();
  });
  $("btnSyncCatalog").addEventListener("click", async () => {
    toast("Buscando novedades del catálogo principal...");
    await syncAllSongData(true);
    toast(`✓ Catálogo al día (${S.mergedSongs.length} canciones)`);
  });

  /* ==================== SONG VIEWER ==================== */
  function stopViewerTimers() {
    S.scrolling = false;
    clearInterval(S.scrollTimer);
    clearInterval(S.metroTimer);
    S.scrollTimer = 0; S.metroTimer = 0;
    $("svScrollBtn").textContent = "▶ Scroll";
    $("svMetroBtn").textContent = "⏱ BPM";
  }

  function openSongViewer(song) {
    stopViewerTimers();
    S.activeSong = { ...song };
    S.transpose = 0;
    S.capo = Number(song.capo) || 0;
    $("songViewer").classList.remove("hidden");
    renderSongViewer();
  }

  function renderSongViewer() {
    const s = S.activeSong;
    if (!s) return;
    $("svTitle").textContent = s.title || "Sin título";
    const effKey = s.key ? SE.transposeChord(s.key, S.transpose) : "—";
    $("svKeyPill").textContent = effKey;
    $("svCapoBtn").textContent = `Capo ${S.capo}`;
    $("svFavBtn").textContent = s.fav ? "★" : "☆";
    $("svMeta").textContent = `${s.artist || "—"} · ${Number(s.bpm) || 80} BPM · ${s.source === "personal" ? "Tu copia privada" : "Catálogo principal"}`;
    $("svNotesLine").textContent = s.notes || s.note || "";

    const r = SE.renderSongHtml(s.body || "", { transpose: S.transpose - S.capo, capo: 0 });
    const sheet = $("svSheet");
    sheet.style.fontSize = `${S.fontSize}px`;
    sheet.innerHTML = r.html;
    sheet.querySelectorAll(".sb-chord").forEach((el) => {
      el.addEventListener("click", () => {
        const ch = el.dataset.chord || el.textContent.trim();
        showChordQuickModal(ch);
      });
    });

    const strip = $("svChordsStrip");
    strip.innerHTML = (r.chords || []).slice(0, 14).map((ch) => {
      const vs = SE.getChordVoicings(ch);
      const svg = vs?.length ? SE.renderChordSvg(vs[0], { width: 70, height: 84 }) : "";
      return `<div class="sb-chord-mini" data-ch="${esc(ch)}"><div style="font-size:11px;font-weight:800;color:var(--accent);">${esc(ch)}</div>${svg}</div>`;
    }).join("");
    strip.querySelectorAll(".sb-chord-mini").forEach((el) => el.addEventListener("click", () => showChordQuickModal(el.dataset.ch)));
  }

  function showChordQuickModal(ch) {
    const vs = SE.getChordVoicings(ch) || [];
    if (vs.length) SE.strumChord(vs[0]);
    openModal(`
      <div class="row-between"><strong>Acorde ${esc(ch)}</strong><button class="btn btn-sm" id="mCloseCh">✕</button></div>
      <div style="display:flex;gap:10px;overflow-x:auto;padding:4px 0;">
        ${vs.slice(0, 4).map((v, i) => `<div class="card" style="align-items:center;min-width:118px;cursor:pointer;" data-vi="${i}">${SE.renderChordSvg(v, { width: 100, height: 118 })}<span class="hint">Posición ${i + 1}</span></div>`).join("") || '<div class="hint">Sin diagrama disponible</div>'}
      </div>
    `, (box) => {
      box.querySelector("#mCloseCh").addEventListener("click", closeModal);
      box.querySelectorAll("[data-vi]").forEach((el) => el.addEventListener("click", () => SE.strumChord(vs[Number(el.dataset.vi)])));
    });
  }

  $("svClose").addEventListener("click", () => { stopViewerTimers(); $("songViewer").classList.add("hidden"); });
  $("svTrDown").addEventListener("click", () => { S.transpose--; renderSongViewer(); });
  $("svTrUp").addEventListener("click", () => { S.transpose++; renderSongViewer(); });
  $("svCapoBtn").addEventListener("click", () => { S.capo = (S.capo + 1) % 8; renderSongViewer(); });
  $("svFontDown").addEventListener("click", () => { S.fontSize = Math.max(11, S.fontSize - 1); renderSongViewer(); });
  $("svFontUp").addEventListener("click", () => { S.fontSize = Math.min(24, S.fontSize + 1); renderSongViewer(); });

  $("svScrollBtn").addEventListener("click", () => {
    if (S.scrolling) {
      S.scrolling = false; clearInterval(S.scrollTimer); $("svScrollBtn").textContent = "▶ Scroll";
    } else {
      S.scrolling = true; $("svScrollBtn").textContent = "⏸ Scroll";
      S.scrollTimer = setInterval(() => { $("svScrollArea").scrollTop += 1; }, 45);
    }
  });
  $("svMetroBtn").addEventListener("click", () => {
    if (S.metroTimer) { clearInterval(S.metroTimer); S.metroTimer = 0; $("svMetroBtn").textContent = "⏱ BPM"; return; }
    const bpm = Math.max(40, Math.min(220, Number(S.activeSong?.bpm) || 80));
    let beat = 0;
    $("svMetroBtn").textContent = `⏹ ${bpm}`;
    SE.playMetronomeClick(true);
    S.metroTimer = setInterval(() => { beat = (beat + 1) % 4; SE.playMetronomeClick(beat === 0); }, Math.round(60000 / bpm));
  });

  $("svFavBtn").addEventListener("click", async () => {
    if (!S.activeSong) return;
    S.activeSong.fav = !S.activeSong.fav;
    await CL.savePersonalSong(S.activeSong);
    await syncAllSongData();
    renderSongViewer();
  });

  $("svEditBtn").addEventListener("click", () => openSongEditorModal(S.activeSong));

  $("svDeleteBtn").addEventListener("click", async () => {
    const s = S.activeSong;
    if (!s) return;
    const isCat = S.catalogSongs.some((c) => c.id === s.id);
    const msg = isCat
      ? `¿Ocultar "${s.title}" solo de TU cuenta? (El catálogo principal de la comunidad no se modifica)`
      : `¿Eliminar "${s.title}" de tu repertorio personal?`;
    if (!confirm(msg)) return;
    await CL.deleteSongForMe(s.id, isCat);
    stopViewerTimers();
    $("songViewer").classList.add("hidden");
    await syncAllSongData();
    toast(isCat ? "Ocultada solo de tu cuenta (catálogo intacto)" : "Canción eliminada de tu repertorio");
  });

  /* ==================== SHARE WITH FRIEND / GROUP / MASTER CATALOG ==================== */
  $("svShareFriendBtn").addEventListener("click", async () => {
    await refreshSocial();
    if (!S.friends.length) {
      toast("Primero agregá un amigo en la pestaña Social → Buscar usuarios", true);
      return;
    }
    openModal(`
      <div class="row-between"><strong>Compartir "${esc(S.activeSong.title)}" con un amigo</strong><button class="btn btn-sm" id="mCl">✕</button></div>
      <div class="hint">Esta canción le llega directo a su bandeja sin tocar el catálogo principal.</div>
      <select id="shFriendSel">${S.friends.map((f) => `<option value="${esc(f.uid)}">${esc(f.displayName)} (@${esc(f.username)})</option>`).join("")}</select>
      <input type="text" id="shNote" placeholder="Nota opcional (ej: la hacemos en Sol el domingo)">
      <button class="btn btn-primary" id="shSendBtn">Enviar a mi amigo</button>
    `, (box) => {
      box.querySelector("#mCl").addEventListener("click", closeModal);
      box.querySelector("#shSendBtn").addEventListener("click", async () => {
        const uid = box.querySelector("#shFriendSel").value;
        const fr = S.friends.find((x) => x.uid === uid);
        if (!fr) return;
        await CL.shareSongWithFriend(fr, S.activeSong, box.querySelector("#shNote").value);
        closeModal();
        toast(`✓ Enviada a @${fr.username}`);
      });
    });
  });

  $("svSendGroupBtn").addEventListener("click", async () => {
    await refreshGroups();
    if (!S.groups.length) {
      toast("Primero creá o unite a un grupo en la pestaña Grupos", true);
      return;
    }
    openModal(`
      <div class="row-between"><strong>Enviar "${esc(S.activeSong.title)}" a un grupo</strong><button class="btn btn-sm" id="mCl">✕</button></div>
      <select id="sgGroupSel">${S.groups.map((g) => `<option value="${esc(g.id)}">${esc(g.name)} (${g.inviteCode})</option>`).join("")}</select>
      <input type="text" id="sgNote" placeholder="Nota para la banda (ej: intro piano solo, puente x2)">
      <button class="btn btn-primary" id="sgSendBtn">Publicar en el grupo</button>
    `, (box) => {
      box.querySelector("#mCl").addEventListener("click", closeModal);
      box.querySelector("#sgSendBtn").addEventListener("click", async () => {
        const gid = box.querySelector("#sgGroupSel").value;
        await CL.addSongToGroup(gid, S.activeSong, box.querySelector("#sgNote").value);
        closeModal();
        toast("✓ Canción agregada al repertorio del grupo");
      });
    });
  });

  $("svProposeCatBtn").addEventListener("click", () => {
    const q = SE.analyzeSongQuality(S.activeSong.body || "");
    openModal(`
      <div class="row-between"><strong>Proponer al Catálogo Principal</strong><button class="btn btn-sm" id="mCl">✕</button></div>
      <div class="hint">Tu versión de <strong>${esc(S.activeSong.title)}</strong> se envía a revisión para que todos los usuarios de Live Stage la reciban en la próxima sincronización.</div>
      <div class="row"><span class="ls-badge ${q.score >= 80 ? "ok" : ""}">Calidad cifrado: ${q.score}/100 · ${q.badge}</span><span class="hint">${q.chordCount} acordes detectados</span></div>
      <input type="text" id="pcNote" placeholder="Comentario para el administrador (ej: versión original en vivo)">
      <button class="btn btn-primary" id="pcSendBtn">★ Enviar propuesta al catálogo</button>
    `, (box) => {
      box.querySelector("#mCl").addEventListener("click", closeModal);
      box.querySelector("#pcSendBtn").addEventListener("click", async () => {
        await CL.proposeSongToMasterCatalog(S.activeSong, box.querySelector("#pcNote").value);
        closeModal();
        toast("✓ Propuesta enviada al Catálogo Principal");
      });
    });
  });

  /* ==================== NEW / EDIT SONG + CERTIFIED URL IMPORTER ==================== */
  function openSongEditorModal(existing = null) {
    const isNew = !existing;
    const s = existing || { id: "my_" + Date.now(), title: "", artist: "", key: "G", bpm: 76, setlist: "Alabanza & Adoración", notes: "", body: "[Intro]\n|G       |D/F#    |Em7     |C2      |\n\n[Verso 1]\nG          D/F#\nLetra aquí...\n" };
    openModal(`
      <div class="row-between"><strong>${isNew ? "Nueva canción (tu repertorio)" : "Editar canción (tu copia privada)"}</strong><button class="btn btn-sm" id="mCl">✕</button></div>
      <div class="hint">Los cambios se guardan solo en tu cuenta sin modificar el catálogo principal.</div>
      <div class="grid-2">
        <input type="text" id="edTitle" placeholder="Título" value="${esc(s.title)}">
        <input type="text" id="edArtist" placeholder="Artista / Ministerio" value="${esc(s.artist)}">
      </div>
      <div class="grid-2">
        <input type="text" id="edKey" placeholder="Tonalidad (ej: G, D, Em)" value="${esc(s.key)}">
        <input type="number" id="edBpm" placeholder="BPM" value="${Number(s.bpm) || 80}">
      </div>
      <input type="text" id="edSetlist" placeholder="Categoría (ej: Worship Moderno)" value="${esc(s.setlist || "")}">
      <input type="text" id="edNotes" placeholder="Notas (ej: Capo 2, intro piano)" value="${esc(s.notes || "")}">
      <div class="row-between">
        <span class="eyebrow">ACORDES Y LETRA</span>
        <button class="btn btn-sm" id="edAlignBtn">✨ Limpiar y alinear</button>
      </div>
      <textarea id="edBody" rows="10">${esc(s.body || "")}</textarea>
      <div class="hint" id="edQualLine"></div>
      <button class="btn btn-primary" id="edSaveBtn">Guardar en mi repertorio</button>
    `, (box) => {
      const updateQual = () => {
        const q = SE.analyzeSongQuality(box.querySelector("#edBody").value);
        box.querySelector("#edQualLine").textContent = `Calidad de cifrado: ${q.score}/100 (${q.badge}) · ${q.chordCount} acordes`;
      };
      updateQual();
      box.querySelector("#edBody").addEventListener("input", updateQual);
      box.querySelector("#edAlignBtn").addEventListener("click", () => {
        box.querySelector("#edBody").value = SE.cleanAndAlignChords(box.querySelector("#edBody").value);
        updateQual();
        toast("Alineación y tabulaciones limpiadas");
      });
      box.querySelector("#mCl").addEventListener("click", closeModal);
      box.querySelector("#edSaveBtn").addEventListener("click", async () => {
        const title = box.querySelector("#edTitle").value.trim();
        if (!title) return toast("Poné el título de la canción", true);
        const bodyTxt = SE.cleanAndAlignChords(box.querySelector("#edBody").value);
        const detKey = box.querySelector("#edKey").value.trim() || SE.detectKeyFromText(bodyTxt) || "G";
        const saved = await CL.savePersonalSong({
          ...s, title,
          artist: box.querySelector("#edArtist").value.trim(),
          key: detKey,
          bpm: Number(box.querySelector("#edBpm").value) || 80,
          setlist: box.querySelector("#edSetlist").value.trim() || "Alabanza & Adoración",
          notes: box.querySelector("#edNotes").value.trim(),
          body: bodyTxt,
        });
        closeModal();
        await syncAllSongData();
        if (!$("songViewer").classList.contains("hidden")) openSongViewer(saved);
        toast("✓ Guardada en tu cuenta");
      });
    });
  }

  $("btnNewSong").addEventListener("click", () => openSongEditorModal(null));

  $("btnImportSong").addEventListener("click", () => {
    openModal(`
      <div class="row-between"><strong>Buscar e Importar (Fuentes Certificadas)</strong><button class="btn btn-sm" id="mCl">✕</button></div>
      <div class="hint">Solo fuentes confiables y bien puntuadas: <strong>CifraClub, LaCuerda, Ultimate Guitar y WorshipTogether</strong>.</div>
      <div class="row">
        <input type="text" id="impQuery" placeholder="Nombre de la canción para buscar en sitios certificados...">
        <button class="btn btn-sm" id="impWebBtn">Buscar</button>
      </div>
      <div class="eyebrow" style="margin-top:4px;">O PEGÁ LA URL CERTIFICADA DIRECTA</div>
      <div class="row">
        <input type="url" id="impUrl" placeholder="https://www.cifraclub.com/... o acordes.lacuerda.net/...">
        <button class="btn btn-primary btn-sm" id="impFetchBtn">Importar</button>
      </div>
      <div class="hint" id="impStatus"></div>
    `, (box) => {
      box.querySelector("#mCl").addEventListener("click", closeModal);
      box.querySelector("#impWebBtn").addEventListener("click", () => {
        const q = box.querySelector("#impQuery").value.trim();
        if (!q) return toast("Escribí el nombre de la canción", true);
        const url = `https://www.google.com/search?q=${encodeURIComponent(q + " acordes site:cifraclub.com OR site:lacuerda.net OR site:worshiptogether.com")}`;
        window.open(url, "_blank");
      });
      box.querySelector("#impFetchBtn").addEventListener("click", async () => {
        const u = box.querySelector("#impUrl").value.trim();
        const stEl = box.querySelector("#impStatus");
        if (!u) return toast("Pegá una URL primero", true);
        stEl.textContent = "Verificando dominio certificado y analizando alineación...";
        try {
          const resp = await fetch("/api/import-url", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url: u, onlyCertified: true }),
          });
          const d = await resp.json();
          if (!resp.ok || d.error) throw new Error(d.error || `HTTP ${resp.status}`);
          closeModal();
          openSongEditorModal({
            id: "my_" + Date.now(),
            title: d.title || "Canción importada",
            artist: d.artist || "",
            key: d.key || SE.detectKeyFromText(d.body) || "G",
            bpm: 80, setlist: "Importadas",
            notes: `Fuente certificada: ${d.domain} · Calidad ${d.qualityScore}/100${d.rating ? ` · ★ ${d.rating}` : ""}`,
            body: d.body,
          });
        } catch (e) {
          stEl.textContent = e.message;
        }
      });
    });
  });

  /* ==================== GROUPS (WORSHIP BANDS + INVITES + LIVE NOTES) ==================== */
  async function refreshGroups() {
    const { groups, invites } = await CL.listMyGroupsAndInvites();
    S.groups = groups;
    S.groupInvites = invites;

    const badge = $("dockGroupsBadge");
    badge.textContent = String(invites.length);
    badge.classList.toggle("hidden", !invites.length);

    const invCard = $("groupInvitesCard");
    invCard.classList.toggle("hidden", !invites.length);
    $("groupInvitesList").innerHTML = invites.map((inv) => `
      <div class="user-row">
        <div>
          <strong>${esc(inv.groupName)}</strong>
          <div class="hint">Te invitó @${esc(inv.fromUsername)} · Código ${esc(inv.inviteCode)}</div>
        </div>
        <div class="row">
          <button class="btn btn-ok btn-sm" data-giacc="${esc(inv.id)}">Aceptar</button>
          <button class="btn btn-sm" data-girej="${esc(inv.id)}">✕</button>
        </div>
      </div>
    `).join("");
    $("groupInvitesList").querySelectorAll("[data-giacc]").forEach((b) => b.addEventListener("click", async () => {
      await CL.respondGroupInvite(b.dataset.giacc, true);
      await refreshGroups();
      toast("✓ Te uniste al grupo");
    }));
    $("groupInvitesList").querySelectorAll("[data-girej]").forEach((b) => b.addEventListener("click", async () => {
      await CL.respondGroupInvite(b.dataset.girej, false);
      await refreshGroups();
    }));

    const listEl = $("groupsList");
    listEl.classList.toggle("hidden", !!S.activeGroupId);
    $("groupDetailCard").classList.toggle("hidden", !S.activeGroupId);

    if (!groups.length) {
      listEl.innerHTML = `<div class="card hint" style="text-align:center;padding:24px;">Todavía no estás en ningún grupo de alabanza. Creá uno o unite con el código de tu banda.</div>`;
    } else {
      listEl.innerHTML = groups.map((g) => `
        <div class="card" style="cursor:pointer;" data-open-grp="${esc(g.id)}">
          <div class="row-between">
            <div>
              <div style="font-size:15px;font-weight:900;">${esc(g.name)}</div>
              <div class="hint">${esc(g.description || "Grupo de alabanza")}</div>
            </div>
            <span class="ls-badge cyan">${esc(g.inviteCode)}</span>
          </div>
          <div class="hint">${(g.members || []).length} integrantes · ${(g.songs || []).length} canciones · ${(g.notes || []).length} notas</div>
        </div>
      `).join("");
      listEl.querySelectorAll("[data-open-grp]").forEach((el) => el.addEventListener("click", () => {
        S.activeGroupId = el.dataset.openGrp;
        renderGroupDetail();
      }));
    }
    if (S.activeGroupId) renderGroupDetail();
  }

  function renderGroupDetail() {
    const g = S.groups.find((x) => x.id === S.activeGroupId);
    if (!g) { S.activeGroupId = null; refreshGroups(); return; }
    $("groupsList").classList.add("hidden");
    $("groupDetailCard").classList.remove("hidden");
    $("gdName").textContent = g.name;
    $("gdMeta").textContent = `Código de invitación: ${g.inviteCode} · ${(g.members || []).length} músicos`;

    $("gdSongsList").innerHTML = (g.songs || []).length ? g.songs.map((gs) => `
      <div class="song-row" data-gsid="${esc(gs.id)}">
        <div>
          <div class="song-row-title">${esc(gs.title)}</div>
          <div class="song-row-sub"><span>${esc(gs.artist || "")}</span> · <span>Por @${esc(gs.addedBy || "")}</span>${gs.note ? ` · <span style="color:var(--accent);">${esc(gs.note)}</span>` : ""}</div>
        </div>
        <span class="key-pill">${esc(gs.key || "G")}</span>
      </div>
    `).join("") : `<div class="hint">Todavía no hay canciones en este grupo. Tocá <strong>＋ Sumar canción</strong>.</div>`;
    $("gdSongsList").querySelectorAll("[data-gsid]").forEach((el) => el.addEventListener("click", () => {
      const gs = g.songs.find((x) => x.id === el.dataset.gsid);
      if (gs) openSongViewer({ ...gs, notes: gs.note || "", source: "group" });
    }));

    $("gdNotesList").innerHTML = (g.notes || []).length ? g.notes.map((n) => `
      <div class="note-card">
        <div class="row-between">
          <strong style="font-size:12.5px;">${esc(n.authorName || n.author)} <span class="hint">@${esc(n.author)}</span></strong>
          <span class="hint" style="font-size:10.5px;">${new Date(n.createdAt || Date.now()).toLocaleDateString("es-AR")}</span>
        </div>
        <div>${esc(n.text)}</div>
      </div>
    `).join("") : `<div class="hint">Todavía no hay notas en este grupo.</div>`;

    const mems = Object.entries(g.memberInfo || {});
    $("gdMembersList").innerHTML = mems.map(([, m]) => `
      <div class="user-row">
        <div class="row">
          <div class="avatar">${esc((m.displayName || "M")[0].toUpperCase())}</div>
          <div>
            <strong>${esc(m.displayName || m.username)}</strong>
            <div class="hint">@${esc(m.username)} · ${esc(m.instrument || "Músico")}</div>
          </div>
        </div>
      </div>
    `).join("");
  }

  $("gdBtnClose").addEventListener("click", () => { S.activeGroupId = null; refreshGroups(); });
  document.querySelectorAll("#gdSubTabs .subtab").forEach((b) => b.addEventListener("click", () => {
    const sub = b.dataset.gdsub;
    document.querySelectorAll("#gdSubTabs .subtab").forEach((x) => x.classList.toggle("active", x === b));
    ["songs", "notes", "members"].forEach((k) => $(`gdPane-${k}`).classList.toggle("hidden", k !== sub));
  }));

  $("gdBtnSendNote").addEventListener("click", async () => {
    const txt = $("gdNoteInput").value.trim();
    if (!txt || !S.activeGroupId) return;
    await CL.postGroupNote(S.activeGroupId, txt);
    $("gdNoteInput").value = "";
    await refreshGroups();
    toast("Nota enviada al grupo");
  });

  $("gdBtnAddSong").addEventListener("click", () => {
    if (!S.activeGroupId) return;
    openModal(`
      <div class="row-between"><strong>Sumar canción al grupo</strong><button class="btn btn-sm" id="mCl">✕</button></div>
      <input type="search" id="gPickQ" placeholder="Buscar en tu repertorio...">
      <div id="gPickList" style="max-height:46vh;overflow-y:auto;display:flex;flex-direction:column;gap:6px;"></div>
    `, (box) => {
      box.querySelector("#mCl").addEventListener("click", closeModal);
      const renderPick = () => {
        const q = (box.querySelector("#gPickQ").value || "").trim().toLowerCase();
        const items = S.mergedSongs.filter((s) => !q || `${s.title} ${s.artist}`.toLowerCase().includes(q)).slice(0, 40);
        const list = box.querySelector("#gPickList");
        list.innerHTML = items.map((s) => `<div class="user-row" style="cursor:pointer;" data-sid="${esc(s.id)}"><div><strong>${esc(s.title)}</strong><div class="hint">${esc(s.artist)}</div></div><span class="key-pill">${esc(s.key || "G")}</span></div>`).join("");
        list.querySelectorAll("[data-sid]").forEach((el) => el.addEventListener("click", async () => {
          const song = S.mergedSongs.find((x) => x.id === el.dataset.sid);
          if (!song) return;
          const note = prompt("Nota opcional para la banda (ej: entramos en Sol, puente x2):", "") || "";
          await CL.addSongToGroup(S.activeGroupId, song, note);
          closeModal();
          await refreshGroups();
          toast("✓ Sumada al grupo");
        }));
      };
      box.querySelector("#gPickQ").addEventListener("input", renderPick);
      renderPick();
    });
  });

  $("gdBtnInvite").addEventListener("click", async () => {
    const g = S.groups.find((x) => x.id === S.activeGroupId);
    if (!g) return;
    const users = await CL.searchUsers("");
    openModal(`
      <div class="row-between"><strong>Invitar músico a "${esc(g.name)}"</strong><button class="btn btn-sm" id="mCl">✕</button></div>
      <div class="hint">También pueden entrar con el código <strong>${esc(g.inviteCode)}</strong>.</div>
      <div style="display:flex;flex-direction:column;gap:7px;">
        ${users.map((u) => `
          <div class="user-row">
            <div><strong>${esc(u.displayName)}</strong><div class="hint">@${esc(u.username)} · ${esc(u.instrument || "")}</div></div>
            <button class="btn btn-primary btn-sm" data-invu="${esc(u.uid)}">Invitar</button>
          </div>
        `).join("") || '<div class="hint">No hay usuarios para invitar todavía.</div>'}
      </div>
    `, (box) => {
      box.querySelector("#mCl").addEventListener("click", closeModal);
      box.querySelectorAll("[data-invu]").forEach((b) => b.addEventListener("click", async () => {
        const u = users.find((x) => x.uid === b.dataset.invu);
        if (!u) return;
        await CL.inviteUserToGroup(g, u);
        closeModal();
        await refreshGroups();
        toast(`✓ Invitación enviada a @${u.username}`);
      }));
    });
  });

  $("btnCreateGroup").addEventListener("click", () => {
    openModal(`
      <div class="row-between"><strong>Crear Grupo de Alabanza</strong><button class="btn btn-sm" id="mCl">✕</button></div>
      <input type="text" id="cgName" placeholder="Nombre (ej: Alabanza Domingo, Jóvenes)">
      <input type="text" id="cgDesc" placeholder="Descripción breve (opcional)">
      <button class="btn btn-primary" id="cgGo">Crear grupo</button>
    `, (box) => {
      box.querySelector("#mCl").addEventListener("click", closeModal);
      box.querySelector("#cgGo").addEventListener("click", async () => {
        try {
          const g = await CL.createGroup(box.querySelector("#cgName").value, box.querySelector("#cgDesc").value);
          closeModal();
          S.activeGroupId = g.id;
          await refreshGroups();
          toast(`✓ Grupo creado · Código ${g.inviteCode}`);
        } catch (e) { toast(e.message, true); }
      });
    });
  });

  $("btnJoinGroupCode").addEventListener("click", () => {
    openModal(`
      <div class="row-between"><strong>Unirme a un Grupo por Código</strong><button class="btn btn-sm" id="mCl">✕</button></div>
      <input type="text" id="jgCode" placeholder="Pegá el código (ej: STAGE-2026)">
      <button class="btn btn-primary" id="jgGo">Unirme ahora</button>
    `, (box) => {
      box.querySelector("#mCl").addEventListener("click", closeModal);
      box.querySelector("#jgGo").addEventListener("click", async () => {
        try {
          const g = await CL.joinGroupByCode(box.querySelector("#jgCode").value);
          closeModal();
          S.activeGroupId = g.id;
          await refreshGroups();
          toast(`✓ Te uniste a ${g.name}`);
        } catch (e) { toast(e.message, true); }
      });
    });
  });

  /* ==================== SOCIAL: USER DIRECTORY, FRIENDS, INBOX, MASTER CATALOG MOD ==================== */
  document.querySelectorAll("#socialSubTabs .subtab").forEach((b) => b.addEventListener("click", () => {
    const sub = b.dataset.ssub;
    document.querySelectorAll("#socialSubTabs .subtab").forEach((x) => x.classList.toggle("active", x === b));
    ["directory", "friends", "inbox", "mod"].forEach((k) => $(`soc-${k}`).classList.toggle("hidden", k !== sub));
  }));

  async function runUserSearch() {
    const q = $("userSearchInput").value;
    const users = await CL.searchUsers(q);
    const friendUids = new Set(S.friends.map((f) => f.uid));
    const outUids = new Set(S.outgoingReqs.map((r) => r.toUid));
    $("userSearchResults").innerHTML = users.length ? users.map((u) => {
      const isFr = friendUids.has(u.uid);
      const isSent = outUids.has(u.uid);
      return `
        <div class="user-row">
          <div class="row">
            <div class="avatar">${esc((u.displayName || "M")[0].toUpperCase())}</div>
            <div>
              <strong>${esc(u.displayName)}</strong>
              <div class="hint">@${esc(u.username)} · ${esc(u.instrument || "Músico")}</div>
            </div>
          </div>
          ${isFr
            ? `<span class="ls-badge ok">✓ Amigo</span>`
            : (isSent
                ? `<span class="ls-badge">Enviada</span>`
                : `<button class="btn btn-primary btn-sm" data-addfr="${esc(u.uid)}">＋ Solicitud</button>`)}
        </div>
      `;
    }).join("") : `<div class="hint">No se encontraron músicos con "${esc(q)}".</div>`;
    $("userSearchResults").querySelectorAll("[data-addfr]").forEach((b) => b.addEventListener("click", async () => {
      const u = users.find((x) => x.uid === b.dataset.addfr);
      if (!u) return;
      await CL.sendFriendRequest(u);
      await refreshSocial();
      toast(`✓ Solicitud enviada a @${u.username}`);
    }));
  }

  $("btnSearchUsers").addEventListener("click", runUserSearch);
  $("userSearchInput").addEventListener("keydown", (e) => { if (e.key === "Enter") runUserSearch(); });

  async function refreshSocial() {
    const [{ incoming, outgoing, friends }, shares, subs] = await Promise.all([
      CL.listFriendRequestsAndFriends(),
      CL.listDirectShares(),
      CL.listCatalogSubmissions(),
    ]);
    S.incomingReqs = incoming; S.outgoingReqs = outgoing; S.friends = friends;
    S.directShares = shares; S.submissions = subs;

    const totalNotif = incoming.length + shares.length;
    const dBadge = $("dockSocialBadge");
    dBadge.textContent = String(totalNotif);
    dBadge.classList.toggle("hidden", !totalNotif);
    $("socReqCount").textContent = incoming.length ? `(${incoming.length})` : "";
    $("socInboxCount").textContent = shares.length ? `(${shares.length})` : "";
    $("socModCount").textContent = subs.length ? `(${subs.length})` : "";

    await runUserSearch();

    $("incomingFriendReqs").innerHTML = incoming.length ? incoming.map((r) => `
      <div class="user-row">
        <div><strong>${esc(r.fromName)}</strong><div class="hint">@${esc(r.fromUsername)} quiere agregarte</div></div>
        <div class="row">
          <button class="btn btn-ok btn-sm" data-fracc="${esc(r.id)}">Aceptar</button>
          <button class="btn btn-sm" data-frrej="${esc(r.id)}">✕</button>
        </div>
      </div>
    `).join("") : `<div class="hint">No tenés solicitudes pendientes.</div>`;
    $("incomingFriendReqs").querySelectorAll("[data-fracc]").forEach((b) => b.addEventListener("click", async () => {
      await CL.respondFriendRequest(b.dataset.fracc, true);
      await refreshSocial();
      toast("✓ Amigo agregado");
    }));
    $("incomingFriendReqs").querySelectorAll("[data-frrej]").forEach((b) => b.addEventListener("click", async () => {
      await CL.respondFriendRequest(b.dataset.frrej, false);
      await refreshSocial();
    }));

    $("myFriendsList").innerHTML = friends.length ? friends.map((f) => `
      <div class="user-row">
        <div class="row">
          <div class="avatar">${esc((f.displayName || "A")[0].toUpperCase())}</div>
          <div><strong>${esc(f.displayName)}</strong><div class="hint">@${esc(f.username)}</div></div>
        </div>
        <span class="ls-badge ok">Amigo</span>
      </div>
    `).join("") : `<div class="hint">Buscá compañeros arriba para agendarlos como amigos.</div>`;

    $("directSharesList").innerHTML = shares.length ? shares.map((sh) => `
      <div class="card" style="background:var(--s2);">
        <div class="row-between">
          <div>
            <strong>${esc(sh.song?.title || "Canción")}</strong>
            <div class="hint">De @${esc(sh.fromUsername)} · Key ${esc(sh.song?.key || "G")}</div>
          </div>
          <div class="row">
            <button class="btn btn-primary btn-sm" data-dsave="${esc(sh.id)}">Guardar</button>
            <button class="btn btn-sm" data-dview="${esc(sh.id)}">Ver</button>
            <button class="btn btn-sm" data-ddel="${esc(sh.id)}">✕</button>
          </div>
        </div>
        ${sh.note ? `<div class="hint" style="color:var(--accent);">"${esc(sh.note)}"</div>` : ""}
      </div>
    `).join("") : `<div class="hint">Todavía no recibiste canciones de amigos.</div>`;
    $("directSharesList").querySelectorAll("[data-dview]").forEach((b) => b.addEventListener("click", () => {
      const sh = shares.find((x) => x.id === b.dataset.dview);
      if (sh?.song) openSongViewer({ ...sh.song, notes: sh.note || "", source: "personal" });
    }));
    $("directSharesList").querySelectorAll("[data-dsave]").forEach((b) => b.addEventListener("click", async () => {
      const sh = shares.find((x) => x.id === b.dataset.dsave);
      if (!sh?.song) return;
      await CL.savePersonalSong({ ...sh.song, id: "my_" + Date.now(), notes: sh.note || sh.song.notes || "" });
      await CL.dismissDirectShare(sh.id);
      await syncAllSongData();
      await refreshSocial();
      toast("✓ Guardada en tu repertorio personal");
    }));
    $("directSharesList").querySelectorAll("[data-ddel]").forEach((b) => b.addEventListener("click", async () => {
      await CL.dismissDirectShare(b.dataset.ddel);
      await refreshSocial();
    }));

    const isAdmin = CL.getUser()?.role === "admin";
    $("catalogSubsList").innerHTML = subs.length ? subs.map((sb) => `
      <div class="card" style="background:var(--s2);">
        <div class="row-between">
          <div>
            <strong>${esc(sb.song?.title)}</strong>
            <div class="hint">Propuesta por @${esc(sb.fromUsername)} · ${esc(sb.song?.artist || "")} · Key ${esc(sb.song?.key || "G")}</div>
          </div>
          <div class="row">
            <button class="btn btn-sm" data-subview="${esc(sb.id)}">Ver</button>
            ${isAdmin ? `<button class="btn btn-ok btn-sm" data-subok="${esc(sb.id)}">Aprobar</button><button class="btn btn-danger btn-sm" data-subno="${esc(sb.id)}">✕</button>` : `<span class="ls-badge">En revisión</span>`}
          </div>
        </div>
        ${sb.note ? `<div class="hint">"${esc(sb.note)}"</div>` : ""}
      </div>
    `).join("") : `<div class="hint">No hay propuestas pendientes para el catálogo principal.</div>`;
    $("catalogSubsList").querySelectorAll("[data-subview]").forEach((b) => b.addEventListener("click", () => {
      const sb = subs.find((x) => x.id === b.dataset.subview);
      if (sb?.song) openSongViewer(sb.song);
    }));
    $("catalogSubsList").querySelectorAll("[data-subok]").forEach((b) => b.addEventListener("click", async () => {
      await CL.reviewCatalogSubmission(b.dataset.subok, true);
      await syncAllSongData();
      await refreshSocial();
      toast("✓ Canción aprobada y publicada al catálogo principal");
    }));
    $("catalogSubsList").querySelectorAll("[data-subno]").forEach((b) => b.addEventListener("click", async () => {
      await CL.reviewCatalogSubmission(b.dataset.subno, false);
      await refreshSocial();
      toast("Propuesta descartada");
    }));
  }

  /* ==================== STUDIO: CHORDS, SCALES, CIRCLE OF FIFTHS, RIFFS ==================== */
  let studioInit = false;
  function initStudioIfNeeded() {
    if (studioInit) return;
    studioInit = true;

    document.querySelectorAll("#studioSubTabs .subtab").forEach((b) => b.addEventListener("click", () => {
      const sub = b.dataset.tsub;
      document.querySelectorAll("#studioSubTabs .subtab").forEach((x) => x.classList.toggle("active", x === b));
      ["chords", "scales", "cof", "riffs"].forEach((k) => $(`st-${k}`).classList.toggle("hidden", k !== sub));
    }));

    // Chords Dictionary
    const rSel = $("dictRootSel"), qSel = $("dictQualSel");
    rSel.innerHTML = SE.DICT_ROOTS.map((r) => `<option value="${r}">${r}</option>`).join("");
    qSel.innerHTML = SE.DICT_QUALITIES.map((q) => `<option value="${q.id}">${q.label}</option>`).join("");
    const renderDict = () => {
      const name = rSel.value + qSel.value;
      const vs = SE.getChordVoicings(name) || [];
      $("dictVoicingsWrap").innerHTML = vs.slice(0, 6).map((v, i) => `
        <div class="card" style="align-items:center;cursor:pointer;" data-dv="${i}">
          <strong>${esc(name)}</strong>
          ${SE.renderChordSvg(v, { width: 108, height: 126 })}
          <span class="hint">Tocar sonido</span>
        </div>
      `).join("") || `<div class="hint">Sin diagramas para ${esc(name)}</div>`;
      $("dictVoicingsWrap").querySelectorAll("[data-dv]").forEach((el) => el.addEventListener("click", () => SE.strumChord(vs[Number(el.dataset.dv)])));
    };
    rSel.addEventListener("change", renderDict);
    qSel.addEventListener("change", renderDict);
    renderDict();

    // Scales
    const srSel = $("scaleRootSel"), stSel = $("scaleTypeSel");
    srSel.innerHTML = SE.SHARPS.map((r) => `<option value="${r}">${r}</option>`).join("");
    stSel.innerHTML = SE.SCALE_DEFS.map((sc) => `<option value="${sc.id}">${esc(sc.name)}</option>`).join("");
    const renderScale = () => {
      const def = SE.getScaleDef(stSel.value);
      $("scaleFretWrap").innerHTML = SE.renderScaleFretboardSvg(srSel.value, def.id, { frets: 12 });
    };
    srSel.addEventListener("change", renderScale);
    stSel.addEventListener("change", renderScale);
    $("btnPlayScale").addEventListener("click", () => SE.playScaleAudio(srSel.value, stSel.value));
    renderScale();

    // Rotating Circle of Fifths
    const renderCof = () => {
      $("cofWheelWrap").innerHTML = SE.renderCircleOfFifthsSvg(S.cofIdx, S.cofMinor);
      $("cofWheelWrap").querySelectorAll(".cof-seg").forEach((seg) => seg.addEventListener("click", () => {
        S.cofIdx = Number(seg.dataset.cofIdx) || 0;
        S.cofMinor = seg.dataset.cofMin === "1";
        renderCof();
      }));
      const degs = SE.getKeyDegrees(S.cofIdx, S.cofMinor) || [];
      $("cofDegreesWrap").innerHTML = degs.map((d) => `<button class="btn btn-sm" data-cofc="${esc(d.chord)}">${esc(d.roman)} · ${esc(d.chord)}</button>`).join("");
      $("cofDegreesWrap").querySelectorAll("[data-cofc]").forEach((b) => b.addEventListener("click", () => showChordQuickModal(b.dataset.cofc)));
    };
    renderCof();

    // Riffs recorder (in-browser localStorage / Blob)
    $("btnRecRiff").addEventListener("click", async () => {
      if (S.recMedia && S.recMedia.state === "recording") {
        S.recMedia.stop();
        $("btnRecRiff").textContent = "● Grabar";
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        S.recChunks = [];
        S.recMedia = new MediaRecorder(stream);
        S.recMedia.ondataavailable = (e) => { if (e.data.size) S.recChunks.push(e.data); };
        S.recMedia.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(S.recChunks, { type: "audio/webm" });
          const url = URL.createObjectURL(blob);
          const name = ($("riffNameInput").value || "").trim() || `Idea ${new Date().toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })}`;
          S.riffs.unshift({ id: Date.now(), name, url });
          $("riffNameInput").value = "";
          renderRiffs();
          toast("✓ Riff grabado");
        };
        S.recMedia.start();
        $("btnRecRiff").textContent = "⏹ Detener";
      } catch (e) { toast("No se pudo abrir el micrófono: " + e.message, true); }
    });
    const renderRiffs = () => {
      $("riffsList").innerHTML = S.riffs.length ? S.riffs.map((r) => `
        <div class="card" style="background:var(--s2);">
          <strong>${esc(r.name)}</strong>
          <audio controls src="${r.url}" style="width:100%;height:34px;"></audio>
        </div>
      `).join("") : `<div class="hint">Grabá ideas rápidas de riffs, intros o melodías de voz.</div>`;
    };
    renderRiffs();
  }

  /* ==================== PRECISION CHROMATIC + STROBE TUNER (12 INSTRUMENTS / 57 TUNINGS) ==================== */
  function initTunerUi() {
    const iSel = $("tunerInstSel"), mSel = $("tunerModeSel");
    iSel.innerHTML = SE.TUNER_INSTRUMENTS.map((ins) => `<option value="${ins.id}">${esc(ins.name)}</option>`).join("");
    const fillModes = () => {
      const modes = SE.TUNER_MODES.filter((m) => m.instrument === iSel.value);
      mSel.innerHTML = modes.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join("");
      renderTunerStrings();
    };
    const renderTunerStrings = () => {
      const m = SE.getTunerMode(mSel.value);
      $("tunerStringsRow").innerHTML = (m?.strings || []).map((st) =>
        `<button class="btn btn-sm" data-hz="${st.hz}">${esc(st.label)}</button>`
      ).join("");
      $("tunerStringsRow").querySelectorAll("[data-hz]").forEach((b) => b.addEventListener("click", () => SE.playReferenceTone(Number(b.dataset.hz))));
    };
    iSel.addEventListener("change", fillModes);
    mSel.addEventListener("change", renderTunerStrings);
    fillModes();
    $("tunerLeds").innerHTML = Array.from({ length: 15 }, (_, i) => `<div class="tuner-led" data-li="${i}"></div>`).join("");
  }
  initTunerUi();

  function updateTunerDisplay(freq) {
    if (!freq || freq < 25 || freq > 1900) {
      $("tunerNote").textContent = "—";
      $("tunerFreq").textContent = "Escuchando...";
      $("tunerLeds").querySelectorAll(".tuner-led").forEach((l) => l.className = "tuner-led");
      return;
    }
    const info = SE.freqToPitchInfo(freq);
    $("tunerNote").textContent = info.note + info.octave;
    $("tunerNote").style.color = Math.abs(info.cents) <= 5 ? "var(--green)" : "var(--fg)";
    $("tunerFreq").textContent = `${info.cents >= 0 ? "+" : ""}${info.cents.toFixed(1)} cents · ${freq.toFixed(1)} Hz`;
    const activeIdx = Math.max(0, Math.min(14, Math.round(7 + (info.cents / 50) * 7)));
    $("tunerLeds").querySelectorAll(".tuner-led").forEach((l, i) => {
      l.className = "tuner-led";
      if (i === activeIdx) l.classList.add(Math.abs(info.cents) <= 5 ? "on-ok" : (info.cents < 0 ? "on-low" : "on-hi"));
    });
    if (S.tunerStrobe) {
      S.strobePhase = (S.strobePhase + info.cents * 0.45) % 36;
      $("tunerStrobeBar").style.backgroundPosition = `${S.strobePhase.toFixed(1)}px 0`;
    }
  }
  window.__onNativeTunerPitch = (freq) => { if (S.tunerRunning) updateTunerDisplay(Number(freq)); };

  async function stopTuner() {
    S.tunerRunning = false;
    cancelAnimationFrame(S.tunerRaf);
    if (HAS_ANDROID && typeof window.LiveStageAndroid.stopNativeTuner === "function") {
      try { window.LiveStageAndroid.stopNativeTuner(); } catch (_) {}
    }
    if (S.tunerStream) { S.tunerStream.getTracks().forEach((t) => t.stop()); S.tunerStream = null; }
    if (S.tunerCtx) { try { S.tunerCtx.close(); } catch (_) {} S.tunerCtx = null; }
    $("tunerToggleBtn").textContent = "🎙 Activar micrófono";
  }

  $("tunerToggleBtn").addEventListener("click", async () => {
    if (S.tunerRunning) return stopTuner();
    S.tunerRunning = true;
    $("tunerToggleBtn").textContent = "⏹ Detener afinador";
    if (HAS_ANDROID && typeof window.LiveStageAndroid.startNativeTuner === "function") {
      window.LiveStageAndroid.startNativeTuner();
      return;
    }
    try {
      S.tunerStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      S.tunerCtx = new (window.AudioContext || window.webkitAudioContext)();
      const src = S.tunerCtx.createMediaStreamSource(S.tunerStream);
      const analyser = S.tunerCtx.createAnalyser();
      analyser.fftSize = 4096;
      src.connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      const loop = () => {
        if (!S.tunerRunning) return;
        analyser.getFloatTimeDomainData(buf);
        const f = SE.detectPitchYin(buf, S.tunerCtx.sampleRate);
        updateTunerDisplay(f);
        S.tunerRaf = requestAnimationFrame(loop);
      };
      loop();
    } catch (e) { stopTuner(); toast("Permiso de micrófono requerido", true); }
  });

  $("tunerStrobeToggle").addEventListener("click", () => {
    S.tunerStrobe = !S.tunerStrobe;
    $("tunerStrobeBar").classList.toggle("hidden", !S.tunerStrobe);
    $("tunerStrobeToggle").classList.toggle("btn-primary", S.tunerStrobe);
  });
  $("btnOpenTuner").addEventListener("click", () => $("tunerOverlay").classList.remove("hidden"));
  $("tunerClose").addEventListener("click", () => { stopTuner(); $("tunerOverlay").classList.add("hidden"); });

  /* ==================== PROFILE, GOOGLE SIGN-IN, FIREBASE & CLOUD OTA ==================== */
  function renderProfile() {
    const u = CL.getUser();
    const isFb = CL.isFirebaseActive();
    $("lsCloudBadge").textContent = isFb ? "Google Cloud" : "Local";
    $("lsCloudBadge").className = `ls-badge ${isFb ? "ok" : ""}`;
    $("lsSubUser").textContent = `@${u.username}`;
    $("profAvatar").textContent = (u.displayName || "G")[0].toUpperCase();
    $("profNameTitle").textContent = u.displayName || "Músico";
    $("profHandleSub").textContent = `@${u.username} · ${isFb ? (u.email || "Conectado con Google") : "Modo Local / Offline"}`;
    $("profRoleBadge").textContent = u.role === "admin" ? "Admin Catálogo" : "Integrante";
    $("profDisplayName").value = u.displayName || "";
    $("profUsername").value = u.username || "";
    $("profInstrument").value = u.instrument || "Guitarra Eléctrica";
    $("btnGoogleSignOut").classList.toggle("hidden", !isFb);
  }

  $("btnSaveProfile").addEventListener("click", async () => {
    try {
      await CL.updateMyProfile({
        displayName: $("profDisplayName").value,
        username: $("profUsername").value,
        instrument: $("profInstrument").value,
      });
      renderProfile();
      toast("✓ Perfil guardado");
    } catch (e) { toast(e.message, true); }
  });

  $("btnGoogleSignIn").addEventListener("click", async () => {
    try { await CL.signInWithGoogle(); } catch (e) { toast(e.message, true); }
  });
  $("btnGoogleSignOut").addEventListener("click", async () => {
    await CL.signOutGoogle();
    toast("Sesión de Google cerrada");
  });

  $("btnSaveFbCfg").addEventListener("click", async () => {
    try {
      const obj = JSON.parse($("fbConfigInput").value.trim());
      const ok = await CL.saveFirebaseConfig(obj);
      toast(ok ? "✓ Firebase conectado · Ahora tocá Iniciar sesión con Google" : "Error conectando Firebase", !ok);
    } catch (e) { toast("JSON inválido: " + e.message, true); }
  });
  $("btnClearFbCfg").addEventListener("click", () => {
    CL.clearFirebaseConfig();
    $("fbConfigInput").value = "";
    toast("Volviste a Modo Local");
  });

  $("btnRestoreHidden").addEventListener("click", async () => {
    await CL.restoreHiddenCatalogSongs();
    await syncAllSongData();
    toast("✓ Canciones ocultas del catálogo restauradas");
  });

  $("btnExportBackup").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({ user: CL.getUser(), songs: S.personalSongs, hiddenIds: [...S.hiddenIds], exportedAt: new Date().toISOString() }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `live-stage-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  });

  async function checkCloudOta(manual = false) {
    const repo = localStorage.getItem(CL.LS.OTA_REPO) || CL.DEFAULT_OTA_REPO;
    const rawBase = `https://raw.githubusercontent.com/${repo}/main`;
    try {
      const resp = await fetch(`${rawBase}/ota-manifest.json?t=${Date.now()}`, { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const rv = await resp.json();
      if (rv.catalogHash && localStorage.getItem("ls_cat_hash") !== rv.catalogHash) {
        await syncAllSongData(true);
        localStorage.setItem("ls_cat_hash", rv.catalogHash);
      }
      if (HAS_ANDROID && typeof window.LiveStageAndroid.getAppVersionInfo === "function") {
        const lv = JSON.parse(window.LiveStageAndroid.getAppVersionInfo() || "{}");
        const curUi = lv.uiHash || window.__BUNDLED_UI_HASH__ || "";
        if (rv.uiHash && curUi && rv.uiHash !== curUi && typeof window.LiveStageAndroid.otaUpdateUiFromCloud === "function") {
          $("lsOtaHint").textContent = `Actualizando Live Stage a ${rv.uiHash}...`;
          window.LiveStageAndroid.otaUpdateUiFromCloud(rawBase, rv.uiHash);
          return;
        }
        if (Number(rv.apkVersionCode || 0) > Number(lv.versionCode || 0) && rv.apkUrl && manual) {
          const url = /^https?:\/\//i.test(rv.apkUrl) ? rv.apkUrl : `${rawBase}/${rv.apkUrl}`;
          window.LiveStageAndroid.otaInstallApkFromUrl(url, rv.apkHash || String(rv.apkVersionCode));
          return;
        }
      }
      $("lsOtaHint").textContent = `Al día con GitHub (${repo} · v${rv.apkVersionName || "1.0.0"} · ${rv.catalogCount || S.catalogSongs.length} temas)`;
      if (manual) toast("✓ Live Stage está al día");
    } catch (e) {
      if (manual) toast(`Sin novedades en GitHub (${e.message})`, true);
    }
  }
  $("btnCheckCloudOta").addEventListener("click", () => checkCloudOta(true));

  CL.onEvent((ev) => {
    renderProfile();
    if (ev === "sync_ready") { syncAllSongData(); refreshGroups(); refreshSocial(); }
  });

  /* ==================== BOOT ==================== */
  (async () => {
    await CL.initFirebaseIfConfigured();
    renderProfile();
    await syncAllSongData(false);
    await refreshGroups();
    await refreshSocial();
    setTimeout(() => checkCloudOta(false), 3000);
  })();
})();
