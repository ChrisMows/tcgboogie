import "server-only";
import { makeTcgcsvGame } from "@/lib/tcgcsv";

// Japanese Pokémon sealed products (booster boxes, packs, decks, collections), priced free from TCGCSV (lib/tcgcsv.js):
// category 85, sealed products only. The price service has Japanese cards but not Japanese sealed, and its sealed
// lookups are English. IDs "pkj-<productId>". 460+ sets, so the import goes 15 sets a cron run, newest first (about a
// day for a full round); a set with no sealed products is looked at weekly. No set pages: Japanese sets aren't listed
// on Sets. Names come as TCGplayer lists them ("Aura Seeker Booster Box"), the set as "Japanese: M7: Aura Seeker".

export const japaneseSealed = makeTcgcsvGame({
  key: "pkj", category: 85, prefix: "pkj-", series: "Pokémon (Japanese)", short: "Japanese",
  setPrefix: "Japanese: ",
  foils: [],
  facts: () => ({}),
  // Searches ask for it by saying Japanese; otherwise its products go where their match puts them (lib/search-rank.js).
  asks: /\b(japanese|japan|jp|jpn)\b/i,
  stop: ["japanese", "japan", "jp", "jpn", "pokemon"],
  sealedOnly: true, language: "japanese", listed: false, perRun: 15, demoGroups: 40,
});
