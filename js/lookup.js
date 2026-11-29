// Busca el nombre de un producto a partir de su código de barras en las bases
// abiertas Open Food Facts (alimentos), Open Beauty Facts (higiene) y
// Open Products Facts (otros). Son gratuitas y permiten consultas desde el navegador.

const SOURCES = [
  { host: "world.openfoodfacts.org", defaultCat: "despensa" },
  { host: "world.openbeautyfacts.org", defaultCat: "higiene" },
  { host: "world.openproductsfacts.org", defaultCat: "hogar" },
];

// Etiquetas de categoría de Open Food Facts -> categorías de la app (la primera que coincide gana)
const CAT_RULES = [
  [/frozen|ice-cream|helados|congelad/, "congelados"],
  [/dairies|milks|yogurts|cheeses|butters|creams|eggs|lacteos|refrigerated|charcuter|meats|sausages/, "lacteos"],
  [/beverages|waters|sodas|juices|wines|beers|coffees|teas|infusions|bebidas/, "bebidas"],
  [/snacks|biscuits|cookies|chocolates|candies|confectioneries|sweet|cakes|chips|crisps|dulces/, "snacks"],
  [/canned|preserved|sauces|condiments|spreads|oils|vinegars|salsas|conserv|ketchup|mayonnaise/, "conservas"],
];

function guessCat(tags, fallback) {
  const text = (tags || []).join(" ").toLowerCase();
  for (const [re, cat] of CAT_RULES) if (re.test(text)) return cat;
  return fallback;
}

function buildName(p) {
  let name = (p.product_name_es || p.product_name || p.generic_name_es || "").trim();
  const qty = (p.quantity || "").trim();
  if (name && qty && !name.toLowerCase().includes(qty.toLowerCase())) name += " " + qty;
  return name;
}

async function fetchJson(url, ms) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; }
  finally { clearTimeout(t); }
}

// Devuelve { name, brand, cat, source } o null si ninguna base lo conoce.
export async function lookupBarcode(code) {
  const clean = String(code).replace(/\D/g, "");
  if (!clean) return null;
  const fields = "product_name,product_name_es,generic_name_es,brands,quantity,categories_tags";
  for (const s of SOURCES) {
    const j = await fetchJson(`https://${s.host}/api/v2/product/${clean}.json?fields=${fields}`, 6000);
    if (j && j.status === 1 && j.product) {
      const name = buildName(j.product);
      if (!name) continue;
      return {
        name,
        brand: (j.product.brands || "").split(",")[0].trim(),
        cat: guessCat(j.product.categories_tags, s.defaultCat),
        source: s.host.replace("world.", "").replace(".org", ""),
      };
    }
  }
  return null;
}
