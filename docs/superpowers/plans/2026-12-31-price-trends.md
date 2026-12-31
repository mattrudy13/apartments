# Price Trends Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `trends.html` page showing each floorplan's price over time, with a chart and a raw price table per complex.

**Architecture:** `build.py` turns prepared snapshot history into `site/data/trends.json`; all math is there. `app.js` gets a `trends` page that only draws it, sharing chart registration with `lineChart`.

**Tech Stack:** Python 3 (pytest), vanilla JS, Chart.js 4.4.1. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-31-price-trends-design.md`

## Global Constraints

- 1 and 2 bedrooms only, all nine complexes, no $1,900 limit.
- Plans match by name + bedroom count, never by the site's ID.
- History starts at `unit_history_since` where set.
- No tooltips on the new charts. Price up is red ▲, down is green ▼.
- "Rough" = only one plan (or none) listed now, or under half of the plans tracked.
- CI runs Python 3.12; the Mac runs 3.14.

## Review Focus

1. A Columbus Station pull with two plans of the same name: keep the site's IDs, never merge two plans.
2. A size with plans tracked but none listed now: no "cheapest now", change is from the last listing, no crash.
3. A complex with no priced units of a size, or no snapshots: left out of that size.
4. Only one pull: change is 0.
5. The latest pull failed: last good data stays, `stale` is true.

---

### Task 1: Stable floorplan IDs for Columbus Station

**Files:** Modify `build.py` (`prepare_history`); test `tests/test_build.py`

**Interfaces:** Produces `NAME_KEYED_SCRAPERS = {"g5"}` and `use_plan_names(snap: dict) -> None`, called by
`prepare_history` when `cfg["scraper"]` is in the set. Safe to call twice.

- [ ] Failing tests: two pulls, plan "Explorer" with code "1" then "2", `scraper: g5` →
  `detail["floorplans"][0]["code"] == "Explorer"`, its `floorplan_history` has 2 points, and `low`/`high`
  span both pulls. Two plans sharing a name in one pull keep codes "1" and "2". Another scraper's codes don't change.
- [ ] Run `pytest tests/test_build.py -q`: the new tests fail
- [ ] Implement; rewrite `floorplans[].code` and `units[].floorplan_code` together
- [ ] Run again: pass. Commit `fix(build): keep Columbus Station plan ids stable`

### Task 2: Trend data

**Files:** Modify `build.py`; create `tests/test_trends.py`

**Interfaces:** Produces
- `same_plan_change(prices: List[Dict[key, int]]) -> List[Optional[float]]`: percent since the first pull, one per
  pull, `None` when nothing is listed. Each plan's log change since it was last seen, minus what the index did over
  that same span, averaged and added to the index. Without the subtraction, a returning plan would count a rise twice.
- `complex_trends(cfg, history, stale=False) -> dict`, for prepared history:
  `{slug, name, stale, dates, fees_known, beds: {"1": {plans: [{name, net: [..], listed: [..]}], change: {net, listed}, since, listed_now, rough}}}`.
  `net`/`listed` line up with `dates`, `None` when not listed.
- `site/data/trends.json` = `{"complexes": [...]}`, written by `build()`.

- [ ] Failing tests for `same_plan_change`: cheap plan leaving → 0; new plan → 0; two plans +10% and 0% → 4.9;
  a plan returning after a gap with the same +10% as the rest → stays 10.0; nothing listed → `None`
- [ ] Failing tests for `complex_trends`: IDs change but names match; net vs listed with a special; cheapest unit per
  plan; `unit_history_since`; rough rule; studios and 3 BR left out; Review Focus 2 to 5
- [ ] Implement, run all tests, commit `feat(build): add same-floorplan price trends`

### Task 3: The page

**Files:** Create `site/trends.html`; modify `site/app.js`, `site/style.css`, and the tabs in `index.html`, `all.html`, `complex.html`

**Interfaces:** Consumes `trends.json`. Produces `mountChart(canvas, make)` (taken out of `lineChart`),
`planChart(canvas, opts)` and `renderTrends()`, for `body[data-page="trends"]`.

- [ ] Switches, small cards sorted by change (biggest drop first), shared dollar and date scales, dashed gaps
- [ ] Opened card: Chart / Table switch, plan list that picks the blue line, table with a pinned name column that
  starts scrolled to the newest pull, link to the complex page
- [ ] "No 1 bedrooms at ..." line, rough / stale / "fees not listed" labels
- [ ] Check with Playwright on real data: light and dark, 1300px and 390px; no console errors, no sideways page
  scroll; clicks for each switch, open, pick a plan, table; existing pages still draw their charts
- [ ] Commit `feat(site): add price trends page`

### Task 4: Docs and release

- [ ] Update `CLAUDE.md`, `ENHANCEMENTS.md`, `README.md` if it lists pages; commit `docs: ...`
- [ ] Push, confirm the Actions run passes and the live page loads
- [ ] Update the project tracker
