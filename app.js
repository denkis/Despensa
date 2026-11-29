// Alacena: lógica de la interfaz.
import {
  GROUPS, CATS, UNITS, catById, unitById, stepOf, $, h, fmt, norm, normCode, daysUntil,
  status, idealOf, suggest, needsBuy, expiring,
} from "./js/util.js";
import * as data from "./js/data.js";
import { lookupBarcode } from "./js/lookup.js";
import { Scanner } from "./js/scanner.js";

// ---------- estado ----------
const products = new Map();
let loaded = false;
let role = null; // 'editor' | 'viewer'
let session = null;
const ui = { tab: lsGet("alacena.tab") === "buy" ? "buy" : "inv", filter: "all", q: "", mode: "add" };
const canEdit = () => role === "editor";

function lsGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch {} }

// ---------- aviso breve ----------
let toastTimer = 0;
function toast(msg, action) {
  const host = $("#toast-host");
  host.replaceChildren();
  const t = h("div", { class: "toast", role: "status" }, h("span", null, msg));
  if (action) t.append(h("button", { type: "button", onclick: () => { host.replaceChildren(); action.run(); } }, action.label));
  host.append(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => host.replaceChildren(), action ? 6000 : 3200);
}
function errorText(e) {
  if (!e) return "Error desconocido.";
  if (e.code === "23505") return "Ya existe un producto con ese código de barras.";
  if (["42703", "PGRST204"].includes(e.code)) return "Falta actualizar la base de datos (supabase/migrations/002_lista_compras.sql).";
  if (e.code === "42501" || /row-level security/i.test(e.message || "")) return "No tienes permiso para editar.";
  if (!navigator.onLine) return "Sin internet. Inténtalo de nuevo cuando vuelva la conexión.";
  return "No se pudo guardar. Inténtalo otra vez.";
}

// ---------- conexión ----------
let syncState = "connecting";
function setSync(s) {
  syncState = s;
  $("#sync").dataset.s = s;
  $("#sync-t").textContent = s === "live" ? "En vivo" : s === "off" ? "Sin conexión" : "Conectando";
}

// ---------- datos ----------
let refreshTimer = 0, refreshing = false, refreshAgain = false;
async function refresh() {
  if (refreshing) { refreshAgain = true; return; }
  refreshing = true;
  try {
    const [list, ex] = await Promise.all([data.listProducts(), data.listExtras().catch(() => null)]);
    products.clear();
    list.forEach(p => products.set(p.id, p));
    extrasOk = ex !== null;
    extras = ex || [];
    loaded = true;
    if (syncState === "off") setSync("live");
  } catch (e) {
    setSync("off");
    loaded = true;
  } finally {
    refreshing = false;
    renderAll();
    if (refreshAgain) { refreshAgain = false; refresh(); }
  }
}
const scheduleRefresh = () => { clearTimeout(refreshTimer); refreshTimer = setTimeout(refresh, 250); };

async function adjust(id, delta) {
  const p = products.get(id);
  if (!p) return null;
  const from = p.qty;
  const to = Math.max(0, Math.round((from + delta) * 100) / 100);
  p.qty = to; // se ve de inmediato; el servidor confirma enseguida
  renderAll();
  try {
    const real = await data.adjustQty(id, delta);
    p.qty = real;
    renderAll();
    return { from, to: real };
  } catch (e) {
    toast(errorText(e));
    refresh();
    return null;
  }
}

// ---------- inventario ----------
function visibleProducts() {
  const q = norm(ui.q).trim();
  const qc = normCode(ui.q);
  let arr = [...products.values()];
  if (ui.filter === "buy") arr = arr.filter(needsBuy);
  else if (ui.filter === "exp") arr = arr.filter(expiring);
  else if (ui.filter !== "all") arr = arr.filter(p => catById(p.cat).g === ui.filter);
  if (q) arr = arr.filter(p => norm(p.name + " " + p.brand + " " + catById(p.cat).name + " " + p.loc).includes(q) || (qc.length > 3 && normCode(p.barcode) === qc));
  return arr;
}
function renderChips() {
  const all = [...products.values()];
  const nBuy = all.filter(needsBuy).length, nExp = all.filter(expiring).length;
  const mk = (id, label, n, cls) => h("button", { class: "chip " + (cls || ""), type: "button", "aria-pressed": String(ui.filter === id), onclick: () => { ui.filter = id; renderChips(); renderList(); } }, label, n != null ? h("b", null, n) : null);
  $("#chips").replaceChildren(...[
    mk("all", "Todo", all.length),
    nBuy ? mk("buy", "Por reponer", nBuy, "alert") : null,
    nExp ? mk("exp", "Por vencer", nExp) : null,
    ...GROUPS.map(g => mk(g.id, g.name, all.filter(p => catById(p.cat).g === g.id).length))
  ].filter(Boolean));
}
function itemRow(p) {
  const st = status(p), u = unitById(p.unit), d = daysUntil(p.expiry);
  const ideal = idealOf(p);
  const fill = Math.max(0, Math.min(1, p.qty / ideal)) * 100;
  const tick = Math.max(0, Math.min(1, p.min / ideal)) * 100;
  const meta = [p.brand, catById(p.cat).name, p.loc].filter(Boolean).join(" · ");
  const pills = [];
  if (st === "out") pills.push(h("span", { class: "pill out" }, "Agotado"));
  else if (st === "low") pills.push(h("span", { class: "pill low" }, "Bajo mínimo"));
  if (d != null && d <= 14) pills.push(h("span", { class: "pill exp" + (d < 0 ? " bad" : "") }, d < 0 ? "Vencido" : d === 0 ? "Vence hoy" : "Vence en " + d + (d === 1 ? " día" : " días")));
  const step = stepOf(p), edit = canEdit();
  return h("li", { class: "item", "data-st": st },
    h("button", { class: "item-main", type: "button", disabled: !edit, onclick: () => openForm({ id: p.id }) },
      h("div", { class: "name" }, p.name),
      h("div", { class: "meta" }, pills, meta, p.min > 0 ? " · mín. " + fmt(p.min) : ""),
      p.min > 0 ? h("div", { class: "meter", "aria-hidden": "true" }, h("span", { style: "width:" + fill + "%" }), h("em", { style: "left:" + tick + "%" })) : null
    ),
    edit
      ? h("div", { class: "stepper" },
          h("button", { type: "button", "aria-label": "Quitar de " + p.name, disabled: p.qty <= 0, onclick: () => adjust(p.id, -step) }, "−"),
          h("div", { class: "qty" }, fmt(p.qty), h("small", null, u.short)),
          h("button", { type: "button", "aria-label": "Agregar a " + p.name, onclick: () => adjust(p.id, step) }, "+"))
      : h("div", { class: "qty" }, fmt(p.qty), h("small", null, u.short))
  );
}
function renderList() {
  const host = $("#list");
  if (!loaded) { host.replaceChildren(h("div", { class: "empty" }, "Cargando tu alacena…")); return; }
  if (!products.size) {
    host.replaceChildren(h("div", { class: "empty" },
      h("h2", null, "Tu alacena está vacía"),
      canEdit()
        ? [h("p", null, "Escanea los productos uno por uno. Cada producto nuevo se registra una sola vez; después basta con escanearlo."),
           h("div", { class: "btns" }, h("button", { class: "btn primary", type: "button", onclick: openScan }, "Escanear primer producto"))]
        : h("p", null, "Aún no hay productos. Cuando quien administra la alacena los registre, aparecerán aquí.")));
    return;
  }
  const arr = visibleProducts();
  if (!arr.length) { host.replaceChildren(h("div", { class: "empty" }, "Ningún producto coincide con la búsqueda.")); return; }
  const out = [];
  for (const g of GROUPS) {
    const items = arr.filter(p => catById(p.cat).g === g.id).sort((a, b) => catById(a.cat).name.localeCompare(catById(b.cat).name, "es") || a.name.localeCompare(b.name, "es"));
    if (!items.length) continue;
    out.push(h("div", { class: "group" },
      h("div", { class: "group-h" }, h("span", { class: "dot " + g.id }), g.name, " · ", items.length),
      h("ul", { class: "list" }, items.map(itemRow))));
  }
  host.replaceChildren(...out);
}
function renderBanner() {
  const parts = [];
  if (syncState === "off") parts.push(h("div", { class: "banner" }, "Sin conexión con la base de datos. Lo que ves puede estar desactualizado."));
  $("#banner").replaceChildren(...parts);
}

// ---------- compras ----------
let extras = [];          // cosas sueltas que no están en el inventario
let extrasOk = true;      // false si aún no se ejecutó la actualización de la base de datos
const RECENT_KEY = "alacena.recent";
function loadRecent() {
  try {
    const lim = Date.now() - 48 * 3600e3;
    return JSON.parse(lsGet(RECENT_KEY) || "[]").filter(r => r && r.at > lim).slice(0, 8);
  } catch { return []; }
}
let recent = loadRecent();
const saveRecent = () => lsSet(RECENT_KEY, JSON.stringify(recent.slice(0, 8)));

const onShopList = p => needsBuy(p) || p.onList;
const buyQtyOf = p => (p.buyQty > 0 ? p.buyQty : needsBuy(p) ? suggest(p) : 1);
const buyItems = () => [...products.values()].filter(onShopList).sort((a, b) =>
  (status(a) === "out" ? 0 : 1) - (status(b) === "out" ? 0 : 1) || catById(a.cat).name.localeCompare(catById(b.cat).name, "es") || a.name.localeCompare(b.name, "es"));
const buyCount = () => buyItems().length + extras.length;

// Ventana de confirmación. Devuelve una promesa con true (aceptó) o false (canceló).
function ask({ title, body, ok, danger }) {
  return new Promise(resolve => {
    const d = $("#dialog"), okBtn = $("#dlg-ok"), cancel = $("#dlg-cancel");
    $("#dlg-title").textContent = title;
    $("#dlg-body").replaceChildren(...[].concat(body || []).filter(Boolean));
    okBtn.textContent = ok || "Aceptar";
    okBtn.className = "btn " + (danger ? "danger" : "primary");
    d.hidden = false;
    cancel.focus();
    const done = v => { d.hidden = true; okBtn.onclick = cancel.onclick = d.onclick = null; resolve(v); };
    okBtn.onclick = () => done(true);
    cancel.onclick = () => done(false);
    d.onclick = e => { if (e.target === d) done(false); };
  });
}
function listError(e) {
  const missing = e && (["42703", "42P01", "PGRST204", "PGRST205"].includes(e.code) || /column|relation|schema cache/i.test(e.message || ""));
  toast(missing ? "Falta actualizar la base de datos: ejecuta supabase/migrations/002_lista_compras.sql en Supabase." : errorText(e));
}

function buyRow(p) {
  const n = buyQtyOf(p), u = unitById(p.unit), auto = needsBuy(p), edit = canEdit();
  const meta = auto ? (status(p) === "out" ? "Agotado" : "Tienes " + fmt(p.qty) + " · mínimo " + fmt(p.min)) : "Agregado a mano · tienes " + fmt(p.qty);
  return h("li", { class: "buy-item" + (edit ? "" : " ro") },
    edit ? h("button", { class: "check", type: "button", "aria-label": "Marcar " + p.name + " como comprado", onclick: () => bought(p) }) : null,
    h("div", { style: "min-width:0" },
      h("div", { class: "name" }, p.name),
      h("div", { class: "meta" }, meta),
      edit && p.onList && !auto ? h("button", { class: "link", type: "button", onclick: () => removeFromList(p) }, "Quitar de la lista") : null),
    h("div", { class: "buy-n" }, "+" + fmt(n), h("small", null, u.short)));
}
function extraRow(x) {
  const edit = canEdit();
  return h("li", { class: "buy-item" + (edit ? "" : " ro") },
    edit ? h("button", { class: "check", type: "button", "aria-label": "Marcar " + x.name + " como comprado", onclick: () => boughtExtra(x) }) : null,
    h("div", { style: "min-width:0" }, h("div", { class: "name" }, x.name), h("div", { class: "meta" }, "Fuera del inventario")),
    h("div", { class: "buy-n" }, ""));
}

function renderBuy() {
  const arr = buyItems(), total = arr.length + extras.length, edit = canEdit();
  $("#buy-sub").textContent = total ? total + (total === 1 ? " producto" : " productos") : "";
  $("#buy-copy").hidden = !total;
  $("#buy-add").hidden = !edit;
  const host = $("#buy-list");
  if (!loaded) { host.replaceChildren(h("div", { class: "empty" }, "Cargando…")); return; }
  const out = [];
  if (!total) {
    out.push(h("div", { class: "empty" }, h("h2", null, "Nada por comprar"),
      h("p", null, "Los productos que lleguen a su mínimo aparecen solos." + (edit ? " También puedes armar tu lista a mano con el botón Agregar." : ""))));
  }
  for (const g of GROUPS) {
    const items = arr.filter(p => catById(p.cat).g === g.id);
    if (!items.length) continue;
    out.push(h("div", { class: "group" },
      h("div", { class: "group-h" }, h("span", { class: "dot " + g.id }), g.name),
      h("ul", { class: "list" }, items.map(buyRow))));
  }
  if (extras.length) {
    out.push(h("div", { class: "group" },
      h("div", { class: "group-h" }, h("span", { class: "dot home" }), "Otros"),
      h("ul", { class: "list" }, extras.map(extraRow))));
  }
  if (edit && recent.length) {
    out.push(h("div", { class: "group" },
      h("div", { class: "group-h" }, "Comprado hace poco", h("span", { class: "sub" }, "puedes deshacer")),
      h("ul", { class: "list" }, recent.map(r => h("li", { class: "recent-row" },
        h("div", { style: "min-width:0" }, h("div", { class: "name" }, r.name), h("div", { class: "meta" }, "Se sumó al inventario")),
        h("div", { class: "buy-n" }, "+" + fmt(r.n)),
        h("button", { class: "btn sm", type: "button", onclick: () => undoRecent(r) }, "Deshacer"))))));
  }
  host.replaceChildren(...out);
}

// Marcar como comprado: siempre pide confirmación y permite corregir la cantidad.
async function bought(p) {
  let n = buyQtyOf(p);
  const step = stepOf(p), u = unitById(p.unit);
  const val = h("div", { class: "qty" }, fmt(n), h("small", null, u.short));
  const set = v => { n = Math.max(step, Math.round(v * 100) / 100); val.firstChild.nodeValue = fmt(n); };
  const body = [
    h("p", null, "Se sumará al inventario. Ahora tienes " + fmt(p.qty) + " " + u.short + "."),
    h("div", { class: "stepper center" },
      h("button", { type: "button", "aria-label": "Menos", onclick: () => set(n - step) }, "−"), val,
      h("button", { type: "button", "aria-label": "Más", onclick: () => set(n + step) }, "+")),
  ];
  if (!(await ask({ title: "¿Compraste " + p.name + "?", body, ok: "Sí, sumar" }))) return;
  const r = await adjust(p.id, n);
  if (!r) return;
  if (p.onList) { try { await data.setOnList(p.id, false, 0); p.onList = false; p.buyQty = 0; } catch {} }
  recent.unshift({ id: p.id, name: p.name, n, at: Date.now() });
  recent = recent.slice(0, 8); saveRecent();
  renderAll();
  toast(p.name + ": +" + fmt(n) + " al inventario");
}
async function undoRecent(r) {
  recent = recent.filter(x => x !== r); saveRecent();
  const p = products.get(r.id);
  if (p) {
    const res = await adjust(r.id, -r.n);
    if (res) { try { await data.setOnList(r.id, true, r.n); p.onList = true; p.buyQty = r.n; } catch {} toast(p.name + " volvió a la lista"); }
  } else toast("Ese producto ya no existe en el inventario.");
  renderAll();
}
async function removeFromList(p) {
  if (!(await ask({ title: "¿Quitar " + p.name + " de la lista?", body: h("p", null, "El producto sigue en tu inventario."), ok: "Quitar" }))) return;
  try { await data.setOnList(p.id, false, 0); p.onList = false; p.buyQty = 0; renderAll(); toast("Quitado de la lista"); } catch (e) { listError(e); }
}
async function boughtExtra(x) {
  if (!(await ask({ title: "¿Ya compraste " + x.name + "?", body: h("p", null, "Se quitará de la lista."), ok: "Sí, quitar" }))) return;
  try {
    await data.deleteExtra(x.id);
    extras = extras.filter(e => e.id !== x.id); renderAll();
    toast(x.name + " quitado de la lista", { label: "Deshacer", run: async () => { try { extras.push(await data.addExtra(x.name)); renderAll(); } catch (e) { listError(e); } } });
  } catch (e) { listError(e); }
}

// ---- agregar a mano ----
function renderAddResults() {
  const host = $("#add-results");
  const q = $("#add-q").value.trim(), nq = norm(q);
  const rows = [];
  const cands = [...products.values()].filter(p => !onShopList(p) && (!nq || norm(p.name + " " + p.brand + " " + catById(p.cat).name).includes(nq)))
    .sort((a, b) => a.name.localeCompare(b.name, "es")).slice(0, 40);
  for (const p of cands) {
    rows.push(h("div", { class: "add-row" },
      h("div", { style: "min-width:0" }, h("div", { class: "name" }, p.name), h("div", { class: "meta" }, "Tienes " + fmt(p.qty) + " " + unitById(p.unit).short + " · " + catById(p.cat).name)),
      h("button", { class: "btn sm", type: "button", onclick: () => addToList(p) }, "Agregar")));
  }
  if (q && extrasOk) {
    rows.push(h("div", { class: "add-row new" },
      h("div", { style: "min-width:0" }, h("div", { class: "name" }, "«" + q + "»"), h("div", { class: "meta" }, "Agregar como producto suelto, sin inventario")),
      h("button", { class: "btn sm primary", type: "button", onclick: () => addExtraItem(q) }, "Agregar")));
  }
  if (!rows.length) rows.push(h("div", { class: "add-row" }, h("div", { class: "meta" }, q ? "No hay coincidencias." : "Todos tus productos ya están en la lista.")));
  host.replaceChildren(...rows);
}
async function addToList(p) {
  try {
    await data.setOnList(p.id, true, 1);
    p.onList = true; p.buyQty = 1;
    renderAll(); toast(p.name + " agregado a la lista");
  } catch (e) { listError(e); }
}
async function addExtraItem(name) {
  try {
    extras.push(await data.addExtra(name.slice(0, 80)));
    $("#add-q").value = ""; renderAll(); toast(name + " agregado a la lista");
  } catch (e) { listError(e); }
}
$("#buy-add").onclick = () => { $("#add-q").value = ""; $("#add-sheet").hidden = false; $("#add-sheet").scrollTop = 0; renderAddResults(); };
$("#add-close").onclick = () => { $("#add-sheet").hidden = true; };
$("#add-q").addEventListener("input", renderAddResults);

$("#buy-copy").addEventListener("click", async () => {
  const lines = [
    ...buyItems().map(p => "• " + p.name + " — " + fmt(buyQtyOf(p)) + " " + unitById(p.unit).short),
    ...extras.map(x => "• " + x.name),
  ];
  const text = "Lista de compras\n" + lines.join("\n");
  const box = $("#copybox");
  try { await navigator.clipboard.writeText(text); toast("Lista copiada"); box.hidden = true; }
  catch { box.value = text; box.hidden = false; box.focus(); box.select(); toast("Selecciona el texto y cópialo"); }
});

// ---------- navegación ----------
function renderTabs() {
  $("#view-inv").hidden = ui.tab !== "inv";
  $("#view-buy").hidden = ui.tab !== "buy";
  $("#tab-inv").setAttribute("aria-current", ui.tab === "inv" ? "page" : "false");
  $("#tab-buy").setAttribute("aria-current", ui.tab === "buy" ? "page" : "false");
  const n = buyCount();
  const b = $("#buy-badge"); b.hidden = !n; b.textContent = n;
  $("#fab").hidden = !canEdit();
  document.querySelector(".nav-in").classList.toggle("ro", !canEdit());
}
function renderAll() { renderTabs(); renderBanner(); renderChips(); renderList(); renderBuy(); if (!$("#add-sheet").hidden) renderAddResults(); }
const setTab = t => { ui.tab = t; lsSet("alacena.tab", t); window.scrollTo(0, 0); renderTabs(); };
$("#tab-inv").onclick = () => setTab("inv");
$("#tab-buy").onclick = () => setTab("buy");
$("#q").addEventListener("input", e => { ui.q = e.target.value; renderList(); });

// ---------- formulario de producto ----------
let formState = null;
$("#f-cat").replaceChildren(...GROUPS.map(g => h("optgroup", { label: g.name }, CATS.filter(c => c.g === g.id).map(c => h("option", { value: c.id }, c.name)))));
$("#f-unit").replaceChildren(...UNITS.map(u => h("option", { value: u.id }, u.label)));

// Lo último que elegiste al registrar un producto nuevo: se usa como punto de partida del siguiente.
function lastUsed() {
  try { return JSON.parse(lsGet("alacena.last") || "{}") || {}; } catch { return {}; }
}
const rememberLast = prod => lsSet("alacena.last", JSON.stringify({ cat: prod.cat, unit: prod.unit, loc: prod.loc }));

// Marca sugerida por el código: los primeros 7 dígitos identifican al fabricante, así que si ya tienes
// un producto con el mismo prefijo, lo más probable es que sea de la misma marca.
function brandByPrefix(code) {
  const c = String(code).replace(/\D/g, "");
  if (c.length < 12) return "";
  const pre = c.slice(0, 7), votes = new Map();
  for (const p of products.values()) {
    const b = String(p.barcode || "");
    if (p.brand && b.length >= 12 && b.slice(0, 7) === pre) votes.set(p.brand, (votes.get(p.brand) || 0) + 1);
  }
  let best = "", n = 0;
  for (const [brand, k] of votes) if (k > n) { best = brand; n = k; }
  return best;
}
function fillBrandList() {
  const brands = [...new Set([...products.values()].map(p => p.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
  $("#brands").replaceChildren(...brands.map(b => h("option", { value: b })));
}

// opts: { id } para editar; { barcode, name, brand, cat, qty, onSaved, onCancel, note } para uno nuevo
function openForm(opts) {
  const p = opts.id ? products.get(opts.id) : null;
  formState = { id: opts.id || null, confirmDel: false, onSaved: opts.onSaved, onCancel: opts.onCancel };
  $("#form-title").textContent = p ? "Editar producto" : "Producto nuevo";
  $("#form-note").textContent = opts.note || "";
  $("#f-name").value = p ? p.name : opts.name || "";
  $("#f-brand").value = p ? p.brand : opts.brand || "";
  $("#f-code").value = p ? p.barcode : opts.barcode || "";
  const last = p ? {} : lastUsed();
  fillBrandList();
  $("#f-cat").value = p ? p.cat : opts.cat || (CATS.some(c => c.id === last.cat) ? last.cat : "despensa");
  $("#f-unit").value = p ? p.unit : UNITS.some(u => u.id === last.unit) ? last.unit : "un";
  $("#f-qty").value = p ? p.qty : opts.qty != null ? opts.qty : 1;
  $("#f-min").value = p ? p.min : 1;
  $("#f-ideal").value = p && p.ideal ? p.ideal : "";
  $("#f-loc").value = p ? p.loc : last.loc != null ? last.loc : "Alacena";
  $("#f-exp").value = p ? p.expiry : "";
  $("#more").open = !!p;
  $("#f-del").hidden = !p;
  $("#f-del").textContent = "Eliminar producto";
  $("#form-sheet").hidden = false;
  $("#form-sheet").scrollTop = 0;
  if (!p) setTimeout(() => { const n = $("#f-name"); n.focus(); if (n.value) n.select(); }, 60);
}
function closeForm(cancelled) {
  const st = formState;
  $("#form-sheet").hidden = true;
  formState = null;
  if (cancelled && st && st.onCancel) st.onCancel();
}
$("#form-close").onclick = () => closeForm(true);
$("#form").addEventListener("submit", async e => {
  e.preventDefault();
  const num = (sel, d) => { const v = parseFloat(String($(sel).value).replace(",", ".")); return Number.isFinite(v) && v >= 0 ? v : d; };
  const prod = {
    name: $("#f-name").value.trim(),
    brand: $("#f-brand").value.trim(),
    barcode: $("#f-code").value.replace(/\D/g, ""),
    cat: $("#f-cat").value,
    unit: $("#f-unit").value,
    qty: num("#f-qty", 0), min: num("#f-min", 0), ideal: num("#f-ideal", 0),
    loc: $("#f-loc").value.trim(),
    expiry: $("#f-exp").value || "",
  };
  if (!prod.name) return;
  const btn = $("#f-save"); btn.disabled = true;
  try {
    const saved = formState.id ? await data.updateProduct(formState.id, prod) : await data.createProduct(prod);
    products.set(saved.id, saved);
    const cb = formState.onSaved, wasNew = !formState.id;
    if (wasNew) rememberLast(prod);
    closeForm(false);
    renderAll();
    if (cb) cb(saved); else toast(wasNew ? "Producto agregado" : "Cambios guardados");
  } catch (err) {
    toast(errorText(err));
  } finally { btn.disabled = false; }
});
$("#f-del").onclick = async () => {
  if (!formState.confirmDel) { formState.confirmDel = true; $("#f-del").textContent = "Toca otra vez para eliminar"; return; }
  try {
    await data.deleteProduct(formState.id);
    products.delete(formState.id);
    closeForm(false); renderAll(); toast("Producto eliminado");
  } catch (err) { toast(errorText(err)); }
};

// ---------- escáner ----------
let scanner = null;
let lastCode = "", lastAt = 0, scanBusy = false;
let scanSession = [];

function beep() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = beep.ctx || (beep.ctx = new Ctx());
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "sine"; o.frequency.value = 1100; g.gain.value = 0.08;
    o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.09);
  } catch {}
}
const camMsg = (t, err) => { const m = $("#cam-msg"); m.textContent = t; m.style.color = err ? "#ffb4ab" : ""; };

async function openScan() {
  if (!canEdit()) return;
  $("#scan").hidden = false;
  $("#scan-result").replaceChildren();
  $("#manual-code").value = "";
  lastCode = ""; scanBusy = false;
  camMsg("Abriendo cámara…");
  scanner = new Scanner($("#cam"), onCode);
  try {
    await scanner.start();
    camMsg("Apunta al código de barras");
    $("#torch").hidden = !scanner.canTorch;
  } catch (e) {
    const denied = e && (e.name === "NotAllowedError" || e.name === "SecurityError");
    camMsg(denied
      ? "No hay permiso para la cámara. Actívalo en los ajustes del navegador y vuelve a abrir, o escribe el código abajo."
      : "No se pudo abrir la cámara. Puedes escribir el código abajo.", true);
  }
}
function closeScan() {
  if (scanner) { scanner.stop(); scanner = null; }
  $("#scan").hidden = true;
  $("#torch").hidden = true;
  renderAll();
}
$("#fab").onclick = openScan;
$("#scan-close").onclick = closeScan;
let torchOn = false;
$("#torch").onclick = async () => { torchOn = !torchOn; if (!(await scanner.setTorch(torchOn))) torchOn = !torchOn; };
function setMode(m) {
  ui.mode = m;
  $("#mode-add").setAttribute("aria-pressed", String(m === "add"));
  $("#mode-use").setAttribute("aria-pressed", String(m === "use"));
}
$("#mode-add").onclick = () => setMode("add");
$("#mode-use").onclick = () => setMode("use");
$("#manual").addEventListener("submit", e => { e.preventDefault(); const c = $("#manual-code").value.trim(); if (c) { $("#manual-code").value = ""; onCode(c, true); } });

async function onCode(raw, manual) {
  const code = String(raw).replace(/\s/g, "");
  const now = Date.now();
  if (scanBusy) return;
  if (!manual && code === lastCode && now - lastAt < 2500) return; // el mismo producto sigue frente a la cámara
  lastCode = code; lastAt = now;
  scanBusy = true;
  if (scanner) scanner.pause();
  beep();
  if (navigator.vibrate) navigator.vibrate(50);
  try {
    const n = normCode(code);
    const found = n ? [...products.values()].find(p => normCode(p.barcode) === n) : null;
    if (found) await knownProduct(found);
    else await newProduct(code);
  } finally {
    scanBusy = false;
    lastAt = Date.now();
    if (scanner) scanner.resume();
  }
}

async function knownProduct(p) {
  const delta = ui.mode === "add" ? 1 : -1;
  if (delta < 0 && p.qty <= 0) { showResult(p, "Ya estaba en 0. No se puede gastar más.", true); return; }
  const r = await adjust(p.id, delta);
  if (r) showResult(p, (delta > 0 ? "Se sumó 1" : "Se gastó 1") + " (" + fmt(r.from) + " → " + fmt(r.to) + ")");
}

function showResult(p, msg, warn) {
  const u = unitById(p.unit), step = stepOf(p);
  const live = () => products.get(p.id) || p;
  const box = h("div", { class: "res" });
  const draw = () => {
    const q = live();
    box.replaceChildren(
      h("div", { class: warn ? "hint" : "ok" }, msg),
      h("div", { class: "res-row" },
        h("div", { style: "min-width:0" }, h("div", { class: "name" }, q.name), h("div", { class: "meta" }, [q.brand, catById(q.cat).name].filter(Boolean).join(" · "))),
        h("div", { class: "stepper" },
          h("button", { type: "button", "aria-label": "Quitar uno", disabled: q.qty <= 0, onclick: async () => { await adjust(q.id, -step); draw(); } }, "−"),
          h("div", { class: "qty" }, fmt(q.qty), h("small", null, u.short)),
          h("button", { type: "button", "aria-label": "Agregar uno", onclick: async () => { await adjust(q.id, step); draw(); } }, "+"))),
      needsBuy(q) ? h("div", { class: "hint" }, "Está en o bajo el mínimo (" + fmt(q.min) + "): quedó en la lista de compras.") : "");
  };
  draw();
  $("#scan-result").replaceChildren(box);
}

async function newProduct(code) {
  camMsg("Código " + code + ": buscando el producto…");
  const info = await lookupBarcode(code);
  camMsg("Apunta al código de barras");
  const hint = (info && info.brand) || brandByPrefix(code);
  await new Promise(resolve => {
    openForm({
      barcode: code,
      name: info ? info.name : "",
      brand: hint,
      cat: info ? info.cat : undefined,
      qty: ui.mode === "add" ? 1 : 0,
      note: info
        ? "Encontrado en " + info.source + ". Revisa el nombre y la categoría."
        : "No encontré este código en las bases abiertas. Escribe el nombre una sola vez; la próxima vez se reconocerá solo." +
          (hint ? " Marca sugerida por el código: " + hint + "." : ""),
      onSaved: p => { showResult(p, "Producto nuevo registrado"); resolve(); },
      onCancel: resolve,
    });
  });
}

// ---------- cuenta ----------
$("#account-btn").onclick = () => {
  $("#acc-email").textContent = (session && session.user && session.user.email) || "";
  $("#acc-role").textContent = canEdit() ? "Editor: puede escanear y cambiar el inventario" : "Solo lectura: puede ver el inventario y la lista de compras";
  $("#account").hidden = false;
};
$("#account-close").onclick = () => { $("#account").hidden = true; };
$("#signout").onclick = async () => { await data.signOut(); $("#account").hidden = true; };

document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  if (!$("#dialog").hidden) $("#dlg-cancel").click();
  else if (!$("#add-sheet").hidden) $("#add-sheet").hidden = true;
  else if (!$("#form-sheet").hidden) closeForm(true);
  else if (!$("#account").hidden) $("#account").hidden = true;
  else if (!$("#scan").hidden) closeScan();
});

// ---------- acceso ----------
function show(which) {
  $("#auth").hidden = which !== "auth";
  $("#setup").hidden = which !== "setup";
  $("#app").hidden = which !== "app";
}
$("#login").addEventListener("submit", async e => {
  e.preventDefault();
  const btn = $("#login-btn"), note = $("#login-note");
  btn.disabled = true; note.classList.remove("err"); note.textContent = "Entrando…";
  const err = await data.signIn($("#email").value.trim(), $("#password").value);
  btn.disabled = false;
  if (err) { note.classList.add("err"); note.textContent = /invalid/i.test(err.message) ? "Correo o contraseña incorrectos." : "No se pudo entrar. Revisa tu conexión."; }
  else note.textContent = "";
});

let unsubscribe = null, started = false;
async function startApp(sess) {
  session = sess;
  show("app");
  setSync("connecting");
  try { role = await data.getRole(sess.user.id); } catch { role = null; }
  if (!role) {
    // La sesión existe pero el usuario no figura como miembro del hogar.
    $("#list").replaceChildren(h("div", { class: "empty" }, h("h2", null, "Sin acceso"), h("p", null, "Tu usuario no está registrado en este hogar. Pide a quien administra la alacena que lo revise.")));
    setSync("off");
    renderTabs();
    return;
  }
  renderAll();
  await refresh();
  if (!started) {
    started = true;
    unsubscribe = data.subscribe(scheduleRefresh, s => { if (s === "SUBSCRIBED") setSync("live"); else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT") setSync("off"); });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
    window.addEventListener("online", refresh);
  }
}
function stopApp() {
  started = false;
  if (unsubscribe) { unsubscribe(); unsubscribe = null; }
  products.clear(); loaded = false; role = null; session = null;
  if (scanner) closeScan();
  show("auth");
}

async function boot() {
  if (!data.configured || !data.sb) { show("setup"); return; }
  data.onAuthChange(s => { if (s && !session) startApp(s); else if (!s && session) stopApp(); });
  const s = await data.getSession();
  if (s && !session) startApp(s); else if (!s && !session) show("auth");
}
boot();

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
