// Busca el nombre de un producto a partir de su código de barras en las bases
// abiertas Open Food Facts (alimentos), Open Beauty Facts (higiene) y
// Open Products Facts (otros). Son gratuitas y permiten consultas desde el navegador.

const SOURCES = [
  { host: "world.openfoodfacts.org", defaultCat: "despensa" },
  { host: "world.openbeautyfacts.org", defaultCat: "higiene" },
  { host: "world.openproductsfacts.org", defaultCat: "hogar" },
];

// Reglas para adivinar la categoría de la app. Se prueban en orden sobre las etiquetas de
// categoría de la base y sobre el nombre del producto; gana la primera que coincide.
const CAT_RULES = [
  // Limpieza y cuidado personal primero: las bases de alimentos también contienen algunos de estos productos.
  [/dish ?wash|lavaloza|lava ?loza|lavavajilla/, "limpieza-cocina"],
  [/laundry|detergent|detergente|suavizante|fabric-softener|quitamanchas|lavander/, "limpieza-ropa"],
  [/toilet-clean|bathroom-clean|limpia ?ba[ñn]o|wc\b|inodoro|sarro/, "limpieza-bano"],
  [/cleaning|clean(er|ing)|disinfect|bleach|cloro|limpia|desinfect|lavagina|pisos|multiuso|household-products|household-supplies/, "limpieza-pisos"],
  [/diaper|pa[ñn]al|toallitas|pet-food|dog-food|cat-food|alimento para (perro|gato)|mascota|baby-(food|care)|infant/, "bebe-mascotas"],
  [/deodorant|desodorante|antiperspirant|shampoo|champ[uú]|conditioner|acondicionador|soap|jab[oó]n|toothpaste|pasta dental|cepillo|dental|mouthwash|enjuague|razor|afeitar|cosmetic|personal-care|hygiene|higiene|body|skin|lotion|loci[oó]n|perfume|toalla higi[eé]nica|tampon|papel higi[eé]nico|toilet-paper|hair|cabello|beauty/, "higiene"],
  [/medicine|medicament|paracetamol|ibuprofeno|vitamin|first-aid|botiqu[ií]n|curita|alcohol gel|supplement/, "botiquin"],
  [/battery|pilas?\b|bater[ií]a|ampolleta|bombilla|light-bulb|bolsas? de basura|garbage-bag/, "hogar"],
  // Alimentos
  [/frozen|ice-cream|helados|congelad/, "congelados"],
  [/dairies|milks|yogurts|cheeses|butters|creams|eggs|lacteos|refrigerated|charcuter|meats|sausages|leche|yogur|queso|mantequilla/, "lacteos"],
  [/beverages|waters|sodas|juices|wines|beers|coffees|teas|infusions|bebidas|bebida|jugo|agua|cerveza|vino/, "bebidas"],
  [/snacks|biscuits|cookies|chocolates|candies|confectioneries|sweet|cakes|chips|crisps|dulces|galleta|chocolate|papas fritas/, "snacks"],
  [/canned|preserved|sauces|condiments|spreads|oils|vinegars|salsas|conserv|ketchup|mayonnaise|aceite|at[uú]n|salsa/, "conservas"],
];

function guessCat(tags, name, fallback) {
  // Primero las etiquetas de la base (más confiables), después el nombre del producto.
  for (const text of [(tags || []).join(" ").toLowerCase(), String(name || "").toLowerCase()]) {
    if (!text.trim()) continue;
    for (const [re, cat] of CAT_RULES) if (re.test(text)) return cat;
  }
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
        cat: guessCat(j.product.categories_tags, name, s.defaultCat),
        source: s.host.replace("world.", "").replace(".org", ""),
      };
    }
  }
  return null;
}
