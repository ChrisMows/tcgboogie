// The search boxes' stopgaps (Add cards, Pulls, Trade analyzer): no search before 3 letters, and while the member keeps
// typing the same search ("chariz" -> "charizard") the results already shown are narrowed in the browser instead of
// asking the server again. Browser-safe: no server code here.

export const MIN_SEARCH = 3;

const words = (s) => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/[’']/g, "").split(/[^a-z0-9]+/).filter(Boolean);
// The server stops at about 24 Pokémon results: a list this long may have left matches out.
const FULL = 20;

/**
 * The last answer's results that still match the longer search, or null to ask the server. prev: { term, results }.
 * A complete list (shorter than the server's limit) narrows whatever was added. A full one only narrows while the
 * last word is still being typed, and only when enough results are left to be worth showing.
 */
export function narrowResults(prev, term) {
  if (!prev?.results?.length) return null;
  const a = String(prev.term || "").trim().toLowerCase();
  const b = String(term || "").trim().toLowerCase();
  if (!a || b === a || !b.startsWith(a)) return null;
  const want = words(b);
  const full = prev.results.length >= FULL;
  if (full && want.length !== words(a).length) return null;
  const kept = prev.results.filter((p) => {
    const have = words(`${p.name} ${p.setName || ""} ${p.number || ""} ${p.type === "sealed" ? "sealed" : ""} ${p.language === "japanese" ? "japanese jp" : ""}`);
    return want.every((w) => have.some((h) => h.startsWith(w)));
  });
  if (!kept.length || (full && kept.length < 8)) return null;
  return kept;
}
