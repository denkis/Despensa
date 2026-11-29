// Utilidades y reglas de negocio (categorías, estados, cantidades sugeridas).

export const GROUPS = [
  { id: "food", name: "Alimentación" },
  { id: "clean", name: "Limpieza" },
  { id: "care", name: "Higiene y salud" },
  { id: "home", name: "Hogar y otros" },
];

export const CATS = [
  { id: "despensa", name: "Despensa seca", g: "food" },
  { id: "conservas", name: "Conservas y salsas", g: "food" },
  { id: "lacteos", name: "Lácteos y refrigerados", g: "food" },
  { id: "congelados", name: "Congelados", g: "food" },
  { id: "bebidas", name: "Bebidas", g: "food" },
  { id: "snacks", name: "Snacks y dulces", g: "food" },
  { id: "limpieza-cocina", name: "Limpieza de cocina", g: "clean" },
  { id: "limpieza-bano", name: "Limpieza de baño", g: "clean" },
  { id: "limpieza-ropa", name: "Lavandería", g: "clean" },
  { id: "limpieza-pisos", name: "Pisos y superficies", g: "clean" },
  { id: "higiene", name: "Higiene personal", g: "care" },
  { id: "bebe-mascotas", name: "Bebé y mascotas", g: "care" },
  { id: "botiquin", name: "Botiquín y salud", g: "care" },
  { id: "hogar", name: "Hogar y varios", g: "home" },
];

export const UNITS = [
  { id: "un", label: "unidades", short: "un" },
  { id: "pack", label: "paquetes", short: "paq" },
  { id: "kg", label: "kilos", short: "kg" },
  { id: "L", label: "litros", short: "L" },
];

export const catById = id => CATS.find(c => c.id === id) || CATS[CATS.length - 1];
export const unitById = id => UNITS.find(u => u.id === id) || UNITS[0];
export const stepOf = p => (p.unit === "kg" || p.unit === "L" ? 0.5 : 1);

// ---- DOM ----
export const $ = (s, r = document) => r.querySelector(s);

export function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "value" || k === "checked" || k === "disabled" || k === "hidden") e[k] = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  const add = k => {
    if (k == null || k === false) return;
    if (Array.isArray(k)) k.forEach(add);
    else e.append(k.nodeType ? k : document.createTextNode(String(k)));
  };
  kids.forEach(add);
  return e;
}

// ---- formato y texto ----
export const fmt = n => (Math.round(n * 100) / 100).toString().replace(".", ",");
export const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
// Compara códigos sin ceros a la izquierda (UPC-A de 12 dígitos = EAN-13 con un 0 delante)
export const normCode = c => String(c || "").replace(/\D/g, "").replace(/^0+/, "");

export function daysUntil(s) {
  if (!s) return null;
  const [y, m, d] = s.split("-").map(Number);
  if (!y) return null;
  const t = new Date(); t.setHours(0, 0, 0, 0);
  return Math.round((new Date(y, m - 1, d) - t) / 86400000);
}

// ---- reglas de stock ----
export function status(p) {
  if (!(p.min > 0)) return "none";
  if (p.qty <= 0) return "out";
  if (p.qty <= p.min) return "low";
  return "ok";
}
export const idealOf = p => (p.ideal > p.min ? p.ideal : Math.max(p.min * 3, p.min + 1));
export const suggest = p => Math.max(Math.ceil(idealOf(p) - p.qty), 1);
export const needsBuy = p => status(p) === "out" || status(p) === "low";
export const expiring = p => { const d = daysUntil(p.expiry); return d != null && d <= 14; };
