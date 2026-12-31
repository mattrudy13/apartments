# Price trends page: design

Status: approved and built (2026-12-31)

## Why

See how prices have moved at each complex, to help time a move in early February 2027.

"Cheapest 1 BR" is a poor trend line because it moves whenever the mix of listed floorplans changes.
Attain's went from $1,770 to $2,512 between Dec 14 and Dec 21, mostly because only the large A28S was
still listed. Its cheapest 2 BR is up 24% since Oct 6, while the same floorplans are up 6%.

## Goals

- A new page, `trends.html`, with a "Price trends" tab on every page.
- Show each floorplan's price over time in dollars, for 1 and 2 bedrooms at all nine complexes,
  including units over the $1,900 limit.
- Give each complex one number: how much the same floorplans have changed.
- Let you read the raw prices behind every line.
- Work as well on a phone as on desktop.

## Not included

- Studios and 3 bedrooms.
- Forecasts or "wait / buy now" advice. There are only three months of data.
- Changes to the existing trend charts on All units and the complex pages. They still show the
  cheapest price, so they still have the problem above.
- Changes to what gets scraped.
- Individual units in the table, or a CSV download (Rudy's choice, 2026-12-31).

## Approaches considered

| Option | Trade-off |
|---|---|
| **A. Floorplan lines (picked)** | Real dollars and every floorplan, so a plan leasing out can't pass for a price increase. Busiest. |
| B. Percent change only | Fastest to compare complexes, but no dollar amounts and it hides which plan moved. |
| C. Price grid | Exact prices, but trends are hard to see and a phone fits about four dates. |

## The page

1. **Switches:** 1 BR / 2 BR, and After specials / Listed price. Starts on 1 BR, After specials.
2. **Small charts,** one card per complex, biggest drop first. Three across on desktop, one on a phone.
   - Header: complex name, same-floorplan change (▲ red, ▼ green) and the date it's measured from.
   - Under it: the cheapest plan now and its price, and how many plans are listed ("2 of 8 listed now").
   - One line per floorplan: blue for the cheapest plan now, gray for the rest. All cards share one
     dollar scale.
   - Dashed where a plan wasn't listed, so its price in between is unknown.
3. **Tap a card** to open it at full width, one at a time, with a Chart / Table switch. It opens on
   Chart.
   - **Chart:** its own dollar scale. Under it, a list of every floorplan: first price, latest price, change, and "last listed"
     if it's gone. Tapping a plan turns its line blue. This list names the lines, since Attain has 16
     2 BR plans and that many labels wouldn't fit on a phone.
   - **Table:** the raw prices behind the chart. One row per floorplan, one column per pull, oldest to
     newest, "–" when none were listed. It opens scrolled to the newest pull, and floorplan names stay
     in place while it scrolls sideways. It follows the bedroom and price switches. Exact prices are
     read here, so the chart needs no tooltip.
   - A link to the complex's page.
4. **Special cases**
   - No plans of that size (North Hill 1 BR): one line at the bottom, not an empty chart.
   - The change is marked "rough" when only one plan is listed now, or under half of the plans
     tracked (Attain 1 BR: 2 of 8).
   - A complex whose latest pull failed keeps its last good data with the usual "stale" badge.

## The numbers

- **A floorplan's price** on a date is its cheapest unit's monthly cost, by the same rule as the
  Viable units page: the site's total with required fees where listed, otherwise rent, on the cheapest
  lease of 11+ months. "Listed price" is the same number before specials.
- **Same-floorplan change:** at each pull, every listed plan is compared with its own last seen price,
  and those changes are averaged with each plan counting equally. The averages are chained from pull
  to pull, counting a move only once if a plan was unlisted when it happened. A plan's first appearance changes nothing, and neither does one leaving.
- **Limit:** a plan's price still follows its cheapest unit, so a different unit (floor, move-in date)
  can move the line a little.
- **Start dates:** each complex's first priced pull. Attain starts Oct 6 (`unit_history_since`),
  Indigo 19 on Nov 2.

## Matching floorplans between pulls

Match by name and bedroom count, not the site's ID. Across every pull so far, that pair is unique
within a pull at all nine complexes. IDs aren't stable: Columbus Station's change every pull, and
North Hill's changed once, when its source switched.

**Columbus Station fix (included):** the build replaces its IDs with floorplan names when loading
snapshots, old ones too. Its 90-day range then covers the full history, and stars on its floorplans
stick. Floorplans already starred there need starring once more.

## How it's built

- `build.py` writes `site/data/trends.json`. The math lives there, not in the browser, so it can be tested.
- `app.js` gets a `trends` page that uses the existing Chart.js setup, chips and colors.
- Tests: same-floorplan change (a plan leaving, a plan returning after a gap, a new plan, a single
  plan), before and after specials, name matching across changed IDs, and Columbus Station's history.
- Checked by screenshot in light and dark, desktop and 390px wide.
- `CLAUDE.md` and `ENHANCEMENTS.md` updated to match.

## Left to the builder

Exact spacing, chart heights and wording of small labels, following the approved mockup and the
site's current styles.
