"""Aggregate data/snapshots/*/*.json into the JSON the static site reads.

    site/data/summary.json   overview: latest numbers, deltas, history per complex
    site/data/<slug>.json    detail: latest floorplans + units (with effective rent and
                             listing history), price history per floorplan
    site/data/viable.json    every "viable" unit (viable.yaml) across complexes, for the main page
    site/data/trends.json    each 1-2 BR floorplan's price at every pull, for the price trends page
"""
from __future__ import annotations

import json
import re
from collections import defaultdict
from datetime import date, timedelta
from math import exp, log
from pathlib import Path
from typing import List, Optional, Tuple

import yaml

from scraper.run import MODULES
from scraper.specials import effective_rent, parse_special

ROOT = Path(__file__).resolve().parent
SNAPSHOTS = ROOT / "data" / "snapshots"
OUT = ROOT / "site" / "data"
DEFAULT_LEASE_MONTHS = 12  # used for effective rent when the site doesn't say
# Where each scraper's data comes from, shown on complex pages ("prefer live sources").
SOURCE_LABELS = {
    "sightmap": "SightMap (live unit map)",
    "entrata": "Entrata floor plan pages",
    "rentcafe": "RentCafe floor plan pages",
    "appfolio": "AppFolio listings",
    "g5": "G5 inventory API",
    "realpage_leasestar": "RealPage API",
    "realpage_craft": "RealPage page data",
}
VIABLE_CONFIG = ROOT / "viable.yaml"
# Lows cover the run-up to a move a few months out (the user's target is early Feb 2027).
LOW_WINDOW_DAYS = 90


def bed_sort_key(label: str):
    """Studio, 1 BR, 2 BR, ... Other."""
    if label == "Studio":
        return 0.0
    try:
        return float(label.split()[0])
    except ValueError:
        return 99.0


def bed_label(beds) -> str:
    if beds is None:
        return "Other"
    return "Studio" if beds == 0 else f"{beds:g} BR"


def unit_key(u: dict) -> str:
    """Unit numbers repeat across buildings at some complexes, so key on both."""
    return f"{u.get('building') or ''}#{u['unit_number']}"


def normalize_specials(raw) -> List[dict]:
    """Old snapshots stored specials as plain titles."""
    return [s if isinstance(s, dict) else {"title": s, "description": ""} for s in raw or []]


# ---------- effective rent ----------

def _norm_title(title: str) -> str:
    return re.sub(r"[^a-z0-9$]+", " ", (title or "").lower()).strip()


def choose_lease_term(u: dict, compute, total_basis: bool, min_lease: Optional[int]) -> None:
    """Pick the unit's cheapest lease term: lowest monthly cost after fees and specials (worked out
    per term, since specials like "2 months free on 12+" depend on it), ties going to the shorter
    lease. Terms under `min_lease` are ignored. The unit's price/total/lease become the pick; the
    site's own quote is kept as `quoted`, and every term (with its monthly) stays in `lease_options`."""
    quoted = u.get("quoted") or {"price": u.get("price"), "total_price": u.get("total_price"),
                                  "lease_months": u.get("lease_months")}
    rows = []
    for o in u["lease_options"]:
        option = {"price": o["price"], "total_price": o.get("total_price"),
                  "effective": compute(o["price"], o["months"], u.get("available_date"), u["specials"])}
        monthly, _ = unit_monthly(option, total_basis)
        rows.append({"months": o["months"], "price": o["price"], "total_price": o.get("total_price"),
                     "monthly": monthly, "allowed": not min_lease or o["months"] >= min_lease})
    u["lease_options"] = rows
    allowed = [r for r in rows if r["allowed"] and r["monthly"] is not None]
    if not allowed:
        u["short_term"] = True  # only shorter terms offered; keep the site's quote
        return
    best = min(allowed, key=lambda r: (r["monthly"], r["months"]))
    best["chosen"] = True
    u["quoted"] = quoted
    u["price"], u["total_price"], u["lease_months"] = best["price"], best["total_price"], best["months"]


def apply_specials(snap: dict, snap_date: str, min_lease: Optional[int] = None) -> None:
    """Annotate floorplans/units in place with parsed specials and effective rent, after picking
    each unit's cheapest lease term of at least `min_lease` months where the site lists several."""
    ref = date.fromisoformat(snap_date)
    total_basis = snap.get("price_basis") == "total"
    units_by_plan = defaultdict(list)
    for u in snap["units"]:
        units_by_plan[u["floorplan_code"]].append(u)

    # Site-wide banner specials apply to every floorplan, unless a floorplan already lists the
    # same offer (applying it twice would double the discount).
    for fp in snap["floorplans"]:
        fp["specials"] = normalize_specials(fp.get("specials"))
    fp_titles = {_norm_title(s["title"]) for fp in snap["floorplans"] for s in fp["specials"]}
    site_terms = []
    for s in normalize_specials(snap.get("property_specials")):
        t = parse_special(s["title"], s.get("description", ""), ref)
        t.site_wide = True
        if _norm_title(s["title"]) not in fp_titles:
            site_terms.append(t)
    snap["property_special_terms"] = [t.to_dict() for t in site_terms]

    for fp in snap["floorplans"]:
        fp_terms = [parse_special(s["title"], s.get("description", ""), ref) for s in fp["specials"]] + site_terms
        fp["special_terms"] = [t.to_dict() for t in fp_terms]

        def compute(price, lease, available, extra_specials=()):
            terms = fp_terms + [parse_special(s["title"], s.get("description", ""), ref) for s in extra_specials]
            eff = effective_rent(price, terms, lease or DEFAULT_LEASE_MONTHS, available, snap_date, beds=fp.get("beds"))
            return None if eff is None else {
                "rent": eff.rent, "savings": eff.savings, "applied": eff.applied, "skipped": eff.skipped,
                "uncertain": eff.uncertain, "lease_months": lease or DEFAULT_LEASE_MONTHS, "lease_assumed": not lease,
            }

        effs = []
        for u in units_by_plan.get(fp["code"], []):
            u["specials"] = normalize_specials(u.get("specials"))
            if u.get("lease_options"):
                choose_lease_term(u, compute, total_basis, min_lease)
            elif min_lease:
                lease = u.get("lease_months") or fp.get("lease_months")
                u["short_term"] = bool(lease and lease < min_lease)  # e.g. Salt Meadow's 9-month quotes
            u["effective"] = compute(u["price"], u.get("lease_months") or fp.get("lease_months"),
                                     u.get("available_date"), u["specials"])
            if u["price"]:
                effs.append(u["effective"]["rent"] if u["effective"] else u["price"])
        priced = [u for u in units_by_plan.get(fp["code"], []) if u["price"]]
        if any(u.get("quoted") for u in priced):  # the plan's "from" price follows its units' picked terms
            cheapest = min(priced, key=lambda u: (u["price"], u.get("lease_months") or 99))
            fp["rent_min"], fp["lease_months"] = cheapest["price"], cheapest.get("lease_months")
            fp["rent_max"] = max(u["price"] for u in priced)
        if not effs and fp["units_available"] and fp["rent_min"]:
            fp_eff = compute(fp["rent_min"], fp.get("lease_months"), fp.get("earliest_available"))
            effs.append(fp_eff["rent"] if fp_eff else fp["rent_min"])
        fp["effective_min"] = min(effs) if effs and fp["units_available"] else None
        totals = [u.get("total_price") for u in units_by_plan.get(fp["code"], []) if u.get("total_price")]
        fp["total_min"] = min(totals) if totals else None


def unit_totals(snap: dict) -> List[Tuple[dict, int, int]]:
    """[(unit, total/mo, net total/mo)] for units whose total monthly cost is known: the site's
    total (rent + required fees), or the price itself when the site only shows totals.
    Net total = total minus the same specials savings applied to the rent."""
    total_basis = snap.get("price_basis") == "total"
    out = []
    for u in snap["units"]:
        total = u.get("total_price") or (u["price"] if total_basis else None)
        if total:
            savings = (u.get("effective") or {}).get("savings") or 0
            out.append((u, total, total - savings))
    return out


# ---------- viable units ----------

def load_viable_config(path: Path = VIABLE_CONFIG) -> dict:
    cfg = (yaml.safe_load(path.read_text()) if path.exists() else None) or {}
    return {"beds": [float(b) for b in cfg.get("beds") or []], "max_monthly": cfg.get("max_monthly"),
            "min_lease_months": cfg.get("min_lease_months")}


def unit_monthly(u: dict, total_basis: bool) -> Tuple[Optional[int], bool]:
    """(monthly cost net of specials, whether required fees are included).

    Same rule as unit_totals: the site's total (or the price at total-only sites) minus specials
    savings. Sites that list no fees fall back to net rent, flagged, so they can still qualify."""
    eff = u.get("effective") or {}
    total = u.get("total_price") or (u.get("price") if total_basis else None)
    if total:
        return total - (eff.get("savings") or 0), True
    rent = eff["rent"] if eff.get("applied") else u.get("price")
    return rent, False


def annotate_viable(snap: dict, criteria: dict) -> None:
    """Tag units with monthly / fees_known / viable, and floorplans with their viable count
    (call apply_specials first). Unpriced units and unknown bed counts never qualify."""
    total_basis = snap.get("price_basis") == "total"
    beds_of = {fp["code"]: fp.get("beds") for fp in snap["floorplans"]}
    counts = defaultdict(int)
    limit = criteria.get("max_monthly")
    for u in snap["units"]:
        u["monthly"], u["fees_known"] = unit_monthly(u, total_basis)
        beds = beds_of.get(u["floorplan_code"])
        u["viable"] = bool(
            beds is not None and (not criteria["beds"] or beds in criteria["beds"])
            and u["monthly"] is not None and (limit is None or u["monthly"] < limit))
        counts[u["floorplan_code"]] += u["viable"]
    for fp in snap["floorplans"]:
        fp["viable_units"] = counts.get(fp["code"], 0)


# Platforms whose floorplan ids change on every pull, so an id can't link one pull to the next.
NAME_KEYED_SCRAPERS = {"g5"}


def use_plan_names(snap: dict) -> None:
    """Use floorplan names as their codes. If two plans share a name, the snapshot keeps the
    site's ids: losing a link between pulls is better than merging two plans."""
    names = {fp["code"]: fp["name"] for fp in snap["floorplans"]}
    if len(set(names.values())) < len(snap["floorplans"]):
        return
    for fp in snap["floorplans"]:
        fp["code"] = fp["name"]
    for u in snap["units"]:
        u["floorplan_code"] = names.get(u["floorplan_code"], u["floorplan_code"])


def prepare_history(cfg: dict, history: list, criteria: Optional[dict] = None) -> list:
    """Fill price_basis for old snapshots, make floorplan codes stable and tag viable units; safe
    to call twice."""
    basis = getattr(MODULES.get(cfg.get("scraper")), "PRICE_BASIS", "base")
    criteria = criteria if criteria is not None else load_viable_config()
    for _, snap in history:
        if cfg.get("scraper") in NAME_KEYED_SCRAPERS:
            use_plan_names(snap)
        # Snapshots from before price_basis existed: use the scraper's declared basis.
        snap["price_basis"] = snap.get("price_basis") or basis
        annotate_viable(snap, criteria)
    return history


def metrics(snap: dict) -> dict:
    """Headline numbers for one snapshot (call apply_specials and annotate_viable first)."""
    available = [fp for fp in snap["floorplans"] if fp["units_available"]]
    prices = [fp["rent_min"] for fp in available if fp["rent_min"]]
    prices += [u["price"] for u in snap["units"] if u["price"]]
    eff = [fp["effective_min"] for fp in available if fp.get("effective_min")]
    units = sum(fp["units_available"] for fp in snap["floorplans"])
    by_beds = defaultdict(lambda: {"units": 0, "min_price": None, "min_effective": None,
                                   "min_total": None, "min_total_net": None})

    def lower(b, key, val):
        if val and (b[key] is None or val < b[key]):
            b[key] = val

    for fp in available:
        b = by_beds[bed_label(fp["beds"])]
        b["units"] += fp["units_available"]
        lower(b, "min_price", fp["rent_min"])
        lower(b, "min_effective", fp.get("effective_min"))
    beds_of = {fp["code"]: bed_label(fp["beds"]) for fp in snap["floorplans"]}
    totals_known = unit_totals(snap)
    for u, total, net in totals_known:
        b = by_beds[beds_of.get(u["floorplan_code"], "Other")]
        lower(b, "min_total", total)
        lower(b, "min_total_net", net)
    viable = [u for u in snap["units"] if u.get("viable")]
    return {
        "viable_units": len(viable),
        "viable_min": min(u["monthly"] for u in viable) if viable else None,
        "units": units,
        "min_price": min(prices) if prices else None,
        "min_effective": min(eff) if eff else None,
        "min_total": min(t for _, t, _ in totals_known) if totals_known else None,
        "min_total_net": min(n for _, _, n in totals_known) if totals_known else None,
        # Share of available units whose total monthly cost (with fees) is known.
        "total_known": round(len(totals_known) / len(snap["units"]), 2) if snap["units"] else 0,
        # False when units are listed but the site publishes no prices (e.g. "Rent: Call").
        "priced": bool(prices) or units == 0,
        "by_beds": dict(sorted(by_beds.items(), key=lambda kv: bed_sort_key(kv[0]))),
    }


# ---------- unit history ----------

def unit_histories(history: List[Tuple[str, dict]]) -> Tuple[dict, list]:
    """Per-unit listing history for units in the latest snapshot, plus units gone since the previous one.

    A listing "streak" starts the first pull a unit appears and resets if it drops off and
    comes back (re-listed after being leased).
    """
    streaks = {}  # key -> {"first_seen", "prices": [{date, price}]}
    prev_units = {}
    for d, snap in history:
        cur = {unit_key(u): u for u in snap["units"]}
        for k, u in cur.items():
            if k not in prev_units or k not in streaks:
                streaks[k] = {"first_seen": d, "prices": []}
            prices = streaks[k]["prices"]
            if u["price"] and (not prices or prices[-1]["price"] != u["price"]):
                prices.append({"date": d, "price": u["price"]})
        for k in list(streaks):
            if k not in cur:
                del streaks[k]
        prev_units, last_prev = cur, prev_units

    if not history:
        return {}, []
    latest_date = history[-1][0]
    multiple = len(history) > 1
    out = {}
    for k, st in streaks.items():
        prices = st["prices"]
        out[k] = {
            "first_seen": st["first_seen"],
            "days_listed": (date.fromisoformat(latest_date) - date.fromisoformat(st["first_seen"])).days,
            "is_new": multiple and st["first_seen"] == latest_date,
            "price_history": prices,
            "price_change": prices[-1]["price"] - prices[0]["price"] if len(prices) > 1 else 0,
            "price_changes": max(len(prices) - 1, 0),  # no prices at all ("Call") -> 0, not -1
        }
    gone = [
        {"unit_number": u["unit_number"], "building": u.get("building"), "floorplan_code": u["floorplan_code"],
         "last_price": u["price"], "last_seen": history[-2][0]}
        for k, u in last_prev.items() if k not in prev_units
    ] if multiple else []
    return out, gone


# ---------- data checks ----------

BIG_MOVE = 0.15  # a >15% price move in one pull is unusual enough to flag


def data_checks(window: List[Tuple[str, dict]], series: List[dict]) -> List[str]:
    """Reasons a complex's latest data looks off, comparing it only with itself (plans vs their
    own units, and this pull vs the previous one). Never compares across bedroom counts: a 2BR
    priced below a 1BR is normal."""
    if not window:
        return []
    date_, snap = window[-1]
    reasons = []
    units = snap["units"]

    # Plan counts vs unit rows (only meaningful when the site gives unit rows at all).
    if units:
        rows = defaultdict(int)
        for u in units:
            rows[u["floorplan_code"]] += 1
        off = [f"{fp['name']}: {fp['units_available']} available, {rows.get(fp['code'], 0)} listed"
               for fp in snap["floorplans"] if fp["units_available"] != rows.get(fp["code"], 0)]
        if off:
            reasons.append("Plan counts don't match unit lists (" + "; ".join(off[:3]) + (f"; +{len(off) - 3} more" if len(off) > 3 else "") + ")")
        missing = sum(1 for u in units if u["price"] is None)
        if 0 < missing < len(units):
            reasons.append(f"{missing} of {len(units)} units have no price")

    # This pull vs the previous one (within the same data source).
    cur = next((p for p in reversed(series) if p["date"] == date_), None)
    prev = next((p for p in reversed(series) if p["date"] < date_ and p["date"] >= window[0][0]), None)
    if cur and prev:
        if cur["min_price"] and prev["min_price"]:
            move = (cur["min_price"] - prev["min_price"]) / prev["min_price"]
            if abs(move) > BIG_MOVE:
                reasons.append(f"Lowest price moved {move:+.0%} since {prev['date']} (${prev['min_price']:,} → ${cur['min_price']:,})")
        if prev["units"] and not cur["units"]:
            reasons.append(f"No units available (had {prev['units']} on {prev['date']})")
        elif prev["units"] >= 5 and cur["units"] < prev["units"] * 0.4:
            reasons.append(f"Available units dropped from {prev['units']} to {cur['units']} since {prev['date']}")
    if len(window) > 1:
        before = {unit_key(u): u["price"] for u in window[-2][1]["units"] if u["price"]}
        jumps = []
        for u in units:
            old = before.get(unit_key(u))
            if old and u["price"] and abs(u["price"] - old) / old > BIG_MOVE:
                jumps.append(f"#{u['unit_number']} ${old:,} → ${u['price']:,}")
        if jumps:
            reasons.append("Unit price jumps over 15%: " + ", ".join(jumps[:3]) + (f", +{len(jumps) - 3} more" if len(jumps) > 3 else ""))
    return reasons


# ---------- build ----------

def bed_lows(series: List[dict]) -> dict:
    """Lowest value of each by_beds price field across `series`, per bedroom label."""
    lows = defaultdict(lambda: dict.fromkeys(("min_price", "min_effective", "min_total", "min_total_net")))
    for p in series:
        for bed, b in p["by_beds"].items():
            for k in lows[bed]:
                if b.get(k) and (lows[bed][k] is None or b[k] < lows[bed][k]):
                    lows[bed][k] = b[k]
    return dict(sorted(lows.items(), key=lambda kv: bed_sort_key(kv[0])))


def delta(cur, prev):
    return None if cur is None or prev is None else cur - prev


def load_history(slug: str, snapshots: Path = SNAPSHOTS, criteria: Optional[dict] = None) -> list:
    """[(date, snapshot), ...] oldest first, with lease terms picked and specials/effective rent applied."""
    criteria = criteria if criteria is not None else load_viable_config()
    out = []
    for path in sorted(snapshots.glob(f"*/{slug}.json")):
        snap = json.loads(path.read_text())
        apply_specials(snap, path.parent.name, criteria.get("min_lease_months"))
        out.append((path.parent.name, snap))
    return out


def build_complex(cfg: dict, history: list, st: dict, criteria: Optional[dict] = None) -> Tuple[dict, Optional[dict]]:
    slug = cfg["slug"]
    stale = not st.get("ok", True)
    error = st.get("error") if stale else None
    if not history:
        return {"slug": slug, "name": cfg["name"], "url": cfg.get("website") or cfg["url"],
                "stale": True, "error": error, "history": []}, None

    prepare_history(cfg, history, criteria)
    series = [{"date": d, **metrics(s)} for d, s in history]
    latest_date, latest = history[-1]
    cur, prev = series[-1], (series[-2] if len(series) > 1 else None)
    # After a data-source switch, unit IDs change (Attain: "4705-WSH #104" -> "4705 #104"), so
    # unit tracking restarts at `unit_history_since` instead of flagging every unit new/gone.
    # Lows start there too: Attain's older source had wrong prices.
    since = str(cfg.get("unit_history_since") or "")
    low_start = max(since, (date.fromisoformat(latest_date) - timedelta(days=LOW_WINDOW_DAYS)).isoformat())
    move_in = [u["available_date"] for u in latest["units"] if u.get("available_date")]

    summary = {
        "slug": slug,
        "name": latest["name"],
        "url": latest["url"],
        "address": latest["property"].get("address"),
        "date": latest_date,
        "units": cur["units"],
        "min_price": cur["min_price"],
        "min_effective": cur["min_effective"],
        "min_total": cur["min_total"],
        "min_total_net": cur["min_total_net"],
        "total_known": cur["total_known"],
        "priced": cur["priced"],
        "price_basis": latest["price_basis"],
        "source": SOURCE_LABELS.get(cfg.get("scraper")),
        "by_beds": cur["by_beds"],
        "lows": bed_lows([p for p in series if p["date"] >= low_start] or series[-1:]),
        # How far ahead the complex lists units (undated units don't count).
        "latest_move_in": max(move_in) if move_in else None,
        "viable_units": cur["viable_units"],
        "viable_min": cur["viable_min"],
        "viable_units_delta": delta(cur["viable_units"], prev and prev["viable_units"]),
        "viable_min_delta": delta(cur["viable_min"], prev and prev["viable_min"]),
        "units_delta": delta(cur["units"], prev and prev["units"]),
        "min_price_delta": delta(cur["min_price"], prev and prev["min_price"]),
        "min_effective_delta": delta(cur["min_effective"], prev and prev["min_effective"]),
        "prev_date": prev and prev["date"],
        "stale": stale,
        "error": error,
        "history": [{"date": p["date"], "units": p["units"], "min_price": p["min_price"],
                     "min_effective": p["min_effective"], "viable_units": p["viable_units"],
                     "viable_min": p["viable_min"]} for p in series],
    }

    fp_history = defaultdict(list)
    for d, s in history:
        for fp in s["floorplans"]:
            fp_history[fp["code"]].append({
                "date": d,
                "rent_min": fp["rent_min"] if fp["units_available"] else None,
                "effective_min": fp.get("effective_min"),
                "units": fp["units_available"],
            })
    for fp in latest["floorplans"]:
        window = [p for p in fp_history[fp["code"]] if p["date"] >= low_start and p["units"]]
        # The high is the highest the plan's From price (its cheapest unit) reached, not its priciest
        # unit, so low and high bracket the same number the page lists as From.
        for name, pick in (("low", min), ("high", max)):
            fp[name] = {k: pick((p[k] for p in window if p[k]), default=None) for k in ("rent_min", "effective_min")}
    unit_window = [(d, s) for d, s in history if d >= since] or history[-1:]
    uh, gone = unit_histories(unit_window)
    checks = data_checks(unit_window, series)
    summary["checks"] = checks
    for u in latest["units"]:
        u["history"] = uh.get(unit_key(u))
    detail = {
        **latest,
        "date": latest_date,
        "dates": [d for d, _ in history],
        "bed_history": [{"date": p["date"], "by_beds": p["by_beds"]} for p in series],
        "floorplan_history": fp_history,
        "gone_units": gone,
        "history_start": unit_window[0][0],
        "checks": checks,
        "source": summary["source"],
        "stale": stale,
        "error": error,
    }
    return summary, detail


def viable_rows(summary: dict, detail: Optional[dict]) -> List[dict]:
    """Viable units of one complex for viable.json. A stale complex's last good data could list
    units that are long gone, so it contributes none (its row on the page says why)."""
    if not detail or summary.get("stale"):
        return []
    plans = {fp["code"]: fp for fp in detail["floorplans"]}
    rows = []
    for u in detail["units"]:
        if not u.get("viable"):
            continue
        fp = plans.get(u["floorplan_code"], {})
        rows.append({
            "slug": summary["slug"], "complex": summary["name"], "date": detail["date"],
            "unit_number": u["unit_number"], "building": u.get("building"), "floor": u.get("floor"),
            "floorplan_code": u["floorplan_code"], "plan": fp.get("name"), "beds": fp.get("beds"),
            "baths": fp.get("baths"), "sqft": u.get("sqft") or fp.get("sqft"),
            "available_date": u.get("available_date"), "apply_url": u.get("apply_url"),
            "price": u.get("price"), "total_price": u.get("total_price"), "effective": u.get("effective"),
            "monthly": u["monthly"], "fees_known": u["fees_known"], "lease_months": u.get("lease_months"),
            "short_term": u.get("short_term"), "lease_options": u.get("lease_options"), "quoted": u.get("quoted"),
            "incl_fees": detail.get("price_basis") == "total", "history": u.get("history"),
            "history_start": detail.get("history_start"),
        })
    return rows


# ---------- price trends ----------

TREND_BEDS = (1, 2)


def same_plan_change(prices: List[dict]) -> List[Optional[float]]:
    """Percent change since the first pull, comparing each floorplan only with itself. `prices` has
    one {plan: price} per pull; the result has one value per pull, None when nothing is listed.

    The cheapest price jumps whenever the mix of listed plans changes, so instead each plan's
    change since it was last listed is averaged (every plan counting equally) and chained onto the
    running index. A plan arriving or leaving adds nothing. What the index already moved while a
    plan was unlisted is subtracted, or a returning plan would count the same rise twice. Logs make
    the steps add up: +10% then -10% isn't zero, but the matching logs are."""
    index, last_seen, out = 0.0, {}, []
    for pull in prices:
        steps = [log(price / last_seen[plan][1]) - (index - last_seen[plan][0])
                 for plan, price in pull.items() if plan in last_seen]
        if steps:
            index += sum(steps) / len(steps)
        last_seen.update({plan: (index, price) for plan, price in pull.items()})
        out.append(round((exp(index) - 1) * 100, 1) + 0.0 if pull else None)
    return out


def complex_trends(cfg: dict, history: list, stale: bool = False) -> dict:
    """Each 1 and 2 BR floorplan's cheapest monthly cost at every pull, after specials ("net") and
    before ("listed"), plus how much the same plans changed (call prepare_history first). Plans are
    matched by name and beds, since site ids change (Columbus Station every pull, North Hill once)."""
    since = str(cfg.get("unit_history_since") or "")
    history = [(d, s) for d, s in history if d >= since]
    prices = {bed: {"net": [], "listed": []} for bed in TREND_BEDS}  # one {plan name: price} per pull
    for _, snap in history:
        plans = {fp["code"]: fp for fp in snap["floorplans"]}
        for modes in prices.values():
            for pulls in modes.values():
                pulls.append({})
        for u in snap["units"]:
            fp = plans.get(u["floorplan_code"], {})
            if fp.get("beds") not in TREND_BEDS or not u.get("monthly"):
                continue
            for mode, price in (("net", u["monthly"]), ("listed", u.get("total_price") or u["price"])):
                pull = prices[int(fp["beds"])][mode][-1]
                pull[fp["name"]] = min(price, pull.get(fp["name"], price))

    beds = {}
    for bed, modes in prices.items():
        names = sorted({name for pull in modes["net"] for name in pull})
        if not names:
            continue
        listed_now = len(modes["net"][-1])
        beds[str(bed)] = {
            "plans": [{"name": n, **{mode: [pull.get(n) for pull in pulls] for mode, pulls in modes.items()}}
                      for n in names],
            "change": {mode: next(c for c in reversed(same_plan_change(pulls)) if c is not None)
                       for mode, pulls in modes.items()},
            "since": next(d for (d, _), pull in zip(history, modes["net"]) if pull),
            "listed_now": listed_now,
            # Too few plans left to call it the complex's trend.
            "rough": listed_now <= 1 or listed_now * 2 < len(names),
        }
    return {
        "slug": cfg["slug"], "name": cfg["name"], "stale": stale, "dates": [d for d, _ in history],
        "fees_known": bool(history) and any(u.get("fees_known") for u in history[-1][1]["units"]),
        "beds": beds,
    }


def build() -> None:
    complexes = yaml.safe_load((ROOT / "complexes.yaml").read_text())["complexes"]
    status_path = ROOT / "data" / "status.json"
    status = json.loads(status_path.read_text()) if status_path.exists() else {}
    criteria = load_viable_config()
    OUT.mkdir(parents=True, exist_ok=True)

    summary, viable, trends = [], [], []
    for cfg in complexes:
        history = load_history(cfg["slug"], criteria=criteria)
        s, detail = build_complex(cfg, history, status.get(cfg["slug"], {}), criteria)
        summary.append(s)
        trends.append(complex_trends(cfg, history, s["stale"]))  # build_complex prepared the history
        viable += viable_rows(s, detail)
        if detail:
            (OUT / f"{cfg['slug']}.json").write_text(json.dumps(detail, separators=(",", ":")))

    (OUT / "summary.json").write_text(json.dumps({"complexes": summary, "viable_criteria": criteria}, indent=1))
    viable.sort(key=lambda r: r["monthly"])
    (OUT / "viable.json").write_text(json.dumps({"criteria": criteria, "units": viable}, separators=(",", ":")))
    (OUT / "trends.json").write_text(json.dumps({"complexes": trends}, separators=(",", ":")))
    print(f"Built {len(summary)} complexes, {len(viable)} viable units -> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    build()
