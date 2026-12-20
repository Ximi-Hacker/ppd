/* GHOSTNET — UI. Works as the desktop app (pywebview), in browser mode (HTTP API)
   and as the read-only viewer embedded into exported HTML files (window.PPD_VIEWER). */
(function () {
  "use strict";

  const VIEWER = !!window.PPD_VIEWER;
  const $ = (id) => document.getElementById(id);
  const el = (tag, attrs = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") e.className = v;
      else if (k === "text") e.textContent = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) if (kid != null) e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return e;
  };

  // ------------------------------------------------------------------ platform
  const Core = window.PPDCore;
  const T0 = performance.now();
  const isDesktop = () => !!(window.pywebview && window.pywebview.api);
  const isMobile = () => window.matchMedia("(max-width: 820px)").matches;

  let pdfReady = null;
  function loadScript(src) {
    return new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("не удалось загрузить " + src)); document.head.append(s); });
  }
  async function pdfText(bytes) {
    if (!pdfReady) pdfReady = loadScript("vendor/pdf.min.js").then(() => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.js"; });
    await pdfReady;
    // isEvalSupported:false closes CVE-2024-4367 (malicious fonts) in pdf.js 3.x
    const doc = await window.pdfjsLib.getDocument({ data: bytes, isEvalSupported: false, disableFontFace: true }).promise;
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const tc = await (await doc.getPage(i)).getTextContent();
      pages.push(tc.items.map((it) => it.str + (it.hasEOL ? "\n" : "")).join(""));
    }
    return pages.join("\n");
  }

  let assetsCache = null;
  async function htmlAssets() {
    if (assetsCache) return assetsCache;
    const get = async (u) => { const r = await fetch(u, { cache: "no-cache" }); if (!r.ok) throw new Error(u + ": " + r.status); return r; };
    const text = async (u) => (await get(u)).text();
    const dataUri = async (u) => { const b = await (await get(u)).blob(); return await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); }); };
    const [html, css, vis, icons, core, app, logo, icon] = await Promise.all([text("index.html"), text("style.css"), text("vendor/vis-network.min.js"),
      text("icons.js"), text("core.js"), text("app.js"), dataUri("brand/logo.png"), dataUri("brand/icon-192.png")]);
    const extra = ["brand/splash-bg.jpg", "vendor/fonts/orbitron-500.woff2", "vendor/fonts/orbitron-700.woff2"];
    const extraUris = await Promise.all(extra.map(dataUri));
    const images = { "brand/logo.png": logo, "brand/icon-192.png": icon };
    extra.forEach((p, i) => { images[p] = extraUris[i]; });
    return (assetsCache = { html, css, vis, icons, core, app, images });
  }

  // ------------------------------------------------------------------ state
  let TYPES = {};
  const nodes = new Map();  // id -> {id,type,value,props,notes}
  const edges = new Map();  // id -> {id,from,to,label}
  const hiddenTypes = new Set();
  let nodesDS, edgesDS, network;
  let selectedNodes = [], selectedEdge = null;
  let linkFrom = null;
  const undoStack = [];
  let edgeSeq = 0;

  const edgeKey = (a, b) => (a < b ? a + "\u0001" + b : b + "\u0001" + a);

  // ------------------------------------------------------------------ icons
  const iconCache = {};
  function iconUrl(type) {
    if (iconCache[type]) return iconCache[type];
    const meta = TYPES[type] || TYPES.note || { color: "#888" };
    const path = (window.PPD_ICON_PATHS || {})[type] || (window.PPD_ICON_PATHS || {}).note || "";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">` +
      `<defs><radialGradient id="g" cx="50%" cy="40%" r="60%"><stop offset="0" stop-color="${meta.color}" stop-opacity="0.35"/>` +
      `<stop offset="1" stop-color="#05080c" stop-opacity="0.95"/></radialGradient></defs>` +
      `<circle cx="32" cy="32" r="29" fill="url(#g)" stroke="${meta.color}" stroke-width="3"/>` +
      `<circle cx="32" cy="32" r="24" fill="none" stroke="${meta.color}" stroke-opacity="0.35" stroke-width="1"/>` +
      `<g transform="translate(17 17) scale(1.25)"><path fill="${meta.color}" d="${path}"/></g></svg>`;
    return (iconCache[type] = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg));
  }
  function iconImg(type, big) {
    return el("img", { class: "ico" + (big ? " big" : ""), src: iconUrl(type), alt: "" });
  }
  const typeLabel = (t) => (TYPES[t] ? TYPES[t].label : t);

  // ------------------------------------------------------------------ vis sync
  const short = (s, n = 34) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
  // edge index + degree counts (keeps big imports linear instead of quadratic)
  const edgeByKey = new Map();
  const deg = new Map();
  const degree = (id) => deg.get(id) || 0;
  function edgeStore(e) {
    edges.set(e.id, e); edgeByKey.set(edgeKey(e.from, e.to), e);
    deg.set(e.from, degree(e.from) + 1); deg.set(e.to, degree(e.to) + 1);
  }
  function edgeUnstore(id) {
    const e = edges.get(id);
    if (!e) return;
    edges.delete(id); edgeByKey.delete(edgeKey(e.from, e.to));
    deg.set(e.from, degree(e.from) - 1); deg.set(e.to, degree(e.to) - 1);
  }
  function edgesClear() { edges.clear(); edgeByKey.clear(); deg.clear(); }

  // Big graphs: drop the costly glow / curved edges (canvas shadows are slow on phones).
  const isBig = () => nodes.size > 180 || edges.size > 260;
  let bigMode = null;
  function applyPerfMode() {
    const big = isBig();
    if (big === bigMode) return;
    bigMode = big;
    network.setOptions({ edges: { shadow: { enabled: !big }, smooth: edges.size > 700 ? false : { enabled: true, type: "continuous", roundness: 0.3 } } });
    refreshNodes([...nodes.keys()]);
  }

  // Batch mode for imports: collect everything, then hand it to vis in one go.
  let batch = null;
  function beginBatch() { batch = { nodes: new Map(), edges: new Set(), relabeled: new Set(), touched: new Set() }; }
  function endBatch() {
    const b = batch; batch = null;
    if (!b) return;
    nodesDS.add([...b.nodes].map(([id, pos]) => { const v = visNode(nodes.get(id)); if (pos) { v.x = pos.x; v.y = pos.y; } return v; }));
    edgesDS.add([...b.edges].map((id) => visEdge(edges.get(id))));
    const upd = [...b.relabeled].filter((id) => !b.edges.has(id) && edges.has(id));
    if (upd.length) edgesDS.update(upd.map((id) => visEdge(edges.get(id))));
    applyPerfMode();
    refreshNodes([...b.touched].filter((id) => !b.nodes.has(id)));
  }
  function tooltip(n) {
    const lines = [typeLabel(n.type) + ": " + n.value];
    for (const [k, v] of Object.entries(n.props || {})) lines.push(k + ": " + short(String(v), 120));
    if (n.notes) lines.push("—", short(n.notes, 300));
    const div = document.createElement("div");
    div.textContent = lines.join("\n");
    return div;
  }
  function visNode(n) {
    const deg = degree(n.id);
    const base = n.type === "record" ? 13 : n.type === "file" ? 22 : 18;
    return {
      id: n.id, label: short(n.type === "record" ? n.value : n.value), image: iconUrl(n.type), shape: "image",
      size: base + Math.min(16, deg * 0.9), title: tooltip(n), hidden: hiddenTypes.has(n.type),
      shadow: { enabled: !bigMode, color: ((TYPES[n.type] || {}).color || "#22d3ee") + "aa", size: 14, x: 0, y: 0 },
    };
  }
  function visEdge(e) { return { id: e.id, from: e.from, to: e.to, label: e.label ? short(e.label, 40) : undefined }; }

  function refreshNodes(ids) {
    const items = [];
    for (const id of ids) if (nodes.has(id)) items.push(visNode(nodes.get(id)));
    if (items.length) nodesDS.update(items);
  }

  // ------------------------------------------------------------------ mutations
  function snapshot() {
    if (VIEWER) return;
    undoStack.push(JSON.stringify(serialize()));
    if (undoStack.length > 60) undoStack.shift();
  }
  function undo() {
    const s = undoStack.pop();
    if (!s) return toast("Нечего отменять");
    loadProject(JSON.parse(s), { keepUndo: true });
    toast("Отменено");
  }

  function mergeProps(target, props) {
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === "") continue;
      const old = target[k];
      if (!old) target[k] = String(v);
      else if (!String(old).split(";").map((x) => x.trim()).includes(String(v).trim())) target[k] = old + "; " + v;
    }
  }

  function addNode(n, pos) {
    const ex = nodes.get(n.id);
    if (ex) {
      mergeProps(ex.props, n.props);
      if (n.notes && !ex.notes.includes(n.notes)) ex.notes = (ex.notes ? ex.notes + "\n" : "") + n.notes;
      return ex.id;
    }
    const node = { id: n.id, type: n.type || "note", value: String(n.value ?? ""), props: { ...(n.props || {}) }, notes: n.notes || "" };
    nodes.set(node.id, node);
    if (batch) { batch.nodes.set(node.id, pos || null); return node.id; }
    const v = visNode(node);
    if (pos) { v.x = pos.x; v.y = pos.y; }
    nodesDS.add(v);
    return node.id;
  }

  function addEdge(from, to, label) {
    if (!from || !to || from === to || !nodes.has(from) || !nodes.has(to)) return null;
    label = (label || "").trim();
    const ex = edgeByKey.get(edgeKey(from, to));
    if (ex) {
      if (label && !ex.label.split(", ").includes(label)) {
        ex.label = ex.label ? ex.label + ", " + label : label;
        if (batch) batch.relabeled.add(ex.id); else edgesDS.update(visEdge(ex));
      }
      return ex.id;
    }
    const e = { id: "e" + ++edgeSeq + "_" + Date.now().toString(36), from, to, label };
    edgeStore(e);
    if (batch) { batch.edges.add(e.id); batch.touched.add(from); batch.touched.add(to); return e.id; }
    edgesDS.add(visEdge(e));
    refreshNodes([from, to]);
    return e.id;
  }

  function deleteNodes(ids) {
    const touched = new Set();
    for (const id of ids) {
      for (const e of [...edges.values()]) {
        if (e.from === id || e.to === id) {
          edgeUnstore(e.id); edgesDS.remove(e.id);
          touched.add(e.from); touched.add(e.to);
        }
      }
      nodes.delete(id); nodesDS.remove(id);
    }
    refreshNodes([...touched]);
  }
  function deleteEdge(id) {
    const e = edges.get(id);
    if (!e) return;
    edgeUnstore(id); edgesDS.remove(id);
    refreshNodes([e.from, e.to]);
  }

  function mergeInto(keepId, dropId) {
    const keep = nodes.get(keepId), drop = nodes.get(dropId);
    if (!keep || !drop) return;
    mergeProps(keep.props, drop.props);
    if (drop.value !== keep.value) mergeProps(keep.props, { "Другие значения": drop.value });
    if (drop.notes) keep.notes = (keep.notes ? keep.notes + "\n" : "") + drop.notes;
    const relink = [];
    for (const e of edges.values()) {
      if (e.from === dropId) relink.push([keepId, e.to, e.label]);
      else if (e.to === dropId) relink.push([e.from, keepId, e.label]);
    }
    deleteNodes([dropId]);
    for (const [a, b, l] of relink) addEdge(a, b, l);
    refreshNodes([keepId]);
  }

  function changeNode(id, patch) {
    const n = nodes.get(id);
    if (!n) return;
    Object.assign(n, patch);
    refreshNodes([id]);
    changed();
  }

  // ------------------------------------------------------------------ import / fragments
  function mergeFragment(frag, opts = {}) {
    const posGiven = frag.nodes.some((n) => typeof n.x === "number");
    let center = null;
    if (!posGiven && network && nodes.size) {
      const view = network.getViewPosition();
      center = { x: view.x + 300, y: view.y };
    }
    const added = [];
    beginBatch();
    for (const n of frag.nodes) {
      const isNew = !nodes.has(n.id);
      const pos = typeof n.x === "number" ? { x: n.x, y: n.y }
        : center ? { x: center.x + (Math.random() - 0.5) * 200, y: center.y + (Math.random() - 0.5) * 200 } : null;
      addNode(n, pos);
      if (isNew) added.push(n.id);
    }
    for (const e of frag.edges) addEdge(e.from, e.to, e.label);
    endBatch();
    refreshNodes(frag.nodes.filter((n) => nodes.has(n.id)).map((n) => n.id));
    if (!posGiven && !opts.noLayout) relayout();
    changed();
    return added;
  }

  async function importFiles(files) {
    if (VIEWER || !files || !files.length) return;
    const attach = $("attach-import").checked && selectedNodes.length === 1 ? selectedNodes[0] : null;
    for (const f of files) {
      try {
        setStatus("Импорт: " + f.name + "…");
        const bytes = new Uint8Array(await f.arrayBuffer());
        const frag = await Core.importBytes(f.name, bytes, attach, { pdfText });
        if (frag.project) {
          if (nodes.size && !(await confirmBox("Открыть проект «" + f.name + "»? Текущий граф будет заменён."))) continue;
          loadProject({ nodes: frag.nodes, edges: frag.edges, title: frag.title || f.name.replace(/\.(ppdg|json)$/i, "") });
          toast("Проект открыт: " + f.name);
          continue;
        }
        snapshot();
        const added = mergeFragment(frag);
        if (nodes.size && $("title").value === "Новый граф" && frag.root && nodes.get(frag.root))
          $("title").value = short(nodes.get(frag.root).value.replace(/^Отчёт Sherlock:\s*/, "Sherlock "), 60);
        toast(f.name + ": " + frag.summary + (added.length ? " · новых узлов " + added.length : ""));
        if (frag.root && nodes.has(frag.root)) select([frag.root], true);
      } catch (err) {
        console.error(err);
        toast("Ошибка импорта " + f.name + ": " + err.message, true);
      } finally { setStatus(""); }
    }
  }

  // ------------------------------------------------------------------ quick add
  let previewTimer = null;
  async function updatePreview() {
    const box = $("quick-preview");
    const text = $("quick").value;
    box.replaceChildren();
    if (!text.trim()) return;
    try {
      const forced = $("quick-type").value;
      const items = Core.detectLines(text);
      for (const d of items) {
        const t = forced || d.type;
        box.append(el("div", { class: "chip" }, iconImg(t), el("span", { class: "t", text: typeLabel(t) + (d.relation ? " (" + d.relation + ")" : "") }),
          el("span", { class: "v", text: forced ? "" : d.value })));
      }
    } catch (e) { /* ignore preview errors */ }
  }

  async function quickAdd() {
    const text = $("quick").value;
    if (!text.trim()) return;
    const items = Core.detectLines(text);
    const forced = $("quick-type").value;
    snapshot();
    let anchor = selectedNodes.length === 1 ? selectedNodes[0] : null;
    const base = anchor && network ? network.getPositions([anchor])[anchor] : network ? network.getViewPosition() : { x: 0, y: 0 };
    const created = [];
    items.forEach((d, i) => {
      const type = forced || d.type;
      const value = forced ? d.value : d.value;
      const id = forced ? type + ":" + value.toLowerCase() : d.id;
      const props = d.kind ? { "Вид": d.kind } : {};
      const ang = (i / Math.max(1, items.length)) * Math.PI * 2;
      const nid = addNode({ id, type, value, props }, { x: base.x + Math.cos(ang) * 160, y: base.y + Math.sin(ang) * 160 });
      if (!anchor) anchor = nid;
      else addEdge(anchor, nid, d.relation || d.kind || "");
      created.push(nid);
    });
    $("quick").value = "";
    $("quick-preview").replaceChildren();
    changed();
    toast("Добавлено: " + created.length);
    closeSheets();
    if (!selectedNodes.length && anchor) select([anchor]);
    else showDetails();
    network.fit({ animation: { duration: 300 } });
  }

  // ------------------------------------------------------------------ project (de)serialization
  function serialize() {
    const pos = network ? network.getPositions() : {};
    return {
      format: "ppdgraph", version: 1, title: $("title").value.trim() || "Граф",
      nodes: [...nodes.values()].map((n) => ({ ...n, x: pos[n.id] ? Math.round(pos[n.id].x) : undefined, y: pos[n.id] ? Math.round(pos[n.id].y) : undefined })),
      edges: [...edges.values()].map((e) => ({ from: e.from, to: e.to, label: e.label })),
    };
  }

  function loadProject(p, opts = {}) {
    nodes.clear(); edgesClear(); nodesDS.clear(); edgesDS.clear(); bigMode = null;
    if (!opts.keepUndo) undoStack.length = 0;
    if (p.title) $("title").value = p.title;
    const hasPos = (p.nodes || []).some((n) => typeof n.x === "number");
    network.setOptions({ physics: { enabled: false } });
    beginBatch();
    for (const n of p.nodes || []) addNode(n, typeof n.x === "number" ? { x: n.x, y: n.y } : null);
    for (const e of p.edges || []) addEdge(e.from, e.to, e.label);
    endBatch();
    select([]);
    changed(true);
    if (!hasPos) relayout(); else network.fit();
  }

  // ------------------------------------------------------------------ saving
  function toB64(bytes) {
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  async function saveOutput(out) {
    if (isDesktop()) {
      const r = await window.pywebview.api.save_file(out.filename, out.text ?? null, out.bytes ? toB64(out.bytes) : null);
      if (r && r.ok) toast("Сохранено: " + r.path);
      return;
    }
    const blob = new Blob([out.bytes ?? out.text], { type: out.bytes ? out.mime || "application/octet-stream" : (out.mime || "text/plain") + ";charset=utf-8" });
    // iPhone / Android: system share sheet (Telegram, Files, AirDrop…)
    if (isMobile() && navigator.canShare) {
      const file = new File([blob], out.filename, { type: blob.type });
      if (navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: out.filename }); return; }
        catch (e) { if (e && e.name === "AbortError") return; }
      }
    }
    const a = el("a", { href: URL.createObjectURL(blob), download: out.filename });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    toast("Файл: " + out.filename);
  }

  // ------------------------------------------------------------------ share by link (web version only)
  const canShareLink = () => !VIEWER && !isDesktop() && location.protocol === "https:";
  async function shareLink() {
    if (!canShareLink()) return toast("Ссылки работают в веб-версии GHOSTNET (на телефоне или в браузере).", true);
    setStatus("Шифрую и загружаю…");
    const { blob, key } = await Core.packShare(serialize());
    let res;
    try {
      res = await fetch("/api/share", { method: "POST", body: blob, credentials: "same-origin", redirect: "manual",
        headers: { "content-type": "application/octet-stream" } });
    } catch (e) { throw new Error("нет связи с сервером. Проверьте интернет."); }
    if (res.type === "opaqueredirect" || res.status === 401 || res.status === 403)
      throw new Error("вход истёк. Закройте и снова откройте GHOSTNET, войдите по коду с почты.");
    if (!res.ok) throw new Error("сервер ответил " + res.status);
    const { id, days } = await res.json();
    const link = location.origin + "/v/#" + id + "." + key;
    const inp = el("input", { type: "text", value: link, readonly: "readonly", style: "font-size:12px" });
    const copy = async () => {
      try { await navigator.clipboard.writeText(link); toast("Ссылка скопирована"); }
      catch (e) { inp.select(); document.execCommand && document.execCommand("copy"); toast("Ссылка скопирована"); }
    };
    const body = el("div", {},
      el("p", { class: "hint", style: "margin:0 0 8px", text: `Граф зашифрован на этом устройстве. Ссылка работает ${days} дней; открыть её может любой, у кого она есть — без входа и без программы.` }),
      inp,
      el("div", { class: "row" },
        navigator.share ? el("button", { class: "accent", text: "Отправить…", onclick: () => navigator.share({ title: (serialize().title || "Граф") + " — GHOSTNET", url: link }).catch(() => {}) }) : null,
        el("button", { text: "Скопировать", onclick: copy })));
    await modal("Ссылка на граф", body, "Готово");
  }

  async function loadShared() {
    const m = /^#([A-Za-z0-9_-]{16,40})\.([A-Za-z0-9_-]{43})$/.exec(location.hash);
    if (!m) throw new Error("в ссылке нет графа (её скопировали не полностью?)");
    if (!window.crypto || !crypto.subtle) throw new Error("этот браузер не умеет расшифровывать (нужен Safari/Chrome поновее)");
    splashStep(70, "Downloading encrypted graph...");
    const res = await fetch("/api/blob/" + m[1], { cache: "no-store" });
    if (res.status === 404) throw new Error("ссылка устарела или удалена — попросите прислать новую");
    if (!res.ok) throw new Error("сервер ответил " + res.status);
    splashStep(80, "Decrypting...");
    const g = await Core.unpackShare(await res.arrayBuffer(), m[2]);
    loadProject(g);
    document.title = (g.title || "Граф") + " — GHOSTNET";
  }

  async function doExport(fmt) {
    $("export-menu").classList.remove("open");
    closeMenu();
    if (!nodes.size) return toast("Граф пуст", true);
    try {
      if (fmt === "png") return await saveOutput(pngOutput());
      if (fmt === "link") return await shareLink();
      setStatus("Выгрузка…");
      const out = Core.exportGraph(fmt, serialize(), fmt === "html" ? await htmlAssets() : null);
      await saveOutput(out);
      if (fmt === "html") toast("HTML-файл можно отправить кому угодно: он открывается в любом браузере без программы.");
    } catch (e) { console.error(e); toast("Ошибка выгрузки: " + e.message, true); } finally { setStatus(""); }
  }

  function pngOutput() {
    const src = network.canvas.frame.canvas;
    const c = document.createElement("canvas");
    c.width = src.width; c.height = src.height;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#15181e"; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(src, 0, 0);
    const bin = atob(c.toDataURL("image/png").split(",")[1]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { filename: ($("title").value.trim() || "graph") + ".png", mime: "image/png", bytes };
  }

  // ------------------------------------------------------------------ autosave
  let autosaveTimer = null;
  function changed(skipAutosave) {
    updateLegend(); updateCounts();
    $("empty").classList.toggle("hidden", nodes.size > 0);
    if (selectedNodes.some((id) => !nodes.has(id))) selectedNodes = selectedNodes.filter((id) => nodes.has(id));
    if (selectedEdge && !edges.has(selectedEdge)) selectedEdge = null;
    if (VIEWER || skipAutosave === true) return;
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => {
      try { localStorage.setItem("ppdgraph.autosave", JSON.stringify(serialize())); } catch (e) { /* quota */ }
    }, 800);
  }

  // ------------------------------------------------------------------ layout
  let hierarchical = false;
  const PHYSICS = {
    enabled: true, solver: "forceAtlas2Based",
    forceAtlas2Based: { gravitationalConstant: -80, centralGravity: 0.008, springLength: 130, springConstant: 0.06, avoidOverlap: 0.6 },
    stabilization: { enabled: true, iterations: 400, fit: true }, maxVelocity: 60, minVelocity: 1.5,
  };
  function relayout() {
    if (hierarchical) {
      network.setOptions({ layout: { hierarchical: { enabled: false } } });
      hierarchical = false;
    }
    const n = nodes.size;
    const phys = n > 180
      ? { enabled: true, solver: "barnesHut", barnesHut: { gravitationalConstant: -9000, centralGravity: 0.15, springLength: 150, springConstant: 0.03, damping: 0.25, avoidOverlap: 0.05 },
          stabilization: { enabled: true, iterations: n > 800 ? 150 : 250, updateInterval: 25, fit: true }, maxVelocity: 80, minVelocity: 2.5 }
      : PHYSICS;
    network.setOptions({ physics: phys });
    network.stabilize(phys.stabilization.iterations);
  }
  function hierLayout() {
    hierarchical = true;
    network.setOptions({
      layout: { hierarchical: { enabled: true, direction: "UD", sortMethod: "hubsize", levelSeparation: 170, nodeSpacing: 150, shakeTowards: "roots" } },
      physics: { enabled: false },
    });
    // freeze positions so that nodes stay draggable without snapping back to levels
    setTimeout(() => {
      const pos = network.getPositions();
      network.setOptions({ layout: { hierarchical: { enabled: false } }, physics: { enabled: false } });
      hierarchical = false;
      nodesDS.update(Object.entries(pos).map(([id, p]) => ({ id, x: p.x, y: p.y })));
      network.fit();
    }, 50);
  }

  // ------------------------------------------------------------------ selection & details
  function select(ids, noSheet) {
    selectedNodes = ids.filter((id) => nodes.has(id));
    selectedEdge = null;
    network.setSelection({ nodes: selectedNodes, edges: [] }, { unselectAll: true, highlightEdges: true });
    showDetails();
    if (!noSheet && selectedNodes.length && isMobile()) openSheet("right");
  }

  function focusNode(id) {
    network.focus(id, { scale: Math.max(network.getScale(), 1), animation: { duration: 400 }, locked: false });
    select([id]);
  }

  function field(label, input) { return el("div", { class: "field" }, el("label", { text: label }), input); }

  function showDetails() {
    const box = $("details");
    box.replaceChildren();
    if (selectedEdge && edges.has(selectedEdge)) return box.append(edgeDetails(edges.get(selectedEdge)));
    if (selectedNodes.length > 1) return box.append(multiDetails());
    if (selectedNodes.length === 1 && nodes.has(selectedNodes[0])) return box.append(nodeDetails(nodes.get(selectedNodes[0])));
    box.append(overview());
  }

  function overview() {
    const frag = document.createDocumentFragment();
    frag.append(el("h3", { text: "Обзор" }));
    frag.append(el("div", { class: "stat" }, el("span", { text: "Узлов" }), el("b", { text: nodes.size })));
    frag.append(el("div", { class: "stat" }, el("span", { text: "Связей" }), el("b", { text: edges.size })));
    const top = [...nodes.values()].map((n) => [n, degree(n.id)]).sort((a, b) => b[1] - a[1]).slice(0, 8).filter((x) => x[1] > 0);
    if (top.length) {
      frag.append(el("h3", { text: "Самые связанные", style: "margin-top:14px" }));
      const list = el("div", { class: "links" });
      for (const [n, d] of top) list.append(el("div", { class: "link" }, iconImg(n.type), el("span", { class: "who", text: n.value + "  ·  " + d, onclick: () => focusNode(n.id) })));
      frag.append(list);
    }
    frag.append(el("h3", { text: "Подсказки", style: "margin-top:14px" }));
    frag.append(el("div", { class: "help", html: null },
      VIEWER ? [el("div", { text: "Клик по узлу — подробности. Колесо мыши — масштаб, перетаскивание — перемещение." }),
        el("div", { text: "Слева можно скрыть ненужные типы. Поиск — вверху справа." })]
        : [el("div", {}, "Клик — выбрать, ", el("kbd", { text: "Ctrl" }), "+клик — несколько узлов."),
          el("div", {}, "Двойной клик по пустому месту — новый узел."),
          el("div", {}, el("kbd", { text: "Del" }), " — удалить, ", el("kbd", { text: "Ctrl+Z" }), " — отменить, ", el("kbd", { text: "Ctrl+S" }), " — сохранить."),
          el("div", { text: "Выбрали узел и вводите данные слева — они привяжутся к нему." }),
          el("div", { text: "Чтобы отдать граф другим — «Выгрузить → HTML-файл»." })]));
    if (isMobile()) frag.append(el("div", { class: "hint", style: "margin-top:10px", text: "Нажмите на узел, чтобы увидеть его данные. Двумя пальцами — масштаб." }));
    return frag;
  }

  function linksOf(id) {
    return [...edges.values()].filter((e) => e.from === id || e.to === id);
  }

  function nodeDetails(n) {
    const frag = document.createDocumentFragment();
    const ext = /^https?:\/\//i.test(n.value) ? el("a", { class: "ext", href: n.value, target: "_blank", rel: "noopener noreferrer", text: "открыть ссылку ↗" }) : null;
    frag.append(el("div", { class: "d-head" }, iconImg(n.type, true), el("div", {}, el("div", { class: "tl", text: typeLabel(n.type) }), el("div", { class: "vl", text: n.value }), ext)));

    if (!VIEWER) {
      const typeSel = el("select", { onchange: (e) => { snapshot(); changeNode(n.id, { type: e.target.value }); showDetails(); } });
      for (const [k, m] of Object.entries(TYPES)) typeSel.append(el("option", { value: k, text: m.label, selected: k === n.type }));
      frag.append(field("Тип", typeSel));
      const val = el("input", { type: "text", value: n.value });
      val.addEventListener("change", () => { snapshot(); changeNode(n.id, { value: val.value.trim() || n.value }); showDetails(); });
      frag.append(field("Значение", val));
    }

    // properties
    const props = el("div", { class: "props" });
    const entries = Object.entries(n.props || {});
    if (VIEWER) {
      for (const [k, v] of entries) props.append(el("div", { class: "prop-ro" }, el("span", { class: "k", text: k }), el("span", { class: "v", text: v })));
      if (!entries.length) props.append(el("div", { class: "hint", text: "нет" }));
    } else {
      const commit = () => {
        const out = {};
        for (const row of props.querySelectorAll(".prop")) {
          const [k, v] = row.querySelectorAll("input");
          if (k.value.trim()) out[k.value.trim()] = v.value;
        }
        snapshot(); changeNode(n.id, { props: out });
      };
      const addRow = (k, v) => props.append(el("div", { class: "prop" },
        el("input", { type: "text", value: k, placeholder: "свойство", onchange: commit }),
        el("input", { type: "text", value: v, placeholder: "значение", onchange: commit }),
        el("button", { class: "small danger", title: "Удалить свойство", text: "×", onclick: (e) => { e.target.parentElement.remove(); commit(); } })));
      for (const [k, v] of entries) addRow(k, v);
      frag.append(el("h3", { text: "Свойства" }), props, el("button", { class: "small", text: "+ свойство", style: "margin:6px 0 12px", onclick: () => addRow("", "") }));
    }
    if (VIEWER) frag.append(el("h3", { text: "Свойства" }), props);

    // notes
    if (VIEWER) {
      if (n.notes) frag.append(el("h3", { text: "Заметки", style: "margin-top:12px" }), el("div", { class: "notes-ro", text: n.notes }));
    } else {
      const notes = el("textarea", { rows: 3, placeholder: "Заметки…" });
      notes.value = n.notes || "";
      notes.addEventListener("change", () => { snapshot(); changeNode(n.id, { notes: notes.value }); });
      frag.append(field("Заметки", notes));
    }

    // links
    const ls = linksOf(n.id);
    frag.append(el("h3", { text: "Связи (" + ls.length + ")", style: "margin-top:12px" }));
    const list = el("div", { class: "links" });
    for (const e of ls.sort((a, b) => (nodes.get(a.from === n.id ? a.to : a.from)?.type || "").localeCompare(nodes.get(b.from === n.id ? b.to : b.from)?.type || ""))) {
      const other = nodes.get(e.from === n.id ? e.to : e.from);
      if (!other) continue;
      const lab = VIEWER ? (e.label ? el("div", { class: "lab-ro", text: e.label }) : null)
        : el("div", { class: "lab" },
          el("input", { type: "text", value: e.label, placeholder: "подпись связи", onchange: (ev) => { snapshot(); e.label = ev.target.value.trim(); edgesDS.update(visEdge(e)); changed(); } }),
          el("button", { class: "small danger", title: "Удалить связь", text: "×", onclick: () => { snapshot(); deleteEdge(e.id); changed(); showDetails(); } }));
      list.append(el("div", { class: "link" }, iconImg(other.type), el("span", { class: "who", title: other.value, text: other.value, onclick: () => focusNode(other.id) }), lab));
    }
    frag.append(list);

    if (!VIEWER) {
      frag.append(el("div", { class: "btns" },
        el("button", { text: "Связать с…", onclick: () => startLink(n.id) }),
        el("button", { text: "Показать", onclick: () => network.focus(n.id, { scale: 1.2, animation: true, locked: false }) }),
        el("button", { class: "danger", text: "Удалить узел", onclick: () => { snapshot(); deleteNodes([n.id]); changed(); select([]); } })));
    }
    return frag;
  }

  function multiDetails() {
    const frag = document.createDocumentFragment();
    frag.append(el("h3", { text: "Выбрано узлов: " + selectedNodes.length }));
    const list = el("div", { class: "links" });
    for (const id of selectedNodes) { const n = nodes.get(id); list.append(el("div", { class: "link" }, iconImg(n.type), el("span", { class: "who", text: n.value, onclick: () => focusNode(id) }))); }
    frag.append(list);
    if (!VIEWER) {
      frag.append(el("div", { class: "btns" },
        el("button", { text: "Объединить в первый", title: "Слить выбранные узлы в один (дубликаты)", onclick: () => {
          snapshot(); const [keep, ...rest] = selectedNodes; for (const d of rest) mergeInto(keep, d); changed(); select([keep]); toast("Объединено");
        } }),
        el("button", { text: "Связать между собой", onclick: () => { snapshot(); const [a, ...rest] = selectedNodes; for (const b of rest) addEdge(a, b, ""); changed(); showDetails(); } }),
        el("button", { class: "danger", text: "Удалить", onclick: () => { snapshot(); deleteNodes(selectedNodes); changed(); select([]); } })));
    }
    return frag;
  }

  function edgeDetails(e) {
    const frag = document.createDocumentFragment();
    const a = nodes.get(e.from), b = nodes.get(e.to);
    frag.append(el("h3", { text: "Связь" }));
    const list = el("div", { class: "links" });
    for (const n of [a, b]) list.append(el("div", { class: "link" }, iconImg(n.type), el("span", { class: "who", text: n.value, onclick: () => focusNode(n.id) })));
    frag.append(list);
    if (VIEWER) {
      if (e.label) frag.append(el("div", { class: "field", style: "margin-top:10px" }, el("label", { text: "Подпись" }), el("div", { text: e.label })));
    } else {
      const inp = el("input", { type: "text", value: e.label, placeholder: "например: брат, работает в, телефон из базы…" });
      inp.addEventListener("change", () => { snapshot(); e.label = inp.value.trim(); edgesDS.update(visEdge(e)); changed(); });
      frag.append(el("div", { style: "margin-top:10px" }, field("Подпись связи", inp)));
      frag.append(el("div", { class: "btns" }, el("button", { class: "danger", text: "Удалить связь", onclick: () => { snapshot(); deleteEdge(e.id); changed(); select([]); } })));
    }
    return frag;
  }

  // ------------------------------------------------------------------ linking mode
  function startLink(id) { linkFrom = id; $("linkbar").classList.remove("hidden"); }
  function stopLink() { linkFrom = null; $("linkbar").classList.add("hidden"); }
  async function finishLink(to) {
    const from = linkFrom; stopLink();
    if (!from || from === to) return;
    const label = await promptBox("Подпись связи", "", "например: брат, коллега, владелец (можно пусто)");
    if (label === null) return;
    snapshot(); addEdge(from, to, label); changed(); select([from]);
  }

  // ------------------------------------------------------------------ legend & search
  function updateLegend() {
    const box = $("legend");
    const counts = {};
    for (const n of nodes.values()) counts[n.type] = (counts[n.type] || 0) + 1;
    box.replaceChildren();
    const keys = Object.keys(TYPES).filter((k) => counts[k]);
    if (!keys.length) return box.append(el("div", { class: "empty-l", text: "пока пусто" }));
    for (const k of keys) {
      const cb = el("input", { type: "checkbox", checked: !hiddenTypes.has(k), onchange: (e) => {
        if (e.target.checked) hiddenTypes.delete(k); else hiddenTypes.add(k);
        nodesDS.update([...nodes.values()].filter((n) => n.type === k).map((n) => ({ id: n.id, hidden: !e.target.checked })));
      } });
      box.append(el("label", {}, cb, iconImg(k), el("span", { text: TYPES[k].label }), el("span", { class: "cnt", text: counts[k] })));
    }
  }

  let searchHits = [], searchIdx = 0, lastQuery = "";
  function runSearch(next) {
    const q = $("search").value.trim().toLowerCase();
    if (!q) { searchHits = []; return; }
    if (q !== lastQuery) {
      lastQuery = q; searchIdx = 0;
      searchHits = [...nodes.values()].filter((n) => n.value.toLowerCase().includes(q) ||
        Object.values(n.props || {}).some((v) => String(v).toLowerCase().includes(q)) || (n.notes || "").toLowerCase().includes(q)).map((n) => n.id);
    } else if (next) searchIdx = (searchIdx + 1) % Math.max(1, searchHits.length);
    if (!searchHits.length) return setStatus("Ничего не найдено");
    setStatus("Найдено: " + searchHits.length + (searchHits.length > 1 ? " (Enter — следующий)" : ""));
    focusNode(searchHits[searchIdx]);
  }

  // ------------------------------------------------------------------ small UI helpers
  function toast(msg, err) {
    const t = el("div", { class: "toast" + (err ? " err" : ""), text: msg });
    $("toasts").append(t);
    setTimeout(() => t.remove(), err ? 7000 : 4000);
  }
  function setStatus(s) { $("status-msg").textContent = s || ""; }
  function updateCounts() { $("status-counts").textContent = "Узлов: " + nodes.size + " · Связей: " + edges.size + (VIEWER ? " · режим просмотра" : ""); }

  function modal(title, body, okText) {
    return new Promise((res) => {
      $("modal-title").textContent = title;
      $("modal-body").replaceChildren(body);
      $("modal-ok").textContent = okText || "OK";
      $("modal").classList.remove("hidden");
      const done = (v) => { $("modal").classList.add("hidden"); $("modal-ok").onclick = $("modal-cancel").onclick = null; document.removeEventListener("keydown", onKey, true); res(v); };
      const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); done(false); } if (e.key === "Enter" && e.target.tagName !== "TEXTAREA") { e.preventDefault(); done(true); } };
      document.addEventListener("keydown", onKey, true);
      $("modal-ok").onclick = () => done(true);
      $("modal-cancel").onclick = () => done(false);
      const f = body.querySelector && body.querySelector("input,select");
      if (f) setTimeout(() => f.focus(), 30);
    });
  }
  async function promptBox(title, value, placeholder) {
    const inp = el("input", { type: "text", value: value || "", placeholder: placeholder || "" });
    return (await modal(title, inp)) ? inp.value.trim() : null;
  }
  async function confirmBox(text) { return await modal("Подтверждение", el("div", { text, style: "margin-bottom:12px" })); }

  async function newEntityAt(pos) {
    const wrap = el("div");
    const inp = el("input", { type: "text", placeholder: "значение: телефон, email, ФИО, ссылка…" });
    const sel = el("select", {}, el("option", { value: "", text: "Тип: определить автоматически" }));
    for (const [k, m] of Object.entries(TYPES)) sel.append(el("option", { value: k, text: m.label }));
    wrap.append(inp, sel);
    if (!(await modal("Новый узел", wrap, "Добавить")) || !inp.value.trim()) return;
    const d = Core.detect(inp.value.trim());
    const type = sel.value || d.type;
    snapshot();
    const id = addNode({ id: sel.value ? type + ":" + d.value.toLowerCase() : d.id, type, value: d.value, props: d.kind ? { "Вид": d.kind } : {} }, pos);
    changed(); select([id]);
  }

  // ------------------------------------------------------------------ init
  function initNetwork() {
    nodesDS = new vis.DataSet();
    edgesDS = new vis.DataSet();
    network = new vis.Network($("net"), { nodes: nodesDS, edges: edgesDS }, {
      autoResize: true,
      nodes: {
        shape: "image", size: 18,
        font: { color: "#cfeff5", size: 12, face: "Segoe UI, system-ui, sans-serif", strokeWidth: 4, strokeColor: "#05080c" },
        shapeProperties: { useBorderWithImage: false, interpolation: true },
        chosen: { node: (values) => { values.size *= 1.2; values.shadowSize = 28; values.shadowColor = "#22d3ee"; },
          label: (values) => { values.color = "#ffffff"; values.mod = "bold"; } },
      },
      edges: {
        color: { color: "rgba(34,211,238,0.38)", highlight: "#67e8f9", hover: "#22d3ee" }, width: 1.2, selectionWidth: 2,
        shadow: { enabled: true, color: "rgba(34,211,238,0.35)", size: 6, x: 0, y: 0 },
        font: { color: "#7fb3bf", size: 10, strokeWidth: 3, strokeColor: "#05080c", align: "middle" },
        smooth: { enabled: true, type: "continuous", roundness: 0.3 },
        arrows: { to: { enabled: false } },
      },
      physics: PHYSICS,
      layout: { improvedLayout: false, randomSeed: 7 },  // improvedLayout is O(n²): freezes phones on big graphs
      interaction: { hover: true, multiselect: true, tooltipDelay: 250, navigationButtons: false, keyboard: false },
    });
    network.on("stabilizationIterationsDone", () => { network.setOptions({ physics: { enabled: false } }); network.fit({ animation: { duration: 300 } }); changed(); });
    // never keep the camera pinned to a focused node: panning/zooming must always be free
    network.on("dragStart", () => network.releaseNode());
    network.on("zoom", () => network.releaseNode());
    network.on("dragEnd", (p) => { if (p.nodes.length) changed(); });
    network.on("click", (p) => {
      if (linkFrom) { if (p.nodes.length) finishLink(p.nodes[0]); else stopLink(); return; }
      if (p.nodes.length) { selectedNodes = network.getSelectedNodes(); selectedEdge = null; }
      else if (p.edges.length) { selectedNodes = []; selectedEdge = p.edges[0]; }
      else { selectedNodes = []; selectedEdge = null; }
      showDetails();
      if (isMobile()) { if (p.nodes.length || p.edges.length) openSheet("right"); else closeSheets(); }
    });
    network.on("doubleClick", (p) => {
      if (VIEWER) return;
      if (!p.nodes.length && !p.edges.length) newEntityAt(p.pointer.canvas);
    });
  }

  function initUI() {
    if (VIEWER) document.body.classList.add("viewer");
    const typeSel = $("quick-type");
    for (const [k, m] of Object.entries(TYPES)) typeSel.append(el("option", { value: k, text: m.label }));

    $("quick").addEventListener("input", () => { clearTimeout(previewTimer); previewTimer = setTimeout(updatePreview, 250); });
    $("quick").addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); quickAdd(); } });
    typeSel.addEventListener("change", updatePreview);
    $("btn-add").onclick = quickAdd;

    $("btn-import").onclick = $("btn-import2").onclick = $("btn-import3").onclick = $("tab-import").onclick = () => { closeSheets(); $("file-import").click(); };
    $("file-import").onchange = (e) => { importFiles([...e.target.files]); e.target.value = ""; };
    $("btn-open").onclick = () => $("file-open").click();
    $("file-open").onchange = (e) => { importFiles([...e.target.files]); e.target.value = ""; };
    $("btn-new").onclick = newGraph;
    initMobile();
    async function newGraph() {
      if (nodes.size && !(await confirmBox("Начать новый граф? Несохранённые изменения пропадут (их можно вернуть через Ctrl+Z)."))) return;
      snapshot(); const keep = undoStack.slice(); loadProject({ nodes: [], edges: [], title: "Новый граф" }); undoStack.push(...keep);
    }
    window.__ppdNewGraph = newGraph;
    $("btn-save").onclick = () => doExport("project");
    $("btn-export").onclick = (e) => { e.stopPropagation(); $("export-menu").classList.toggle("open"); };
    document.addEventListener("click", () => $("export-menu").classList.remove("open"));
    for (const b of $("export-menu").querySelectorAll("button")) b.onclick = () => doExport(b.dataset.fmt);
    $("btn-png-viewer").onclick = () => saveOutput(pngOutput());
    if (!canShareLink()) for (const b of document.querySelectorAll('[data-fmt="link"]')) b.remove();
    $("btn-layout").onclick = relayout;
    $("btn-hier").onclick = hierLayout;
    $("btn-fit").onclick = () => network.fit({ animation: { duration: 300 } });
    $("btn-undo").onclick = undo;
    $("btn-link-cancel").onclick = stopLink;
    $("title").addEventListener("change", () => changed());
    $("search").addEventListener("keydown", (e) => { if (e.key === "Enter") runSearch(true); });
    $("search").addEventListener("input", () => { lastQuery = ""; if ($("search").value.trim().length >= 2) runSearch(false); else setStatus(""); });

    // drag & drop files
    const center = $("center");
    let dragDepth = 0;
    center.addEventListener("dragenter", (e) => { if (VIEWER) return; e.preventDefault(); dragDepth++; $("drop").classList.remove("hidden"); });
    center.addEventListener("dragover", (e) => { if (!VIEWER) e.preventDefault(); });
    center.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; $("drop").classList.add("hidden"); } });
    center.addEventListener("drop", (e) => { e.preventDefault(); dragDepth = 0; $("drop").classList.add("hidden"); importFiles([...e.dataTransfer.files]); });

    document.addEventListener("keydown", (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
      if (e.key === "Escape") { stopLink(); $("export-menu").classList.remove("open"); closeMenu(); closeSheets(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") { e.preventDefault(); $("search").focus(); }
      if (VIEWER) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); doExport("project"); }
      if (typing) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); }
      if (e.key === "Delete" || e.key === "Backspace") {
        if (selectedNodes.length) { snapshot(); deleteNodes(selectedNodes); changed(); select([]); }
        else if (selectedEdge) { snapshot(); deleteEdge(selectedEdge); changed(); select([]); }
      }
    });
  }

  // ------------------------------------------------------------------ mobile sheets & menu
  function openSheet(which) {
    document.body.classList.remove("sheet-left", "sheet-right");
    document.body.classList.add("sheet-" + which);
    for (const b of document.querySelectorAll(".tabbar [data-sheet]")) b.classList.toggle("on", b.dataset.sheet === which);
    // keep the selected node visible above the sheet
    if (which === "right" && selectedNodes.length === 1 && network) {
      const h = $("center").clientHeight;
      network.focus(selectedNodes[0], { scale: Math.max(network.getScale(), 0.9), offset: { x: 0, y: -h * 0.3 }, animation: { duration: 350 }, locked: false });
    }
  }
  function closeSheets() {
    document.body.classList.remove("sheet-left", "sheet-right");
    for (const b of document.querySelectorAll(".tabbar [data-sheet]")) b.classList.remove("on");
  }
  function closeMenu() { $("menu-sheet").classList.add("hidden"); }
  function initMobile() {
    for (const b of document.querySelectorAll(".tabbar [data-sheet]")) {
      b.onclick = () => (document.body.classList.contains("sheet-" + b.dataset.sheet) ? closeSheets() : openSheet(b.dataset.sheet));
    }
    for (const b of document.querySelectorAll(".sheet-close")) b.onclick = closeSheets;
    $("tab-fit").onclick = () => { closeSheets(); network.fit({ animation: { duration: 300 } }); };
    $("btn-menu").onclick = () => { closeSheets(); $("menu-sheet").classList.remove("hidden"); };
    $("menu-close").onclick = closeMenu;
    $("menu-sheet").addEventListener("click", (e) => { if (e.target === $("menu-sheet")) closeMenu(); });
    const acts = {
      new: () => window.__ppdNewGraph(), open: () => $("file-open").click(), save: () => doExport("project"), undo,
      "add-node": () => { const v = network.getViewPosition(); newEntityAt(v); }, layout: relayout, hier: hierLayout,
    };
    for (const b of $("menu-sheet").querySelectorAll("[data-act]")) b.onclick = () => { closeMenu(); acts[b.dataset.act](); };
    for (const b of $("menu-sheet").querySelectorAll("[data-fmt]")) b.onclick = () => (b.dataset.fmt === "png" && VIEWER ? (closeMenu(), saveOutput(pngOutput())) : doExport(b.dataset.fmt));
    // swipe a sheet down to close it
    for (const sheet of [$("sheet-left"), $("sheet-right")]) {
      let y0 = null;
      sheet.addEventListener("touchstart", (e) => { y0 = sheet.scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
      sheet.addEventListener("touchend", (e) => { if (y0 != null && e.changedTouches[0].clientY - y0 > 70) closeSheets(); y0 = null; }, { passive: true });
    }
    window.addEventListener("resize", () => { if (!isMobile()) closeSheets(); });
    const setPh = () => { $("search").placeholder = isMobile() ? "Поиск" : "Поиск по графу (Ctrl+F)"; };
    setPh(); window.matchMedia("(max-width: 820px)").addEventListener("change", setPh);
  }

  // ------------------------------------------------------------------ splash
  // The bar follows real start-up steps, but never runs faster than the animation (min ~2.6 s, tap to skip).
  const SPLASH_MIN = 2600;
  let splashReal = 0, splashLabel = "Initializing modules...", splashTimer = null, splashSkip = false;
  function splashStep(pct, label) { splashReal = Math.max(splashReal, pct); if (label) splashLabel = label; }
  function splashTick() {
    const sp = $("splash");
    if (!sp) return;
    const t = (performance.now() - T0) / SPLASH_MIN;
    const shown = splashSkip ? 100 : Math.min(splashReal, Math.round(100 * Math.min(1, 1 - Math.pow(1 - t, 2))));
    $("sp-bar").style.width = shown + "%";
    $("sp-pct").textContent = shown + "%";
    $("sp-step").textContent = shown >= 100 ? "Ready" : splashLabel;
  }
  function splashCounters() {
    const sources = [...nodes.values()].filter((n) => n.type === "file").length;
    const target = { entities: nodes.size, links: edges.size, sources, types: Object.keys(TYPES).length };
    const t1 = performance.now();
    const run = () => {
      const k = Math.min(1, (performance.now() - t1) / 1300), e = 1 - Math.pow(1 - k, 3);
      document.querySelectorAll("#splash [data-count]").forEach((b) => { b.textContent = Math.round(target[b.dataset.count] * e).toLocaleString("ru-RU"); });
      if (k < 1 && $("splash")) requestAnimationFrame(run);
    };
    setTimeout(run, 700);
  }
  function startSplash() {
    const sp = $("splash");
    if (!sp) return;
    sp.classList.add("ok");  // scripts run: never show the "could not start" hint
    sp.addEventListener("click", () => { splashSkip = true; });
    splashTimer = setInterval(splashTick, 50);
  }
  function hideSplash() {
    const sp = $("splash");
    if (!sp) return;
    splashStep(100, "Ready");
    const done = () => {
      splashTick();
      if (!splashSkip && performance.now() - T0 < SPLASH_MIN + 250) return setTimeout(done, 60);
      clearInterval(splashTimer);
      setTimeout(() => { sp.classList.add("gone"); setTimeout(() => sp.remove(), 800); }, splashSkip ? 0 : 250);
    };
    done();
  }

  function registerServiceWorker() {
    if (VIEWER || !("serviceWorker" in navigator) || !/^https?:$/.test(location.protocol) || isDesktop()) return;
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  async function main() {
    startSplash();
    splashStep(25, "Loading graph engine...");
    TYPES = Core.ENTITY_TYPES;
    initNetwork();
    splashStep(45, "Loading entity modules...");
    initUI();
    splashStep(65, "Restoring investigation...");
    if (VIEWER && window.PPD_DATA) {
      loadProject(window.PPD_DATA);
      document.title = (window.PPD_DATA.title || "Граф");
    } else if (VIEWER) {
      try { await loadShared(); }
      catch (e) {
        console.error(e);
        const box = document.querySelector("#empty .empty-box");
        const ios = /OS (\d+)_(\d+)/.exec(navigator.userAgent);
        const where = (ios ? "iOS " + ios[1] + "." + ios[2] : navigator.platform || "") + (/Telegram/i.test(navigator.userAgent) ? " · Telegram" : "");
        if (box) box.replaceChildren(el("h2", { text: "Не удалось открыть граф" }), el("p", { text: "Причина: " + (e && e.message || e) }),
          el("p", { class: "hint", text: "Устройство: " + where + ". Если не помогает — откройте ссылку в Safari или Chrome." }));
        changed(true);
      }
    } else {
      let restored = false;
      try {
        const saved = JSON.parse(localStorage.getItem("ppdgraph.autosave") || "null");
        if (saved && saved.nodes && saved.nodes.length) { loadProject(saved); restored = true; toast("Восстановлен прошлый граф (автосохранение)"); }
      } catch (e) { /* ignore */ }
      if (!restored) changed(true);
    }
    splashStep(85, "Linking entities...");
    showDetails();
    updateCounts();
    splashCounters();
    hideSplash();
    registerServiceWorker();
  }

  // expose a tiny hook for automated tests
  window.PPDGraph = { get nodes() { return nodes; }, get network() { return network; }, get edges() { return edges; }, serialize, select, importFiles, doExport };
  main();
})();
