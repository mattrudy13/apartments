# Apartment tracker — project notes

Tracks availability and pricing for a list of apartment complexes and publishes a
static dashboard to GitHub Pages: https://mattrudy13.github.io/apartments/
See README.md for usage commands.

## Status (2026-10-19)

Working end to end:
- Nine tracked complexes (`complexes.yaml`): Attain at Chic's Beach (`sightmap`, was
  `realpage_craft` until 2026-10-06),
  ReNew Marina Shores (`entrata`), Linkhorn Bay (`rentcafe`), North Beach (`appfolio`), and
  added 2026-10-06: Nexus (`sightmap`), Indigo 19 (`rentcafe`, no prices), North Hill
  (`sightmap`, was `realpage_leasestar` until 2026-10-10), Salt Meadow Bay (`rentcafe`, card
  layout) and Columbus Station (`g5`).
- Weekly launchd job on the Mac scrapes and pushes snapshots (Mon 9:00, plus a 14:00 retry of
  that day's failures, added 2026-10-13); the GitHub Action
  (`.github/workflows/deploy.yml`) tests, builds `site/data/` and deploys Pages.
- Overview page (`site/index.html`) and complex detail page (`site/complex.html?c=<slug>`).
- Effective (net) rent from specials, per-unit listing history, base vs total-per-month
  pricing, data checks ("check data" badge), sortable overview (see sections below).
- Added 2026-10-07: price per sq ft, a shortlist (starred floorplans/units, per browser, with a
  share link), site-wide promo banners (Attain, North Hill) feeding net rent, per-bedroom
  specials, random 5–10 s pauses between Chrome pages, and tap-to-expand details for phones.
  Banners first scraped 2026-10-12 (Attain and North Hill, one each).
- Added 2026-10-19: **90-day lows** per bedroom size (overview) and per floorplan (complex pages),
  and a **Latest move-in** column on the overview (see Design choices). The user's target move is
  early Feb 2027, so they're watching how far ahead complexes list and how prices move.
- Real snapshots: `2026-10-04` (setup day), `2026-10-05` (first scheduled Monday run, 09:00,
  confirmed working unattended), `2026-10-06` (the five new complexes plus Attain re-scraped
  from SightMap, via manual `--only` runs), `2026-10-12` (first scheduled run of all nine; six
  succeeded, see below), `2026-10-13` (manual `--only` refill of Linkhorn Bay and Indigo 19) and
  `2026-10-19` (scheduled; all nine succeeded in ~5.5 min, so the 14:00 retry had nothing to do).
  Next scheduled run: Mon 2026-10-26.
- Added 2026-10-09: weekly email digest (`alerts.py`, run at the end of `scrape_and_push.sh`).
  SMTP is set up in `~/.config/apartments/alerts.env` (Gmail app password); the user sent the
  10-12 digest by hand on 2026-10-13 and it arrived. First scheduled send worked on Mon
  2026-10-19 ("16 new viable, 2 newly viable, 5 price drops"). The 10-12 run itself sent nothing: it pulled the new script mid-run and bash kept executing the
  old copy (see Dev notes). Issue #2 still has viable.yaml/shortlist checks open.
- Added 2026-10-09: **viable units** (`viable.yaml`: 1–2 BR under $1,900/mo). The main page
  (`index.html`) lists only those; the old overview is now `all.html`; complex pages default to
  "Viable only"; the digest reports only viable units. Scraping is unchanged.
- Added 2026-10-10: **lease terms**. SightMap (Attain, Nexus, North Hill) and Entrata (ReNew)
  scrapers store every term's price (`Unit.lease_options`); the build prices each unit at its
  cheapest term of `min_lease_months` (11) or more. North Hill moved to its SightMap (no Chrome).
  Complex pages name their data source. First scheduled run 2026-10-12: worked for the
  SightMap sites; ReNew's first run with terms was 2026-10-19 (see below).
- Cleared by 2026-10-12: the RentCafe sites (Linkhorn Bay, Salt Meadow Bay, Indigo 19) returned
  403 Cloudflare challenges on 10-10 from a new network (Verizon Fios), cause never pinned down.
  They answered 200 to plain HTTP on 10-12 and 10-13 with no changes on our side.
- **2026-10-12 run (Columbus Day):** the Mac was closed on battery, so the job only ran during
  ~45 s dark wakes; it took 2.5 h and in-flight requests timed out (Linkhorn Bay, Indigo 19,
  ReNew went stale). Diagnosed from `pmset -g log` ("DarkWake ... Using BATT"). The user's Mac is
  normally open and on power 8–5 weekdays, so 9:00 stays; the 14:00 retry covers partial days.
  Linkhorn Bay and Indigo 19 were refilled by a manual `--only` run on 10-13.
- **ReNew stale 10-05 to 10-19 (resolved):** 10-13's manual run (~19:30 ET) got a 429 on lease-term
  requests, then the next detail page stuck on Cloudflare. Fixed in code the same day (terms
  fetched after all pages, only for possibly viable units). An accidental `--retry` with the new
  code ~1 h later was challenged on a page load (Douglas) before any term request, so the Mac
  was still flagged then. The scheduled 10-19 run passed every page load (156 s), got terms
  for 5 of the 6 possibly viable units, then a 429 on the 6th stopped term requests as designed;
  the snapshot saved. So the term requests still trip ReNew's rate limit, but no longer cost the
  snapshot. "Fewer ReNew page loads" isn't needed unless page loads get challenged again.

- Added 2026-12-31: **Price trends** page (`trends.html`, see "Price trends" below), and Columbus
  Station's floorplan codes are now its plan names (its site ids change every pull).

Next steps: see ENHANCEMENTS.md.
Daily pulls are a one-liner (`scripts/install_schedule.sh daily`) if wanted.

## Layout

- `scraper/` — `models.py` (normalized schema), `fetch.py` (httpx + Playwright `Browser`,
  parse helpers), one module per platform exposing `scrape(cfg, today)`, `run.py` (CLI,
  writes `data/snapshots/<date>/<slug>.json` and `data/status.json`).
- `build.py` — aggregates snapshots into `site/data/summary.json`, `site/data/<slug>.json` and
  `site/data/viable.json` and `site/data/trends.json` (gitignored; CI regenerates them).
- `viable.yaml` — what counts as a viable unit (see "Viable units" below).
- `site/` — static vanilla JS + Chart.js (cdnjs); `app.js` serves all four pages via `body[data-page]`:
  `viable` (index.html, `renderViable`), `all` (all.html, `renderAll`), `complex` (complex.html),
  `trends` (trends.html, `renderTrends`).
- `tests/` — parser tests against saved pages/JSON in `tests/fixtures/` (`test_parsers.py`),
  build logic (`test_build.py`), the email digest (`test_alerts.py`), specials parsing (`test_specials.py`), banner parsing
  (`test_banners.py`, small hand-trimmed fixtures), the Browser pause (`test_fetch.py`) and the
  retry selection (`test_run.py`), price trends (`test_trends.py`); 123 tests.
  Fixtures are scrubbed of site API keys (GitHub push protection rejected a SightMap page
  with a Mapbox token; don't commit raw embed pages). `pytest.ini` puts the repo
  root on the path (plain `pytest` failed in CI without it).
- `alerts.py` — weekly email digest (see "Email digest" below); `alerts.yaml` holds the site
  URL and shortlist link, `alerts.env.example` the SMTP settings template. Tests in `tests/test_alerts.py`.
- `scripts/` — `scrape_and_push.sh` (pull → scrape → commit/push `data/` → email digest) and
  `install_schedule.sh` (launchd job `com.apartments.scraper`, Mondays 9:00).

## Why scraping runs on the Mac, not GitHub Actions

The original two sites block GitHub-hosted runners (tested 2026-10-05; Linkhorn Bay and
North Beach weren't tested there, and it doesn't matter since all scraping is local):
- Attain returns **403** to GitHub's IPs (works fine from the Mac with plain HTTP).
- ReNew's **Cloudflare challenge never clears** on the runner, even with real Chrome.

Don't try to work around this with proxies; the Mac-based schedule is the chosen design.

## The scheduler uses a separate clone (not this Desktop copy)

macOS privacy protection (TCC) blocks launchd jobs from reading `~/Desktop`
("Operation not permitted"), which covers this repo and its `.venv`.
So the launchd job runs from its own clone with its own venv:

- Clone: `~/Library/Application Support/apartments-scraper` (venv at `.venv/` inside it)
- Plist: `~/Library/LaunchAgents/com.apartments.scraper.plist`
- Log: `~/Library/Logs/apartments-scraper.log`
- Retry job: `com.apartments.scraper.retry` (Mon 14:00, `scrape_and_push.sh --retry`). It
  re-scrapes only complexes whose `status.json` entry failed that same day
  (`run.retry_slugs`), so when launchd fires it late on the next wake it does nothing. It
  re-sends the digest ("updated after retry") only if it recovered a complex (the user's choice:
  next week's baseline would otherwise skip those changes).
- Run now: `launchctl kickstart gui/$(id -u)/com.apartments.scraper`

The script runs `git pull` before every scrape, so changes pushed from this Desktop copy
(e.g. new entries in `complexes.yaml`) are picked up automatically. If `requirements.txt`
changes, reinstall deps in the clone's venv (the scraper launches Google Chrome via
`channel="chrome"`, so a Playwright upgrade doesn't need `playwright install`). Granting `bash` Full Disk Access was rejected
as too broad. The README documents this setup.

## Scraping load

Weekly volume is small (Attain: 3 requests + 1 per unit (~29) for lease terms; ReNew: ~7
Chrome page loads, then 1 in-page term request per possibly viable unit (~10 of ~28), all
5–10 s apart, ~3 min; Linkhorn
Bay: 7 requests; North Beach: 2; Nexus: 3 + ~11; Indigo 19: ~7; North Hill: 3 + ~8;
Salt Meadow Bay: ~7; Columbus Station: ~6 GraphQL POSTs). SightMap term requests are 1–3 s
apart. Only ReNew uses Chrome. To fill in a newly added complex without re-hitting the others, run
`scraper.run --only <slug>` in the scheduler's clone and push (see README).
`fetch.Browser` waits a random 5–10 s before each page load after the first in a session
(`pause=`), so ReNew's detail pages aren't back to back. Attain and North Hill also make one
plain request each for their homepage banner.

## Site quirks

**Attain (RealPage / Vest Craft template + Engrain SightMap)** — plain HTTP, scraper `sightmap`
- Since 2026-10-06 Attain is read from its **SightMap** (embed id `gow32268p2m`, JSON-escaped
  in the page data as `"sightmapEmbedUrl":"https:\/\/sightmap.com\/embed\/gow32268p2m"`).
  SightMap holds the live prices: base rent + total with required fees (~$135/mo). It was
  flat 12-month pricing until ~2026-10-09; now prices vary by term (3–15 mo, quoted at 15).
- Why: the page's embedded Vue `:units` data (the old `realpage_craft` source) was stale or
  wrong. 10 of 26 available units had different prices, and 4705 #104 was filed as a 1BR A3
  at $1,692 when SightMap (and the site's map) shows a 2BR B2.1 at $1,515 base / $1,650
  total. The user spotted it on the site.
- Building IDs differ between sources ("4705-WSH" vs "4705"; Haven Residences buildings are
  "1"/"2"/"3" in SightMap), so `complexes.yaml` sets `unit_history_since: 2026-10-06` for
  Attain. Unit tracking (new/gone/days listed) restarts there; the complex-level price trend
  keeps the older data.
- SightMap lists only plans; sqft/images for plans without units come from the page's
  embedded `:floorplans` data (names match after dropping the `-V`/`-H` suffix), and the
  phone from `:property`.
- `realpage_craft` is kept for other Vest/RealPage sites. Its notes still apply: the
  embedded data uses `floorPlanCode` (match units by code, not name), keeps only
  `unitAvailable: true`, and uses a `12/31/0000` placeholder date. Treat its prices as
  possibly stale; prefer a SightMap embed when the site has one.

**ReNew (Entrata, behind Cloudflare)**
- Configured `url` is the floorplans listing page (`/virginia-beach/renew-marina-shores/conventional/`).
  Each `.fp-card` gives name, beds/baths/sqft, specials, and min/max rent from the
  `.calculate-btn[data-url]` query string (`min_rent`, `max_rent`). Floorplan code = the
  numeric ID in the details URL (e.g. `douglas-690926`).
- **Cards undercount** availability ("Only 1 Unit Available!") compared with the detail
  pages, which list every unit including later move-in dates. The scraper visits each
  available plan's detail page (`.fp-units-table .option-row`, columns mapped from the
  header row) and uses the **detail-page unit count** and lowest unit price.
- **Unit numbers repeat across buildings** (there are three unit 110s, in buildings
  2200/2208/2221). A unit's identity is building + unit number; the UI shows the building.
- No floor data; the UI hides the Floor/Building columns when no unit has them.
- Address/phone come from the `ApartmentComplex` JSON-LD block.

**Linkhorn Bay (Yardi RentCafe)** — headless Chrome (`fetch.Browser`) since 2026-11-02
- All RentCafe sites sit behind Yardi's Cloudflare; it challenged this Mac 2026-10-10 (new network),
  cleared by 10-12 on its own (see Status). On 2026-11-02 all three RentCafe complexes (Linkhorn Bay,
  Indigo 19, Salt Meadow Bay) got 403 challenges on both the 9:00 and 14:00 runs, and curl from the Mac
  got the same. Headless Chrome passed on all three that evening (5–15 s per site), so `rentcafe.scrape`
  now loads the listing and every detail page through one `Browser` (5–10 s pause between pages; the
  parsers didn't change). Watch the next few Mondays: "Stuck on Cloudflare challenge" in the log means
  Chrome stopped passing too.
- `/floorplans` has one `.fp-container` card per plan (code = numeric ID in
  `id="fp-container-602897"`), with "Starting at" price and "N Available". The count
  element has `data-max="6"`, so cards may cap the count; the scraper uses the number
  of unit rows on each plan's page (`/floorplans/the-birch`, `tr.unit-container`).
- Unit rent is a range ("$1,672 to $2,209", varies by lease term/move-in); the lowest is
  stored as the price. Lease term isn't stated, so net rent would assume 12 months.
- Floor comes from amenities ("Second Floor Unit"). Unit numbers like `502S12` are unique,
  so building is left empty.
- JSON-LD `@type` is a list (`["LocalBusiness", "ApartmentComplex"]`);
  `entrata.parse_property` (shared) accepts both forms.
- No specials listed when added (2026-10-04); only a generic "special offers valid for
  new residents" disclaimer.

**North Beach (AppFolio listings on a Duda site)** — plain HTTP
- The floor-plans page is static marketing text. Real data: the availability page's
  widget calls `/rts/collections/public/<siteAlias>/runtime/collection/appfolio-listings/query-data`;
  `siteAlias` (`d12fed8f`) is in the page HTML, so the scraper derives the endpoint.
- The collection holds the whole management company's account (Pembroke: 88 listings,
  6 properties); filter to this site by `portfolio_url`. Paged (`page.totalPages`).
- Each listing is a unit; floorplans are grouped by `unit_template_name`, so renovated
  and unrenovated versions ("Shore" vs "Shore (Renovated)") are separate plans. Only
  plans with listings appear (no unavailable plans).
- Unit numbers repeat across buildings (`#204` in several street addresses); building =
  street address, so the building + unit key keeps them distinct.
- No specials; fees in `fee_values` are optional pet fees only.

**Nexus (Greystar site + Engrain SightMap)** — plain HTTP
- `/floorplans/` embeds `sightmap.com/embed/<id>`; that embed page names the data URL
  `sightmap.com/app/api/v1/<asset>/sightmaps/<n>` (public JSON; httpx handles its compression).
- Units have base `price`, `total_price` (list; includes required monthly fees),
  `display_lease_term` ("14 Months"), `available_on`, `building`, `specials_description`.
- Floor plan `name` is a JSON string (`{"name":"A1","provider_id":...}`); a `TEMP` placeholder
  plan is skipped. SightMap has no plan sqft, so plans without units take sqft from the page
  cards ("A0 / 1 bed / 1 bath / 563 sq. ft.").
- JSON-LD is wrapped in `@graph`; `entrata.parse_property` handles that.

**Indigo 19 (RentCafe, Greystar)** — plain HTTP, **no prices**
- Cards say "Call for Details" with no plan link; plan pages still exist at
  `/floorplans/<name-slug>` and list units as "Rent: Call" with no dates. The SecureCafe
  leasing site returns 403 to plain requests. Tracked for units/availability; price None,
  `priced: False`, shown as "Call".

**North Hill (RealPage LeaseStar site + Engrain SightMap, Greystar)** — plain HTTP, scraper `sightmap`
- Since 2026-10-10 read from the SightMap on `floor-plans.aspx` (embed `dqw97x0gvo9`); prices
  matched the RealPage API exactly. SightMap says "flat 12-month pricing" and has no term
  choices, but RealPage's `minLeaseTermInMonth` is 15, so `complexes.yaml` sets
  `lease_months: 15`. `omit_building: true` (SightMap's building "605" is already in unit
  "605-304") keeps unit keys as before; `plan_sqft` fills sizes for plans without units (the
  page lists none). Floorplan codes changed (SightMap ids), so plan sparklines restart and
  starred North Hill floorplans (not units) need re-starring.
- The notes below describe the old `realpage_leasestar` source, kept for other sites:
- Data API `api.ws.realpage.com/v2/property/8871769/{floorplans,units?available=true...}`
  returns 401 without a token the page's JS gets, so `realpage_leasestar` loads the page
  with `Browser.get_json_responses` and reads those responses.
- Units: `rent` (base), `totalRent` (incl. required fees), `minLeaseTermInMonth` (15),
  `floorNumber`, `vacantDate`. Plan-level `bedRooms` is wrong for some plans (B2 says 1, its
  units are 2-bed; the property is all 2BR), so when units contradict plans, plans without
  units fall back to the most common unit bed count.
- The site shows a stale banner special ("2 Weeks Base Rent Free When You Move In by May
  31st!"), which isn't scraped. It prompted the stale-date rule in `specials.py` (below).

**Salt Meadow Bay (RentCafe, card layout)** — plain HTTP
- Plan pages list units as cards (`#availApts .card`), not table rows:
  "Apartment: # 0837-210", "Available Now" / "Date Available: 11/2/2026", "Total Monthly
  Leasing Price Starting at: $2,373", "Base rent $2,333 · 9-month term". Cards without the
  "Total" label show only "Starting at" (treated as rent). `rentcafe.parse_units` falls back
  to this layout when there are no `tr.unit-container` rows.

**Columbus Station (G5 Marketing Cloud)** — plain HTTP
- Data from `inventory.g5marketingcloud.com/graphql` (no auth): `apartmentComplex(locationUrn)`
  for floorplans, then `units(floorplanId)` per plan with units. The `g5-cl-...` URN is in
  the page HTML. Queries in `g5.py` are trimmed copies of the site's; units limit raised
  from 9 to 100. Plans show a rate range even with 0 units (ignored when nothing's available).
- **Floorplan ids change on every pull**, so `build.use_plan_names` (via `prepare_history`, for
  `NAME_KEYED_SCRAPERS`) uses plan names as codes for old and new snapshots. Before 2026-12-31 its
  90-day range covered only the latest pull and starred floorplans stopped matching each week.
- Apply URLs carry a widget tail (`&SearchUrl=...{widget.moveInDate...}`), trimmed.

## Verified browser behavior (ReNew's Cloudflare, from the Mac)

- Playwright's **bundled Chromium (headless) does NOT pass** — stuck on a Turnstile challenge.
- **Installed Google Chrome via `channel="chrome"` passes, both headed and headless.**
  `fetch.Browser` therefore prefers `channel="chrome"` and only falls back to bundled
  Chromium if Chrome isn't installed. Waits out "Just a moment..." titles (up to ~45s).
- A full ReNew scrape takes ~80s (listing page + one detail page per available plan, with
  5–10 s random pauses between pages).

## Price basis

- `Unit.price` is **base rent** wherever a site shows it; `Unit.total_price` holds a
  "total monthly" price (base + required monthly fees) when shown (Nexus, North Hill, Salt
  Meadow Bay). Entrata (ReNew) only shows the total, so its scraper declares
  `PRICE_BASIS = "total"`, saved as `Snapshot.price_basis`; snapshots from before that
  field existed get the basis from the scraper module at build time. The UI labels those
  prices "incl. fees".

## Lease terms

- Prices vary by lease length (and move-in date). SightMap's per-unit `leasing_price_url`
  plus `&date=<move-in>` lists every term (Attain 3–15 mo, Nexus 12–14); flat-pricing maps
  return one option with `lease_term: null` (no choice). ReNew's "See Details" button calls
  `.../floorplans/?module=property_floorplans&action=view_lease_term&property_floorplan[id]=..
  &unit_space[id]=..`; `Browser.fetch` runs it inside the Chrome page (same cookies). Prices
  there are Entrata totals. 12 months is sometimes $500 dearer than 11 or 15.
- ReNew rate-limits: on 2026-10-10, term requests 1–3 s apart got a 429 and the next page load
  hung on Cloudflare's challenge; on 10-13 the same happened at 5–10 s. So `entrata.scrape` now
  loads every page first and requests terms last (a 429 costs only terms, never the snapshot),
  only for units `wants_terms` picks: a `viable.yaml` bed count and a quote under `max_monthly`
  + 15% (`TERMS_MARGIN`). The first failure stops term requests; units keep the default quote,
  and specials still apply to it. In the fixtures, ReNew's 15-month quote already equals its
  cheapest 11+ term, so skipped units lose little.
- Scrapers store all terms unfiltered in `Unit.lease_options` (`price`/`total_price`/
  `lease_months` stay the site's default quote). `build.choose_lease_term` (inside
  `apply_specials`, because specials depend on the term) works out each term's monthly cost
  the same way as `unit_monthly`, ignores terms under `viable.yaml` `min_lease_months` (11,
  the user's choice), and picks the lowest, ties to the shorter lease. The pick replaces the
  unit's price/total/lease; the quote is kept as `quoted`. Plan "from" prices follow.
  A one-time discount can make a shorter lease cheapest (Attain's $500 banner: 12 over 15).
- Units with only shorter terms, or quoted for one shorter term (Salt Meadow's 9-month
  cards), keep their price and get `short_term`, shown "9 mo (under 11)"; the user chose to
  keep them viable rather than drop them. Unknown terms aren't flagged.
- No per-term data: RentCafe (range or single term; SecureCafe blocks scripts), AppFolio, G5.

## Specials and effective rent

- Scrapers store specials raw as `[{title, description}]` on floorplans (and units for
  RealPage `unitSpecials`), plus `lease_months` when the site states a term (ReNew: "15mo lease").
  Old snapshots stored plain title strings; `build.normalize_specials` handles both.
- `scraper/specials.py` parses text into terms (months/weeks free, $ off once or monthly,
  min lease, move-in-by date, sign-by/expiry date, "select units"). Parsing happens in
  `build.py`, so parser fixes apply retroactively to all snapshots.
- Deadlines without a year: a date >60 days past rolls to next year only if that lands within
  ~120 days ("Jan 15" seen in December); otherwise it stays in the past, so a stale banner
  ("May 31" in October) reads as ended.
- Effective rent = (rent × lease − free months × rent − one-time $) ÷ lease − monthly $.
  Lease defaults to 12 months when unknown (flagged `lease_assumed`).
- A special is skipped (and the reason recorded) when: terms weren't understood, offer
  expired before the scrape date, the move-in deadline already passed, the quoted lease is
  shorter than its minimum, or **the unit's available date is after its move-in-by date**
  (checked per unit). "Select units" specials still apply but are flagged with `*`.
- ReNew today: "Two Months Free" on 12+ month leases, prices quoted for 15 months →
  net = 13/15 of listed (e.g. $1,944 → $1,685). Attain had no specials when built
  (`propertySpecialsAvailable: false`); its specials format is unverified, parsed defensively.

## Site-wide banners

- `scraper/banners.py` reads promo text from the `banner:` page (plain HTTP) for configured
  complexes: innermost elements matching free / $ off / move in, kept only if `parse_special`
  understands a discount (drops "Deposit Free Community", "Free bicycle rentals"). The heading
  above and a following `*` fine-print line become the description (Attain's says "12+ month
  leases", so that min-lease condition applies). Stored as `Snapshot.property_specials`; a banner
  failure logs a warning and never fails the scrape.
- `build.apply_specials` appends banner terms (tagged `site_wide`) to every floorplan, unless a
  floorplan special has the same normalized title (no double discount). The detail JSON also
  has `property_special_terms` so ended banners still show on the page, marked "ended".
- Per-bedroom amounts: "$500 off 2-bedroom homes or $1,000 off 3-bedroom homes" parses to
  `beds_off {"2": 500, "3": 1000}`; `effective_rent(beds=)` applies the plan's amount and skips
  other sizes ("not offered for 1 BR"). Found 2026-10-07: Attain's live banner (move in by Oct
  31) and North Hill's stale May 31 one. ReNew had dropped "Two Months Free" the same day.

## Unit history

- `build.unit_histories` keys units by `building#unit_number` and tracks a listing streak:
  first seen, days listed, price changes. A unit that drops off and reappears starts a new
  streak. Units in the previous snapshot but not the latest are reported as `gone_units`.
- History only accrues from real snapshots (one per week), so "New"/price changes show
  up after the second pull.

## Design choices (frontend)

- Overview trends are **small multiples**: one mini chart per complex, all on one shared
  y-scale, single accent color, with chips for Lowest price / Net of specials / Units. This
  replaced combined multi-line charts once there were more complexes (9) than palette colors (8).
- Detail-page charts use the dataviz skill's validated categorical palette (CSS vars
  `--series-1..8`, separate light/dark steps in `site/style.css`), in fixed order.
- Unpriced complexes/plans/units show "Call"; bedroom columns sort Studio, 1 BR, 2 BR, ...
- Overview table has a **Base rent / Total per month** switch. Total = site's total with
  required fees (or the price itself for total-basis sites like ReNew), net of the same
  specials savings as base; complexes without listed fees fall back to base rent and show
  "fees not listed" (so they can rank artificially low in total mode).
- **Data checks** (`build.data_checks`) flag a complex with a "check data" badge and a banner
  listing reasons: plan counts ≠ unit rows, some units missing prices, lowest price or a
  unit's price moving >15% since the previous pull, availability dropping to 0 or by >60%.
  They compare a complex only with itself, never across bedroom counts (a 2BR priced below
  a 1BR happens often), and only within `unit_history_since`.
- The overview table is sortable (Complex, Units, Lowest price, each bedroom column) and
  defaults to cheapest first. Price sorts use the net price when specials lower it;
  complexes with no price (or no units of that size) always sort last.
- Complex detail page charts **lowest price by bedroom count** (≤4 series) instead of
  one line per floorplan (Attain has 49 plans, which would be unreadable). The floorplan
  table shows a **90-day range** per plan instead (replaced per-plan sparklines 2026-11-11; the
  user found them uninformative), see below.
- The floorplan table has **fixed column widths** on screens ≥1232px (`table.fp-table`,
  `th.col-*` in `style.css`; added 2026-11-11). Auto layout sized columns from the rows showing, so
  Viable only and the bed chips reflowed every column (Attain's Specials went 248 → 160px). Widths
  are the widest value across all nine complexes; Specials takes the rest and long plan names wrap.
  To fit, complex pages are 1,240px max (other pages 1,100px; the user's choice over trimming
  content). Narrower screens keep auto layout. The filter note above the table always shows a line
  so it doesn't jump vertically. The expanded units table is still auto layout.
- **90-day lows** (added 2026-10-19; the user's target move is early Feb 2027): `build.bed_lows`
  gives each complex's lowest by_beds prices over the last 90 days of pulls (`summary.lows`), and
  each floorplan gets `low` and `high` (`rent_min`/`effective_min`; the high is the highest its
  From price reached, not its priciest unit). The window starts no earlier than
  `unit_history_since`, so Attain's wrong pre-10-06 prices never set a low. The overview shows it
  under each bedroom price in the cell's mode (base or total, plus net when lower), always with
  the amount ("at low" wording made the columns too wide). Complex pages show a "90-day range"
  column (low – high, plus a net range when specials lowered either end); phones hide the column
  and show the ranges under From/Net instead. The overview keeps lows only (user's choice).
  Attain's lows come from 10-06, its last flat-pricing pull, and sit well under its later prices.
- **Latest move-in** column (overview): furthest-out `available_date` among listed units; undated
  units don't count (Indigo 19 has none, so "—"). Sorts furthest first on the first click. To fit
  it, the trend sparkline is 70px, Updated drops the year, and two headers wrap.
- One y-axis per chart: price and unit count are separate charts on the overview.
- Price deltas: up is red (bad for a renter), down is green; unit deltas the reverse.
- "Net" values appear only when specials lower the price (Net columns are hidden at a
  complex with none); charts have a Listed / Net toggle.
- Unit "Listed" age: units already present at the first pull show "—" on day zero and
  "N wk+" afterwards, since their true listing date is unknown.
- A complex whose latest scrape failed is flagged "stale" and keeps showing its last good data.
- Details open on **tap**, not hover (hover doesn't exist on phones): special badges, a unit's Net
  rent breakdown and net $/sq ft use `expander()`. Phones hide the Specials column, so an
  expanded plan lists its specials above its units. Site-wide badges in the table are compact
  ("Site-wide: $500 off · move in by Oct 31"); the full banner text is in the expanded view.
  On complex pages a unit's price, Net and $/sq ft details open as a row under the unit (one at a
  time per unit; added 2026-10-29), left-aligned and `position: sticky` so they stay on screen while
  the wide unit table scrolls. Opened inside the cell they squeezed it to a word per line on phones.
- **$/sq ft** uses the listed price (base, or incl. fees at total-basis sites); net-of-specials
  $/sq ft is in the tooltip. Plans use `rent_min` / plan sqft; units fall back to plan sqft.
  On phones (≤640px) the floorplan table hides that column and shows "$x.xx/sq ft" under the
  From price instead; names and bed/bath wrap so the price fits without scrolling sideways.
- **Shortlist** lives in `localStorage` (`apartments.shortlist.v1`), per browser by the user's
  choice; a `?shortlist=<base64url JSON>` share link moves it between devices (imported on the
  overview, then stripped from the URL). Ids: `<slug>|u|<building>#<unit>` (same key as
  `build.unit_key`) and `<slug>|fp|<code>`. Entries store a label and last price so units that
  stop being listed still show as "No longer listed (last $X)". Storage failures fall back to
  memory. Attain-style source switches change unit keys, which would orphan starred units.

## Price trends

- `trends.html`, from `build.complex_trends` (spec and plan in `docs/superpowers/`). 1 and 2 BR at every
  complex, no $1,900 limit, starting at `unit_history_since`. Each line is a floorplan's cheapest unit:
  `monthly` ("After specials") or the total/price before specials ("Listed price").
- Why not "cheapest 1 BR": it jumps when the mix of listed plans changes. Attain's went $1,770 to $2,512
  in one week (Dec 14 to 21) mostly because only the large A28S was left. The overview's Trends card and
  the complex pages' bedroom chart still use the cheapest price, so they still jump.
- `build.same_plan_change` is the ▲▼ number: each plan's log change since it was last listed, averaged and
  chained, less what the index already moved while the plan was unlisted (or a returning plan counts
  the same rise twice). "Rough" = one plan or none listed now, or under half of those tracked.
- Plans match by name + beds, not code: unique within every pull at all nine complexes (checked
  2026-12-31), while North Hill's codes changed once and Columbus Station's change every pull.
- No tooltips (the user's preference): exact prices are in the opened card's Table view. The user chose
  floorplans only there, no units and no CSV download.
- The chart sets its own axis ticks: Chart.js's `stepSize` splits the range evenly ($2,167) when it can.

## Viable units

- Defined in `viable.yaml` (`beds`, `max_monthly`; strictly under). Computed once in
  `build.annotate_viable`, via `prepare_history` (which also fills `price_basis` for old
  snapshots), so the site and the digest agree. The JS only reads the flags.
- `monthly` = the site's total (or the price at total-basis sites like ReNew) minus specials
  savings, same as `unit_totals`. Sites without listed fees (Linkhorn Bay, Columbus Station,
  North Beach) fall back to rent after specials with `fees_known: false`, shown "fees not
  listed". The user chose this over excluding them or adding an estimated fee (2026-10-09).
- Unpriced ("Call") units and unknown bed counts are never viable. Viability is per unit; a
  plan's availability without unit rows doesn't count (no current site does that).
- `viable.json` skips stale complexes (their last good data may list leased units); the main
  page names them in a banner instead.
- Complex page: "Viable only" and "Starred only" are mutually exclusive, so a starred unit
  that doesn't fit is never hidden by both filters.
- The main page's Viable units table has **one row per floor plan** (added 2026-10-27), grouped
  in the JS by `slug` + `floorplan_code` from `viable.json` (no build change). Why: one row per
  unit let the cheapest complex bury the rest (Linkhorn Bay was 63 of 96 rows on 10-26; per plan
  it's 5 of 21). The row shows the cheapest viable unit's per-month amount ("from"), the viable
  count, earliest move-in and "N new"; tapping it opens the plan's units (same `fp-row` /
  `units-row` pattern as complex pages), where Listed and Price change live. Phones show three
  columns on plan rows and two on units. The user's choices: phone and desktop alike, one-unit
  plans expand like the rest, and plans start collapsed even when they hold starred units (a ★
  after the count marks them). The row's ☆ stars the plan (`planEntry`); units keep their own.
  Tapping a price opens its breakdown as its own row under that row (`breakdownRow`), not inside the
  cell: opened in the narrow price cell it squeezed the column on phones and cut off the price.
  The user rejected "cheapest 1BR/2BR per complex" and a collapsible per-complex list as too
  close to the "By complex" table. The complex page's floorplan table is still wider than a
  phone (it scrolls inside its card).

## Email digest

- `alerts.py` reuses `build.load_history` / `metrics` / `data_checks`, so net rent and data
  checks match the site. Sent by `scrape_and_push.sh` after the push (a mail failure is
  logged, never fails the job). A failed `git pull` sends a short `--failure` notice; a failed
  push adds a `--problem` line to the digest.
- **Baseline**: per complex, the newest pull at least 6 days before the run (else the oldest
  earlier one). Why: manual `--only` runs mid-week (like 2026-10-06) would otherwise hide most
  of a week's changes. Unit diffs only use pulls on/after `unit_history_since`.
- Reports **viable units only**: new viable (not listed at baseline), newly viable (listed but
  not viable then), price drops in `monthly` (so a new special counts), and per complex the
  viable units that left (leased) or went over the limit. Units already viable and unchanged
  aren't listed, so the email doesn't repeat them weekly. The shortlist section still covers
  every starred item.
- The shortlist lives in the browser, so `alerts.yaml` takes a pasted share link instead.
- Specials started/ended compare only offers still running on each pull (same rule as the site's
  "ended" badge), so a stale banner like North Hill's "May 31st" never shows as new (fixed
  2026-10-13; the 10-12 preview listed it). An offer whose deadline passes reads as ended.
- Sent every week, even with no changes: a missing email is the "Mac didn't run" signal.
- SMTP creds in `~/.config/apartments/alerts.env` (not TCC-protected, so launchd can read
  it); env vars `SMTP_*`/`MAIL_*` override. Uses stdlib `smtplib`; no new dependencies.
- Email HTML uses inline styles and three-column unit tables so it fits a phone.

## Dev notes

- Desktop copy: `~/Desktop/coding/GitHub/apartments`, venv at `.venv/` inside it (Python 3.14
  from Homebrew's version-stable path `/opt/homebrew/opt/python@3.14`; activate with
  `source .venv/bin/activate`). CI uses Python 3.12.
- Both venvs (Desktop and the scheduler clone) moved off the system Python 3.9 on 2026-10-24:
  the security fixes for anyio, certifi's bundled CAs, pytest and soupsieve need 3.10+.
  The 2026-10-26 Monday run passed on 3.14, so the old 3.9 venv backup was deleted (2026-10-29).
- Local preview: `python build.py && python -m http.server -d site 8000`.
- Commits: the user's global rule forbids commits/pushes on weekdays 8am–5pm ET unless
  asked; outside that window, commit and push finished work without asking.
- `scrape_and_push.sh` changes take effect one run late: the job's `git pull` replaces the file
  while bash is still executing the old copy (10-12 ran without the digest step this way). After
  changing it or `install_schedule.sh`, pull in the scheduler's clone by hand, and rerun
  `scripts/install_schedule.sh` there for schedule changes (done 2026-10-13 for the retry job).
- `scraper.run --retry` is a real scrape whenever `status.json` has a failure dated today; it
  isn't a dry run.
- Snapshots/data are committed only from the scheduler's clone (weekly job, or a manual
  `--only` run there); code changes come from this Desktop copy. Scraping in this copy
  is fine for testing, but discard `data/` changes before pulling.
- Test UI changes against real data plus fake earlier snapshots in a scratch copy of the
  repo (not in `data/`), then screenshot with Playwright in light/dark and at 390px width.
