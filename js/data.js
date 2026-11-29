// Acceso a Supabase: sesión, productos, cambios en vivo.
import { CONFIG } from "../config.js";

export const configured =
  CONFIG.SUPABASE_URL.startsWith("https://") && !CONFIG.SUPABASE_URL.includes("TU-PROYECTO") && !CONFIG.SUPABASE_ANON_KEY.startsWith("TU-");

export const sb = configured && window.supabase
  ? window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } })
  : null;

const toProduct = r => ({
  id: r.id,
  barcode: r.barcode || "",
  name: r.name || "Sin nombre",
  brand: r.brand || "",
  cat: r.cat,
  unit: r.unit,
  qty: Number(r.qty) || 0,
  min: Number(r.min) || 0,
  ideal: Number(r.ideal) || 0,
  loc: r.loc || "",
  expiry: r.expiry || "",
});

const toRow = p => ({
  barcode: p.barcode ? p.barcode : null,
  name: p.name,
  brand: p.brand || "",
  cat: p.cat,
  unit: p.unit,
  qty: p.qty,
  min: p.min,
  ideal: p.ideal || 0,
  loc: p.loc || "",
  expiry: p.expiry ? p.expiry : null,
});

export async function getSession() {
  const { data } = await sb.auth.getSession();
  return data.session || null;
}
export const onAuthChange = fn => sb.auth.onAuthStateChange((_e, session) => fn(session));
export async function signIn(email, password) {
  const { error } = await sb.auth.signInWithPassword({ email, password });
  return error;
}
export const signOut = () => sb.auth.signOut();

// 'editor' (puede escanear y editar) o 'viewer' (solo ve). null si no es miembro.
export async function getRole(userId) {
  const { data, error } = await sb.from("members").select("role").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return data ? data.role : null;
}

export async function listProducts() {
  const { data, error } = await sb.from("products").select("*").order("name").limit(5000);
  if (error) throw error;
  return data.map(toProduct);
}

export async function adjustQty(id, delta) {
  const { data, error } = await sb.rpc("adjust_qty", { p_id: id, p_delta: delta });
  if (error) throw error;
  return Number(data);
}
export async function createProduct(p) {
  const { data, error } = await sb.from("products").insert(toRow(p)).select().single();
  if (error) throw error;
  return toProduct(data);
}
export async function updateProduct(id, p) {
  const { data, error } = await sb.from("products").update(toRow(p)).eq("id", id).select().single();
  if (error) throw error;
  return toProduct(data);
}
export async function deleteProduct(id) {
  const { error } = await sb.from("products").delete().eq("id", id);
  if (error) throw error;
}

// Avisa cuando alguien cambia un producto. Devuelve una función para dejar de escuchar.
export function subscribe(onChange, onState) {
  const ch = sb
    .channel("products-live")
    .on("postgres_changes", { event: "*", schema: "public", table: "products" }, onChange)
    .subscribe(status => onState && onState(status));
  return () => sb.removeChannel(ch);
}
