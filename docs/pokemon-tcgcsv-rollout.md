# Pokémon from TCGCSV: rollout

Built 2026-12-08. Every Pokémon card and sealed product comes from our own copy of TCGplayer's data (TCGCSV), so search,
sets, collections, price alerts and the trade analyzer stop spending PokemonPriceTracker (PPT) credits. PPT stays for
graded values and products TCGCSV doesn't list. Code: `web/lib/pokemon-catalog.js` (import, search, reads) and
`web/lib/catalog.js` (the switch-over); deal bot: `pokemon-deal-finder/dealfinder/refresh.py`.

## What was checked before building

- **Card IDs**: TCGplayer product IDs, identical in PPT and TCGCSV. Of 6,000 cards PPT had priced, 5,999 are in TCGCSV
  with the same set, number and language (names identical for 5,996); prices within 10% for 98.5%, median ratio 1.00.
  No member data moves.
- **Played conditions**: Near Mint × the typical discount for the card's price, measured on 2,921 saved PPT cards:

  | Near Mint price | LP | MP | HP | DMG |
  |---|---|---|---|---|
  | under $5 | 89% | 71% | 49% | 49% |
  | $5–50 | 81% | 62% | 41% | 36% |
  | $50–500 | 72% | 51% | 35% | 27% |
  | $500+ | 60% | 43% | 31% | 24% |

  Shown as "est." on the card page; real PPT prices are used instead when a saved PPT answer is under a week old.
- **TCGCSV terms**: no license page; FAQ says permission is implicit and attribution isn't required. Rules followed:
  custom User-Agent, 150 ms between requests, ~1,400 requests a day for Pokémon (limit 10,000), sync after
  `last-updated.txt` moves, each price archive downloaded once.
- **Size**: ~63,700 products in 673 sets; a full import is ~5.5 minutes of requests, spread over the day at 30 sets
  per cron run. Price history ~53,000 rows a day, ~400 days kept (a few GB at most; the VPS has 42 GB free).

## Steps

1. Done 2026-12-08: `pg_trgm` enabled on the live database, `npm run db:push` added `pokemon_product` and
   `pokemon_price_day` (backup taken first; tables empty).
2. Commit and push (website deploys in 7–20 minutes). The cron job starts importing 30 sets a run; Admin → Status shows
   "Pokémon catalog (TCGCSV)" and its progress. The site still reads PPT until step 4.
3. After the first full round (Status shows "last full round …"), load 90 days of history from TCGCSV's archives
   (the file is already built in `pokemon-deal-finder/data/pokemon-backfill.csv.gz`; needs `pip install py7zr` only to
   rebuild it):
   ```
   python deploy/pokemon_price_backfill.py --load-only
   ```
4. Admin → Status → **Pokémon: use the TCGCSV catalog**. Takes effect within a minute; the button flips back.
5. Deploy the deal bot (`deploy/update_vps.sh`): once the switch is on, its background refresh only buys graded values
   (owned slabs daily, other owned or watched cards every 3 days, `refresh.catalog_max_age_hours`). Before the switch it
   behaves as before, so the order of 2 and 5 doesn't matter.

## Follow-ups

- The deal bot could match eBay titles to cards and read raw Near Mint prices from `pokemon_product` (same database)
  instead of PPT; graded comps still need PPT.
- Grade & Flip's raw price comes from the saved PPT answer (up to 3 days old); it could read the catalog's instead.
