/* Apartment tracker front end. Data comes from site/data/*.json (written by build.py). */

// ---------- helpers ----------
const money = (n) => (n == null ? "—" : "$" + Math.round(n).toLocaleString("en-US"));
const fmtDate = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};
const shortDate = (iso) => new Date(iso + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
const bedKeyOrder = (k) => (k === "Studio" ? 0 : k === "Other" ? 99 : parseFloat(k));
const sortBedKeys = (keys) => [...new Set(keys)].sort((a, b) => bedKeyOrder(a) - bedKeyOrder(b));
const bedLabel = (b) => (b == null ? "—" : b === 0 ? "Studio" : `${b} BR`);
const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const seriesColor = (i) => cssVar(`--series-${(i % 8) + 1}`);
// Scraped links must be http(s): a javascript: URL would run script on click.
const safeUrl = (u) => (/^https?:\/\//i.test(String(u ?? "")) ? String(u) : null);

/** Tiny DOM builder: h("td", {class: "r"}, "text", childNode). Strings become text nodes. */
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "style") el.style.cssText = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

/** Delta badge. For prices, up is bad (red); for unit counts, up is good. */
function deltaEl(value, { isPrice = false } = {}) {
  if (value == null) return null;
  if (value === 0) return h("span", { class: "delta flat" }, "no change");
  const up = value > 0;
  const good = isPrice ? !up : up;
  const text = (up ? "▲ " : "▼ ") + (isPrice ? money(Math.abs(value)) : Math.abs(value));
  return h("span", { class: `delta ${good ? "down" : "up"}`, title: "vs previous pull" }, text);
}

/** A price, or "Call" when units are listed but the site publishes no price. */
function priceOrCall(price, units) {
  if (price == null && units) return h("span", { class: "muted", title: "Units are listed, but this site doesn't publish prices" }, "Call");
  return money(price);
}

/** "net $1,685" line shown under a listed price when specials lower it. */
function netEl(eff, listed) {
  if (eff == null || listed == null || eff >= listed) return null;
  return h("div", { class: "net", title: "Effective monthly rent after specials, spread over the lease" }, `net ${money(eff)}`);
}

const weeksLabel = (days) => (days < 7 ? `${days}d` : `${Math.round(days / 7)} wk`);

/** Chip pair that toggles a chart between listed and net (after specials) prices. */
function priceModeChips(state, onChange) {
  const row = h("div", { class: "filters", style: "margin-bottom:8px" });
  const draw = () => row.replaceChildren(...[["listed", "Listed price"], ["net", "Net of specials"]].map(([k, label]) =>
    h("button", { class: "chip", "aria-pressed": String(state.mode === k), onclick: () => { state.mode = k; draw(); onChange(); } }, label)));
  draw();
  return row;
}

function sparkline(values, { width = 90, height = 26, color = cssVar("--accent") } = {}) {
  const pts = values.map((v, i) => [i, v]).filter(([, v]) => v != null);
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", width); svg.setAttribute("height", height);
  svg.setAttribute("class", "spark"); svg.setAttribute("aria-hidden", "true");
  if (pts.length < 2) return svg;
  const ys = pts.map((p) => p[1]);
  const min = Math.min(...ys), max = Math.max(...ys), span = max - min || 1;
  const n = values.length - 1 || 1;
  const xy = pts.map(([i, v]) => [2 + (i / n) * (width - 4), height - 3 - ((v - min) / span) * (height - 6)]);
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(""));
  path.setAttribute("fill", "none"); path.setAttribute("stroke", color);
  path.setAttribute("stroke-width", "2"); path.setAttribute("stroke-linejoin", "round"); path.setAttribute("stroke-linecap", "round");
  const dot = document.createElementNS(ns, "circle");
  const [lx, ly] = xy[xy.length - 1];
  dot.setAttribute("cx", lx); dot.setAttribute("cy", ly); dot.setAttribute("r", "2.5"); dot.setAttribute("fill", color);
  svg.append(path, dot);
  return svg;
}

/** append() that skips null/false (optional elements) instead of printing "null". */
const add = (parent, ...kids) => parent.append(...kids.flat().filter((k) => k != null && k !== false));

/**
 * Tap-to-expand: a button that shows `lines` underneath it (works on phones, unlike hover tooltips).
 * Stops the click so it doesn't also toggle a floorplan row.
 */
function expander(cls, label, lines) {
  const detail = h("div", { class: "expand-detail", hidden: true }, lines.filter(Boolean).map((l) => h("div", {}, l)));
  const btn = h("button", {
    type: "button", class: `expand-btn ${cls}`, "aria-expanded": "false",
    onclick: (e) => { e.stopPropagation(); detail.hidden = !detail.hidden; btn.setAttribute("aria-expanded", String(!detail.hidden)); },
    onkeydown: (e) => e.stopPropagation(),
  }, label);
  return h("span", { class: "expander" }, btn, detail);
}

// ---------- price per sq ft ----------
const ppsf = (price, sqft) => (price != null && sqft ? price / sqft : null);
const fmtPpsf = (n) => (n == null ? "—" : "$" + n.toFixed(2));
/** Net-of-specials $/sq ft, or null when specials don't lower the price. */
const netPpsf = (price, net, sqft) => (net != null && price != null && net < price ? ppsf(net, sqft) : null);
/** "$1.85" cell content; tooltip shows the net $/sq ft when specials lower the price. */
function ppsfEl(price, net, sqft) {
  const v = ppsf(price, sqft);
  if (v == null) return h("span", { class: "muted" }, "—");
  const n = netPpsf(price, net, sqft);
  return n != null ? expander("net-btn", fmtPpsf(v), [`Net of specials: ${fmtPpsf(n)}/sq ft`]) : h("span", {}, fmtPpsf(v));
}

// ---------- unit history cells (complex page and shortlist) ----------
const availLabel = (iso, today) => (!iso ? "—" : iso <= today ? "Now" : fmtDate(iso));
/** "New", "3 wk" or "3 wk+" (units already listed when tracking started). */
function listedEl(hist, historyStart) {
  if (!hist) return "—";
  if (hist.is_new) return h("span", { class: "badge new" }, "New");
  // Units already listed at the first pull have been on the market at least this long.
  const sinceStart = hist.first_seen === historyStart;
  if (sinceStart && hist.days_listed === 0) return h("span", { class: "muted", title: "Listed when tracking started" }, "—");
  return h("span", { title: `First seen ${fmtDate(hist.first_seen)}${sinceStart ? " (when tracking started)" : ""}` },
    weeksLabel(hist.days_listed) + (sinceStart ? "+" : ""));
}
function priceChangeEl(hist) {
  if (!hist || !hist.price_changes) return h("span", { class: "muted" }, "—");
  const title = hist.price_history.map((p) => `${fmtDate(p.date)}: ${money(p.price)}`).join("\n");
  const up = hist.price_change > 0;
  return h("span", { class: `delta ${up ? "up" : "down"}`, style: "margin-left:0", title },
    `${up ? "▲" : "▼"} ${money(Math.abs(hist.price_change))}`,
    h("span", { class: "muted" }, ` (${hist.price_changes}×)`));
}

// ---------- shortlist (starred units and floorplans, per browser) ----------
// Entries: {id, kind: "unit"|"plan", slug, complex, code, unitKey?, label, lastPrice, addedAt}.
// Unit ids use build.unit_key ("building#unit"), since unit numbers repeat across buildings.
const unitKey = (u) => `${u.building || ""}#${u.unit_number}`;
const unitId = (slug, u) => `${slug}|u|${unitKey(u)}`;
const planId = (slug, code) => `${slug}|fp|${code}`;
const shortlist = (() => {
  const KEY = "apartments.shortlist.v1";
  let mem = [];  // fallback when storage is blocked (private mode, thumbnails)
  const load = () => {
    try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v : []; } catch { return mem; }
  };
  const save = (list) => { mem = list; try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* keep in memory */ } };
  return {
    all: load,
    has: (id) => load().some((e) => e.id === id),
    toggle(entry) {
      const list = load(), i = list.findIndex((e) => e.id === entry.id);
      if (i >= 0) list.splice(i, 1); else list.push({ ...entry, addedAt: new Date().toISOString().slice(0, 10) });
      save(list);
    },
    remove: (id) => save(load().filter((e) => e.id !== id)),
    /** Adds entries not already present; returns how many were new. */
    merge(entries) {
      const list = load(), have = new Set(list.map((e) => e.id));
      const fresh = entries.filter((e) => e && typeof e.id === "string" && e.slug && !have.has(e.id));
      save(list.concat(fresh));
      return fresh.length;
    },
  };
})();
const unitEntry = (d, u, plan) => ({
  id: unitId(d.slug, u), kind: "unit", slug: d.slug, complex: d.name, code: u.floorplan_code, unitKey: unitKey(u),
  label: `#${u.unit_number}${u.building ? " · Bldg " + u.building : ""}${plan ? " · " + plan.name : ""}`, lastPrice: u.price,
});
const planEntry = (d, f) => ({
  id: planId(d.slug, f.code), kind: "plan", slug: d.slug, complex: d.name, code: f.code, label: f.name, lastPrice: f.rent_min,
});

/** ☆/★ toggle. Stops the click so it doesn't also expand a floorplan row. */
function starBtn(entry, onChange) {
  const on = shortlist.has(entry.id);
  return h("button", {
    class: "star", type: "button", "aria-pressed": String(on),
    "aria-label": `${on ? "Remove" : "Add"} ${entry.complex} ${entry.label} ${on ? "from" : "to"} shortlist`,
    title: on ? "Remove from shortlist" : "Add to shortlist",
    onclick: (e) => { e.stopPropagation(); shortlist.toggle(entry); onChange(); },
    onkeydown: (e) => e.stopPropagation(),
  }, on ? "★" : "☆");
}

// Share links carry the entries as base64url JSON (?shortlist=...), to move a list between devices.
const b64url = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64url = (s) => decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/"))));
const shareUrl = () => {
  const slim = shortlist.all().map(({ addedAt, ...e }) => e);
  return `${location.origin}${location.pathname}?shortlist=${b64url(JSON.stringify(slim))}`;
};
/** Imports ?shortlist= from the URL (then strips it); returns how many entries were added, or null. */
function importSharedShortlist() {
  const params = new URLSearchParams(location.search);
  const raw = params.get("shortlist");
  if (!raw) return null;
  let added = 0;
  try { const v = JSON.parse(unb64url(raw)); if (Array.isArray(v)) added = shortlist.merge(v); } catch { added = 0; }
  params.delete("shortlist");
  const qs = params.toString();
  history.replaceState(null, "", location.pathname + (qs ? "?" + qs : "") + location.hash);
  return added;
}

// ---------- charts (Chart.js) ----------
const charts = [];
const crosshair = {
  id: "crosshair",
  afterDatasetsDraw(chart) {
    const active = chart.tooltip && chart.tooltip.getActiveElements();
    if (!active || !active.length) return;
    const x = active[0].element.x, { top, bottom } = chart.chartArea, ctx = chart.ctx;
    ctx.save(); ctx.strokeStyle = cssVar("--text-3"); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke(); ctx.restore();
  },
};

/** Line chart, one y-axis. series: [{label, colorIndex, data: [number|null]}] */
function lineChart(canvas, labels, series, { money: isMoney = true, yMin, yMax, compact = false } = {}) {
  const make = () => {
    const text2 = cssVar("--text-2"), grid = cssVar("--grid"), surface = cssVar("--surface");
    return new Chart(canvas, {
      type: "line",
      data: {
        labels: labels.map(shortDate),
        datasets: series.map((s) => ({
          label: s.label, data: s.data, spanGaps: true,
          borderColor: seriesColor(s.colorIndex), backgroundColor: seriesColor(s.colorIndex),
          borderWidth: 2, pointRadius: labels.length > 12 ? 0 : compact ? 3 : 4, pointHoverRadius: 5,
          pointBorderColor: surface, pointBorderWidth: 2, tension: 0,
        })),
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: cssVar("--surface"), titleColor: cssVar("--text-2"), bodyColor: cssVar("--text"),
            borderColor: cssVar("--border"), borderWidth: 1, padding: 10, boxWidth: 12, boxHeight: 2, usePointStyle: false,
            callbacks: { label: (c) => ` ${isMoney ? money(c.parsed.y) : c.parsed.y}  ${c.dataset.label}` },
            itemSort: (a, b) => (b.parsed.y ?? 0) - (a.parsed.y ?? 0),
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: text2, maxRotation: 0, autoSkipPadding: 16, maxTicksLimit: compact ? 3 : undefined }, border: { color: grid } },
          y: {
            grid: { color: grid }, border: { display: false },
            ticks: { color: text2, callback: (v) => (isMoney ? money(v) : v), maxTicksLimit: compact ? 3 : 5, precision: 0 },
            // Small multiples share one scale so cards compare at a glance.
            ...(yMin != null && yMax != null ? { min: yMin, max: yMax } : { grace: "10%" }),
          },
        },
      },
      plugins: [crosshair],
    });
  };
  return mountChart(canvas, make);
}

/** Draws `make()` on the canvas and remembers it, so charts can be redrawn when the color scheme flips. */
function mountChart(canvas, make) {
  // Re-drawing a canvas (e.g. listed/net toggle) replaces its chart instead of stacking a new one.
  // Drop charts whose canvas left the page (small multiples re-render their grid).
  for (let j = charts.length - 1; j >= 0; j--) {
    if (!charts[j].canvas.isConnected && charts[j].canvas !== canvas) { charts[j].chart.destroy(); charts.splice(j, 1); }
  }
  const i = charts.findIndex((c) => c.canvas === canvas);
  if (i >= 0) { charts[i].chart.destroy(); charts.splice(i, 1); }
  const entry = { canvas, make, chart: make() };
  charts.push(entry);
  return entry.chart;
}

function legendEl(series) {
  if (series.length < 2) return null;
  return h("div", { class: "legend" }, series.map((s) => h("span", { style: `--c: ${seriesColor(s.colorIndex)}` }, s.label)));
}

// Re-render charts when the color scheme flips so they pick up the dark/light tokens.
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  for (const c of charts) { c.chart.destroy(); c.chart = c.make(); }
});

async function getJSON(path) {
  const res = await fetch(path, { cache: "no-cache" });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

// ---------- overview: shortlist card ----------
/** Matches a shortlist entry to the current data; `gone` when the unit/plan (or complex) is no longer listed. */
function resolveEntry(e, d) {
  const base = { entry: e, d, gone: true };
  if (!d) return base;
  const plans = Object.fromEntries(d.floorplans.map((f) => [f.code, f]));
  if (e.kind === "plan") {
    const f = plans[e.code];
    if (!f) return base;
    return { ...base, gone: false, plan: f, empty: !f.units_available, price: f.rent_min, net: f.effective_min, total: f.total_min,
      sqft: f.sqft, available: f.earliest_available, units: f.units_available };
  }
  const u = d.units.find((x) => unitKey(x) === e.unitKey);
  if (!u) return base;
  const f = plans[u.floorplan_code] || {};
  return { ...base, gone: false, plan: f, unit: u, price: u.price, net: u.effective && u.effective.applied.length ? u.effective.rent : null,
    total: u.total_price, sqft: u.sqft || f.sqft, available: u.available_date, units: 1 };
}

async function shortlistCard() {
  const card = h("div", { class: "card stack" });
  const cache = {};  // slug -> complex data (null when it can't be loaded)
  const draw = async () => {
    const entries = shortlist.all();
    if (!entries.length) { card.hidden = true; return; }
    card.hidden = false;
    await Promise.all([...new Set(entries.map((e) => e.slug))].filter((s) => !(s in cache)).map((s) =>
      getJSON(`data/${encodeURIComponent(s)}.json`).then((d) => { cache[s] = d; }, () => { cache[s] = null; })));
    const rows = entries.map((e) => resolveEntry(e, cache[e.slug]));
    // Cheapest available first; "Call" prices, empty plans, then items no longer listed go last.
    const rank = (r) => (r.gone ? 3 : r.empty ? 2 : r.price == null ? 1 : 0);
    rows.sort((a, b) => rank(a) - rank(b) || (a.price ?? 0) - (b.price ?? 0) || a.entry.complex.localeCompare(b.entry.complex));
    const totalBasis = (r) => r.d && r.d.price_basis === "total";
    const shareBtn = h("button", { class: "chip", type: "button", onclick: async () => {
      const url = shareUrl();
      try { await navigator.clipboard.writeText(url); shareBtn.textContent = "Link copied"; setTimeout(() => { shareBtn.textContent = "Copy share link"; }, 2000); }
      catch { shareBox.replaceChildren(h("input", { class: "share-url", readonly: true, value: url, onfocus: (ev) => ev.target.select() })); shareBox.querySelector("input").focus(); }
    }, title: "Copy a link that adds these items to the shortlist in another browser" }, "Copy share link");
    const shareBox = h("div");
    card.replaceChildren(
      h("div", { class: "card-head" }, h("h2", {}, `Shortlist `, h("span", { class: "muted" }, `(${entries.length})`)), shareBtn),
      shareBox,
      h("div", { class: "table-scroll" }, h("table", {},
        h("thead", {}, h("tr", {}, h("th", {}, ""), h("th", {}, "Complex / item"), h("th", { class: "hide-sm" }, "Bed / Bath"), h("th", { class: "r hide-sm" }, "Sq ft"),
          h("th", { class: "r" }, "Price"), h("th", { class: "r", title: "Listed price per square foot; tap a value for net of specials" }, "$/sq ft"),
          h("th", {}, "Available"), h("th", { class: "hide-sm" }, "Listed"), h("th", { class: "hide-sm" }, "Price change"))),
        h("tbody", {}, rows.map((r) => {
          const e = r.entry, f = r.plan || {};
          const kindLabel = e.kind === "plan" ? `Plan ${e.label}` : `Unit ${e.label}`;
          const status = r.gone ? `No longer listed${e.lastPrice ? ` (last ${money(e.lastPrice)})` : ""}` : r.empty ? "No units available" : null;
          return h("tr", { class: r.gone || r.empty ? "dim" : "" },
            h("td", {}, starBtn(e, draw)),
            h("td", { class: "name-cell" },
              h("a", { href: `complex.html?c=${encodeURIComponent(e.slug)}` }, e.complex),
              h("div", { class: "addr" }, kindLabel, r.plan ? h("span", { class: "show-sm" }, ` · ${bedLabel(f.beds)}`) : null, status ? h("span", { class: "muted" }, ` · ${status}`) : null)),
            h("td", { class: "hide-sm" }, r.plan ? `${bedLabel(f.beds)} / ${f.baths ?? "—"} BA` : "—"),
            h("td", { class: "r num hide-sm" }, r.sqft ? r.sqft.toLocaleString() : "—"),
            h("td", { class: "r num" }, r.gone || r.empty ? "—" : [
              h("span", { title: totalBasis(r) ? "Includes required monthly fees" : null }, priceOrCall(r.price, r.units)),
              e.kind === "plan" && f.rent_max && f.rent_max !== f.rent_min ? h("span", { class: "muted small hide-sm" }, ` – ${money(f.rent_max)}`) : null,
              netEl(r.net, r.price),
              r.total && !totalBasis(r) ? h("div", { class: "muted small", title: "Base rent plus required monthly fees" }, `${money(r.total)} total`) : null]),
            h("td", { class: "r num" }, r.gone || r.empty ? "—" : ppsfEl(r.price, r.net, r.sqft)),
            h("td", {}, r.gone || r.empty ? "—" : availLabel(r.available, r.d.date)),
            h("td", { class: "hide-sm" }, r.unit ? listedEl(r.unit.history, r.d.history_start || r.d.dates[0]) : "—"),
            h("td", { class: "hide-sm" }, r.unit ? priceChangeEl(r.unit.history) : h("span", { class: "muted" }, "—")));
        })))),
      h("p", { class: "note" }, "Starred floorplans and units, saved in this browser. Prices are base rent where the site shows it. Plans show their lowest listed price. Use “Copy share link” to open this list on another device."),
    );
  };
  await draw();
  return card;
}

// ---------- small multiples (both overview pages) ----------
/**
 * Trends as small multiples: one mini chart per complex on a shared scale (no per-complex colors
 * needed). `modes`: [{id, label, key, fallback?, money?, emptyText?}], one chip each, reading
 * `key` from each complex's history. Call draw() once the card is in the page (Chart.js sizes
 * charts from their container).
 */
function trendsCard(complexes, modes) {
  const dates = [...new Set(complexes.flatMap((c) => (c.history || []).map((p) => p.date)))].sort();
  const trend = { mode: modes[0].id };
  const chips = h("div", { class: "filters" });
  const grid = h("div", { class: "multiples" });
  const draw = () => {
    const m = modes.find((x) => x.id === trend.mode);
    const isMoney = !!m.money;
    chips.replaceChildren(...modes.map((x) =>
      h("button", { class: "chip", "aria-pressed": String(trend.mode === x.id), onclick: () => { trend.mode = x.id; draw(); } }, x.label)));
    const seriesOf = (c) => {
      const byDate = Object.fromEntries((c.history || []).map((p) => [p.date, p[m.key] ?? (m.fallback ? p[m.fallback] : null)]));
      return dates.map((d) => byDate[d] ?? null);
    };
    const all = complexes.flatMap(seriesOf).filter((v) => v != null);
    const lo = Math.min(...all), hi = Math.max(...all), pad = Math.max((hi - lo) * 0.08, isMoney ? 25 : 1);
    const yMin = all.length ? Math.max(0, Math.floor((lo - pad) / (isMoney ? 50 : 1)) * (isMoney ? 50 : 1)) : undefined;
    const yMax = all.length ? Math.ceil((hi + pad) / (isMoney ? 50 : 1)) * (isMoney ? 50 : 1) : undefined;
    const pending = [];
    grid.replaceChildren(...complexes.map((c) => {
      const data = seriesOf(c);
      const latest = [...data].reverse().find((v) => v != null);
      const unpriced = isMoney && !m.emptyText && latest == null && c.units;
      const canvas = h("canvas", { role: "img", "aria-label": `${c.name}: ${m.label.toLowerCase()} over time` });
      if (!unpriced && latest != null) pending.push(() => lineChart(canvas, dates, [{ label: c.name, colorIndex: 0, data }], { money: isMoney, yMin, yMax, compact: true }));
      return h("div", { class: "mini" },
        h("div", { class: "mini-head" },
          h("a", { href: `complex.html?c=${encodeURIComponent(c.slug)}` }, c.name),
          h("span", { class: "num mini-value" }, unpriced ? "Call" : latest == null ? "—" : isMoney ? money(latest) : latest)),
        unpriced ? h("div", { class: "mini-empty muted small" }, "Prices not published")
          : latest == null ? h("div", { class: "mini-empty muted small" }, m.emptyText && (c.history || []).length ? m.emptyText : "No data yet")
          : h("div", { class: "mini-chart" }, canvas));
    }));
    pending.forEach((f) => f());
  };
  const card = h("div", { class: "card stack" },
    h("h2", {}, "Trends"), chips, grid,
    h("p", { class: "note" }, dates.length < 2
      ? "History builds up with each scheduled pull — trend lines appear after the second one. All cards share one scale."
      : "All cards share one scale, so heights compare directly across complexes."));
  return { card, draw };
}

// ---------- all units page ----------
async function renderAll() {
  const imported = importSharedShortlist();
  const { complexes } = await getJSON("data/summary.json");
  const root = document.getElementById("app");
  if (imported != null) {
    add(root, h("div", { class: "banner info" }, imported
      ? `Added ${imported} item${imported === 1 ? "" : "s"} to your shortlist from a shared link.`
      : "Everything in that shared link is already on your shortlist."));
  }

  const lastDate = complexes.map((c) => c.date).filter(Boolean).sort().pop();
  document.getElementById("updated").textContent = lastDate ? `Last pull ${fmtDate(lastDate)}` : "";

  // Totals
  const totalUnits = complexes.reduce((s, c) => s + (c.units || 0), 0);
  const cheapest = complexes.filter((c) => c.min_price != null).sort((a, b) => a.min_price - b.min_price)[0];
  add(root, 
    h("div", { class: "tiles" },
      h("div", { class: "card tile" }, h("div", { class: "label" }, "Complexes tracked"), h("div", { class: "value num" }, complexes.length)),
      h("div", { class: "card tile" }, h("div", { class: "label" }, "Units available"), h("div", { class: "value num" }, totalUnits)),
      h("div", { class: "card tile" }, h("div", { class: "label" }, "Lowest price anywhere"),
        h("div", { class: "value num" }, money(cheapest && cheapest.min_price)),
        h("div", { class: "sub" }, cheapest ? cheapest.name : "")),
      (() => {
        const best = complexes.filter((c) => c.min_effective != null).sort((a, b) => a.min_effective - b.min_effective)[0];
        return best && best.min_effective < (cheapest ? cheapest.min_price : Infinity)
          ? h("div", { class: "card tile" }, h("div", { class: "label" }, "Lowest net of specials"),
              h("div", { class: "value num" }, money(best.min_effective)), h("div", { class: "sub" }, best.name))
          : null;
      })(),
    ),
  );


  // Table: sortable; defaults to cheapest first. Price sorts use the net price when specials lower it.
  const bedKeys = sortBedKeys(complexes.flatMap((c) => Object.keys(c.by_beds || {})));
  // "base": base rent (net when specials lower it). "total": total monthly incl. required fees
  // (net of specials) where the site lists fees; otherwise falls back to base, marked.
  const priceMode = { mode: "base" };
  const baseBest = (x) => (x ? (x.min_effective ?? x.min_price ?? null) : null);
  const totalBest = (x) => (x ? (x.min_total_net ?? x.min_total ?? null) : null);
  const bestPrice = (x) => (priceMode.mode === "total" ? (totalBest(x) ?? baseBest(x)) : baseBest(x));
  const sortValue = {
    name: (c) => c.name.toLowerCase(),
    units: (c) => c.units ?? null,
    price: (c) => bestPrice(c),
    movein: (c) => c.latest_move_in ?? null,
    ...Object.fromEntries(bedKeys.map((k) => [`bed:${k}`, (c) => bestPrice((c.by_beds || {})[k])])),
  };
  const tableState = { sort: "price", dir: 1 };
  const thead = h("thead"), tbody = h("tbody"), modeChips = h("div", { class: "filters" });
  const sortTh = (key, label, cls = "", title = null) => h("th", {
    class: `sortable ${cls}`, title,
    "aria-sort": tableState.sort === key ? (tableState.dir > 0 ? "ascending" : "descending") : null,
    // Latest move-in sorts furthest out first: that's the column's point.
    onclick: () => { tableState.dir = tableState.sort === key ? -tableState.dir : key === "movein" ? -1 : 1; tableState.sort = key; drawTable(); },
  }, label);
  const noFees = () => h("div", { class: "muted small", title: "This site doesn't list its required monthly fees; showing base rent" }, "fees not listed");
  /** Price cell content for a complex or bedroom bucket in the current mode. */
  const priceCell = (x, units, { complex = false } = {}) => {
    if (priceMode.mode === "total" && x && x.min_total != null) {
      return [h("span", { title: "Total monthly: rent plus required monthly fees" }, money(x.min_total)), netEl(x.min_total_net, x.min_total)];
    }
    const showFeesNote = priceMode.mode === "total" && x && x.min_price != null;
    return [priceOrCall(x ? x.min_price : null, units), netEl(x && x.min_effective, x && x.min_price), showFeesNote ? noFees() : null,
      complex && priceMode.mode === "base" ? deltaEl(x.min_price_delta, { isPrice: true }) : null,
      complex && priceMode.mode === "base" && x.price_basis === "total" && x.min_price != null ? h("div", { class: "muted small", title: "This site only shows prices that include required monthly fees" }, "incl. fees") : null];
  };
  /** "90-day low" line under a bedroom price, in the same mode (and net of specials) as the cell. */
  const lowEl = (lo) => {
    if (!lo) return null;
    const total = priceMode.mode === "total" && lo.min_total != null;
    const listed = total ? lo.min_total : lo.min_price, net = total ? lo.min_total_net : lo.min_effective;
    if (listed == null) return null;
    // Label and amounts on separate lines keep the bedroom columns narrow enough to fit the page.
    return h("div", { class: "muted small" }, "90-day low", h("br"), money(listed), net != null && net < listed ? [h("br"), `net ${money(net)}`] : null);
  };
  const checksBadge = (c) => (c.checks && c.checks.length
    ? h("span", { class: "badge warn", style: "margin-left:8px", title: "Data looks off:\n" + c.checks.join("\n") }, "check data") : null);
  const row = (c) => h("tr", {},
    h("td", { class: "name-cell" },
      h("a", { href: `complex.html?c=${encodeURIComponent(c.slug)}` }, c.name),
      c.stale ? h("span", { class: "badge warn", style: "margin-left:8px", title: c.error || "" }, "stale") : null,
      checksBadge(c),
      h("div", { class: "addr" }, c.address || "")),
    h("td", { class: "r num" }, c.units ?? "—", deltaEl(c.units_delta)),
    h("td", { class: "r num" }, priceCell(c, c.units, { complex: true })),
    bedKeys.map((k) => {
      const b = (c.by_beds || {})[k];
      return h("td", { class: "r num hide-sm" }, b ? [h("span", {}, priceCell(b, b.units)[0], h("span", { class: "muted small" }, ` (${b.units})`)), ...priceCell(b, b.units).slice(1)] : h("span", { class: "muted" }, "—"),
        lowEl((c.lows || {})[k]));
    }),
    h("td", { class: "num" }, c.latest_move_in ? (c.latest_move_in <= c.date ? "Now" : shortDate(c.latest_move_in)) : h("span", { class: "muted" }, "—")),
    // Narrower trend and no year in Updated (the header shows it) leave room for the move-in column.
    h("td", { class: "hide-sm" }, sparkline((c.history || []).map((p) => p.min_price), { width: 70 })),
    h("td", { class: "muted small" }, c.date ? shortDate(c.date) : "—"),
  );
  const drawTable = () => {
    const val = sortValue[tableState.sort];
    const sorted = complexes.slice().sort((a, b) => {
      const av = val(a), bv = val(b);
      if (av == null && bv == null) return a.name.localeCompare(b.name);
      if (av == null) return 1; if (bv == null) return -1;  // no price / no units: always last
      return (av < bv ? -1 : av > bv ? 1 : 0) * tableState.dir;
    });
    modeChips.replaceChildren(...[["base", "Base rent"], ["total", "Total per month"]].map(([k, label]) =>
      h("button", { class: "chip", "aria-pressed": String(priceMode.mode === k), onclick: () => { priceMode.mode = k; drawTable(); } }, label)));
    thead.replaceChildren(h("tr", {},
      sortTh("name", "Complex"), sortTh("units", "Units", "r"), sortTh("price", priceMode.mode === "total" ? "Lowest total/mo" : "Lowest price", "r", "Sorted by net price when specials lower it"),
      bedKeys.map((k) => sortTh(`bed:${k}`, k, "r hide-sm", "Lowest price (units available); sorted by net price when specials lower it")),
      sortTh("movein", "Latest move-in", "wrap-head", "Latest available date among listed units"),
      h("th", { class: "hide-sm wrap-head" }, "Price trend"), h("th", {}, "Updated")));
    tbody.replaceChildren(...sorted.map(row));
  };
  drawTable();
  add(root,
    h("div", { class: "card stack" },
      h("h2", {}, "Availability"),
      modeChips,
      h("div", { class: "table-scroll" }, h("table", {}, thead, tbody)),
      h("p", { class: "note" }, "Click a column to sort; price columns sort by net price when specials lower it, and complexes without a price go last. Prices are base rent where the site shows it. Deltas compare with the previous pull. Bedroom columns show the lowest price with units available in parentheses, and under it the lowest that price has been over the last 90 days of pulls. “Latest move-in” is the furthest-out available date among a complex's listed units. “Net” is the effective monthly rent after specials (e.g. months free) spread over the lease. “Call” means the complex lists units but doesn't publish prices. “Total per month” adds the required monthly fees a site lists (e.g. trash, pest control); sites that don't list fees show base rent, marked “fees not listed”. Star ☆ floorplans or units on a complex page to build a shortlist here."),
    ),
  );

  const trends = trendsCard(complexes, [
    { id: "listed", label: "Lowest price", key: "min_price", money: true },
    { id: "net", label: "Net of specials", key: "min_effective", fallback: "min_price", money: true },
    { id: "units", label: "Units available", key: "units" },
  ]);
  add(root, trends.card);
  trends.draw();
}

// ---------- viable units page (main page) ----------
/** "1 or 2 BR under $1,900/mo" from the criteria in viable.yaml (written into the JSON by build.py). */
function criteriaText(c) {
  const beds = (c.beds || []).map((b) => bedLabel(b));
  const bedsText = beds.length > 1 ? `${beds.slice(0, -1).join(", ")} or ${beds[beds.length - 1]}` : beds[0] || "Any size";
  return `${bedsText}${c.max_monthly ? ` under ${money(c.max_monthly)}/mo` : ""}`;
}

/** The lease term a price is for ("12 mo"), flagged when it's shorter than the minimum you'd sign. */
function termEl(u, minLease) {
  if (!u.lease_months) return null;
  const short = u.short_term && minLease;
  return h("div", { class: `muted small term${short ? " short" : ""}` },
    short ? `${u.lease_months} mo (under ${minLease})` : `${u.lease_months} mo`);
}

/** Every lease term the site prices, for a unit's tap-to-expand details. `perMonth` lists the
 *  all-in monthly cost (fees and specials) instead of the listed price. */
function termLines(u, { perMonth = false, minLease } = {}) {
  const opts = u.lease_options || [];
  if (opts.length < 2) return [];
  return [
    h("div", { class: "term-head" }, perMonth ? "Per month by lease term:" : "Price by lease term:"),
    ...opts.map((o) => h("div", { class: `term-line${o.chosen ? " chosen" : ""}${o.allowed ? "" : " off"}` },
      `${o.months} mo: ${money(perMonth ? o.monthly : o.price)}`,
      o.chosen ? " ← cheapest, used here" : !o.allowed && minLease ? ` (under ${minLease} mo)` : "")),
    u.quoted && u.quoted.lease_months && u.quoted.lease_months !== u.lease_months
      ? `The site's default quote is ${money(u.quoted.price)} for ${u.quoted.lease_months} months.` : null,
  ];
}

/** How a unit's monthly amount adds up, for its tap-to-open breakdown. */
function monthlyLines(u, minLease) {
  const e = u.effective || {};
  return [
    u.incl_fees ? `Listed price (includes required fees): ${money(u.price)}` : `Base rent: ${money(u.price)}`,
    u.total_price && !u.incl_fees ? `Required monthly fees: ${money(u.total_price - u.price)}` : null,
    e.savings ? `Specials: −${money(e.savings)}/mo (${e.applied.join(", ")}, over a ${e.lease_months}-month lease${e.lease_assumed ? ", assumed" : ""})` : null,
    e.uncertain ? "Special is for select units only; ask whether this unit qualifies." : null,
    u.fees_known ? null : "This site doesn't list its required monthly fees, so they aren't included.",
    ...termLines(u, { perMonth: true, minLease }),
  ];
}

/** Monthly cost cell: the amount (tap to open its breakdown) and its lease term. The breakdown is
 *  a full-width row from breakdownRow(): opened inside this narrow cell it squeezed the column on phones. */
function monthlyEl(u, minLease, { open, onToggle }) {
  return [h("button", {
    type: "button", class: "expand-btn net-btn", "aria-expanded": String(open),
    onclick: (e) => { e.stopPropagation(); onToggle(); }, onkeydown: (e) => e.stopPropagation(),
  }, h("strong", {}, money(u.monthly))), termEl(u, minLease),
  u.fees_known ? null : h("div", { class: "muted small" }, "fees not listed")];
}
/** A full-width row under a table row, holding the details of a value tapped in that row. */
const detailRow = (colspan, lines, cls = "") => h("tr", { class: `breakdown-row ${cls}` }, h("td", { colspan },
  h("div", { class: "expand-detail" }, lines.filter(Boolean).map((l) => h("div", {}, l)))));
const breakdownRow = (u, minLease, colspan, heading) => detailRow(colspan, [heading, ...monthlyLines(u, minLease)]);

async function renderViable() {
  const imported = importSharedShortlist();
  const [{ complexes, viable_criteria: crit = {} }, { units }] = await Promise.all([getJSON("data/summary.json"), getJSON("data/viable.json")]);
  const root = document.getElementById("app");
  if (imported != null) {
    add(root, h("div", { class: "banner info" }, imported
      ? `Added ${imported} item${imported === 1 ? "" : "s"} to your shortlist from a shared link.`
      : "Everything in that shared link is already on your shortlist."));
  }
  const lastDate = complexes.map((c) => c.date).filter(Boolean).sort().pop();
  document.getElementById("updated").textContent = lastDate ? `Last pull ${fmtDate(lastDate)}` : "";
  const stale = complexes.filter((c) => c.stale);
  add(root,
    h("p", { class: "muted", style: "margin:0" }, `Showing units that fit: ${criteriaText(crit)}, after specials and with required fees where the site lists them. `,
      h("a", { href: "all.html" }, "All units →")),
    stale.length ? h("div", { class: "banner" }, `Not updated in the latest pull: ${stale.map((c) => c.name).join(", ")}. Their units aren't listed here until a pull succeeds.`) : null);

  // Tiles
  const deltas = complexes.filter((c) => !c.stale).map((c) => c.viable_units_delta).filter((v) => v != null);
  const cheapest = units[0];
  const withViable = new Set(units.map((u) => u.slug)).size;
  add(root, h("div", { class: "tiles" },
    h("div", { class: "card tile" }, h("div", { class: "label" }, "Viable units"), h("div", { class: "value num" }, units.length),
      h("div", { class: "sub" }, deltas.length ? deltaEl(deltas.reduce((a, b) => a + b, 0)) : "")),
    h("div", { class: "card tile" }, h("div", { class: "label" }, "Cheapest per month"), h("div", { class: "value num" }, cheapest ? money(cheapest.monthly) : "—"),
      h("div", { class: "sub" }, cheapest ? `${cheapest.complex} #${cheapest.unit_number}` : "")),
    h("div", { class: "card tile" }, h("div", { class: "label" }, "Complexes with viable units"), h("div", { class: "value num" }, `${withViable} / ${complexes.length}`)),
  ));

  add(root, await shortlistCard());

  // Viable units, one row per floor plan (cheapest first); tap a plan for its units. One row per
  // unit let the cheapest complex crowd out the rest (Linkhorn Bay was 63 of 96 rows on 10-26).
  const state = { beds: null, sort: "monthly", dir: 1 };
  const byPlan = new Map();
  for (const u of units) {
    const key = `${u.slug}|${u.floorplan_code}`;
    if (!byPlan.has(key)) byPlan.set(key, { key, slug: u.slug, complex: u.complex, code: u.floorplan_code, plan: u.plan, beds: u.beds, units: [] });
    byPlan.get(key).units.push(u);
  }
  const plans = [...byPlan.values()];
  for (const p of plans) {
    p.units.sort((a, b) => a.monthly - b.monthly);
    const c = p.units[0];
    p.cheapest = c; p.monthly = c.monthly; p.count = p.units.length; p.date = c.date;
    p.sqft = (p.units.find((u) => u.sqft) || {}).sqft ?? null;
    p.ppsf = ppsf(c.monthly, c.sqft || p.sqft);
    p.available_date = p.units.map((u) => u.available_date).filter(Boolean).sort()[0] ?? null;
    p.newCount = p.units.filter((u) => u.history && u.history.is_new).length;
  }
  const bedOptions = [...new Set(plans.map((p) => p.beds))].sort((a, b) => a - b);
  const filterRow = h("div", { class: "filters" }), thead = h("thead"), tbody = h("tbody");
  const columns = [
    { key: "complex", label: "Complex / plan" },
    { key: "sqft", label: "Sq ft", r: true, hideSm: true },
    { key: "monthly", label: "Per month", r: true },
    { key: "ppsf", label: "$/sq ft", r: true, hideSm: true },
    { key: "count", label: "Viable", r: true, hideSm: true },
    { key: "available_date", label: "Earliest", hideSm: true },
  ];
  const open = new Set();
  // Price breakdowns open as their own row: "<plan key>" for a plan's cheapest unit, "<plan key>|<unit key>" for a unit.
  const openPrice = new Set();
  const priceToggle = (key) => ({ open: openPrice.has(key), onToggle: () => { if (openPrice.has(key)) openPrice.delete(key); else openPrice.add(key); drawTable(); } });
  const moveIn = (iso, today) => (!iso ? "" : iso <= today ? "Now" : shortDate(iso));
  const newBadge = (n, total) => (n ? h("span", { class: "badge new" }, total === 1 ? "New" : `${n} new`) : null);
  const drawFilters = () => filterRow.replaceChildren(...[null, ...bedOptions].map((b) =>
    h("button", { class: "chip", "aria-pressed": String(state.beds === b), onclick: () => { state.beds = b; drawFilters(); drawTable(); } },
      b === null ? `All (${plans.length})` : `${bedLabel(b)} (${plans.filter((p) => p.beds === b).length})`)));
  const drawHead = () => thead.replaceChildren(h("tr", {}, h("th", {}, ""),
    columns.map((c) => h("th", {
      class: `sortable ${c.r ? "r" : ""} ${c.hideSm ? "hide-sm" : ""}`,
      "aria-sort": state.sort === c.key ? (state.dir > 0 ? "ascending" : "descending") : null,
      onclick: () => { state.dir = state.sort === c.key ? -state.dir : 1; state.sort = c.key; drawHead(); drawTable(); },
    }, c.label))));
  const unitsTable = (p) => h("table", {},
    h("thead", {}, h("tr", {}, h("th", {}, "Unit"), h("th", { class: "r" }, "Per month"),
      h("th", { class: "hide-sm" }, "Available"), h("th", { class: "hide-sm" }, "Listed"), h("th", { class: "hide-sm" }, "Price change"))),
    h("tbody", {}, p.units.flatMap((u) => [h("tr", {},
      h("td", { class: "unit-cell" }, starBtn(unitEntry({ slug: u.slug, name: u.complex }, u, { name: u.plan }), drawShortlist), `#${u.unit_number}`,
        u.building || u.floor ? h("div", { class: "muted small" }, [u.building ? `Bldg ${u.building}` : null, u.floor ? `Floor ${u.floor}` : null].filter(Boolean).join(" · ")) : null),
      // Phones show two columns, so the move-in date goes under the price.
      h("td", { class: "r num" }, monthlyEl(u, crit.min_lease_months, priceToggle(`${p.key}|${unitKey(u)}`)),
        h("div", { class: "muted small show-sm" }, moveIn(u.available_date, u.date), u.history && u.history.is_new ? [" ", newBadge(1, 1)] : null)),
      h("td", { class: "hide-sm" }, availLabel(u.available_date, u.date)),
      h("td", { class: "hide-sm" }, listedEl(u.history, u.history_start)),
      h("td", { class: "hide-sm" }, priceChangeEl(u.history))),
      openPrice.has(`${p.key}|${unitKey(u)}`) ? breakdownRow(u, crit.min_lease_months, 5) : null].filter(Boolean))));
  const drawTable = () => {
    const shown = plans.filter((p) => state.beds === null || p.beds === state.beds).sort((a, b) => {
      const av = state.sort === "complex" ? a.complex : a[state.sort], bv = state.sort === "complex" ? b.complex : b[state.sort];
      if (av == null && bv == null) return a.monthly - b.monthly;
      if (av == null) return 1; if (bv == null) return -1;
      return (av < bv ? -1 : av > bv ? 1 : a.monthly - b.monthly) * (av === bv ? 1 : state.dir);
    });
    const rows = [];
    for (const p of shown) {
      const isOpen = open.has(p.key);
      const toggle = () => { if (isOpen) open.delete(p.key); else open.add(p.key); drawTable(); };
      // Plans stay collapsed even when they hold starred units (the Shortlist card lists those); the ★ just marks them.
      const starredUnits = p.units.some((u) => shortlist.has(unitId(u.slug, u)));
      const starMark = starredUnits ? h("span", { class: "star-mark", "aria-label": "has starred units" }, " ★") : null;
      rows.push(h("tr", {
        class: `fp-row ${isOpen ? "open" : ""}`, tabindex: "0", "aria-expanded": String(isOpen),
        onclick: toggle, onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } },
      },
        h("td", { class: "fp-name" }, starBtn(planEntry({ slug: p.slug, name: p.complex }, { code: p.code, name: p.plan, rent_min: p.cheapest.price }), drawShortlist)),
        h("td", { class: "name-cell wrap-cell" },
          h("a", { href: `complex.html?c=${encodeURIComponent(p.slug)}`, onclick: (e) => e.stopPropagation() }, p.complex),
          // The plan is what each row stands for, so its name gets more weight than the usual address line.
          h("div", { class: "addr plan-line" }, h("span", { class: "plan-name" }, p.plan), ` · ${bedLabel(p.beds)}`, h("span", { class: "show-sm" }, p.sqft ? ` · ${p.sqft.toLocaleString()} sq ft` : ""))),
        h("td", { class: "r num hide-sm" }, p.sqft ? p.sqft.toLocaleString() : "—"),
        // Phones show three columns: the count and earliest move-in go under the price.
        h("td", { class: "r num" }, h("span", { class: "muted small" }, "from "), monthlyEl(p.cheapest, crit.min_lease_months, priceToggle(p.key)),
          h("div", { class: "muted small show-sm" }, `${p.count} viable`, p.available_date ? ` · ${moveIn(p.available_date, p.date)}` : "", starMark),
          p.newCount ? h("div", { class: "show-sm" }, newBadge(p.newCount, p.count)) : null),
        h("td", { class: "r num hide-sm" }, fmtPpsf(p.ppsf)),
        h("td", { class: "r num hide-sm" }, p.count, starMark && starMark.cloneNode(true), p.newCount ? [" ", newBadge(p.newCount, p.count)] : null),
        h("td", { class: "hide-sm" }, availLabel(p.available_date, p.date)),
      ));
      if (openPrice.has(p.key)) rows.push(breakdownRow(p.cheapest, crit.min_lease_months, columns.length + 1, `Cheapest unit, #${p.cheapest.unit_number}:`));
      if (isOpen) rows.push(h("tr", { class: "units-row" }, h("td", { colspan: columns.length + 1 }, unitsTable(p))));
    }
    tbody.replaceChildren(...(rows.length ? rows : [h("tr", {}, h("td", { colspan: columns.length + 1, class: "muted" }, "No units fit right now."))]));
  };
  // Starring re-renders the shortlist card in place (it's rebuilt from storage).
  let slCard = null;
  const drawShortlist = async () => { const fresh = await shortlistCard(); if (slCard) slCard.replaceWith(fresh); slCard = fresh; drawTable(); };
  slCard = root.lastElementChild;
  drawFilters(); drawHead(); drawTable();
  add(root, h("div", { class: "card stack" },
    h("h2", {}, "Viable units ", h("span", { class: "muted" }, `(${units.length} unit${units.length === 1 ? "" : "s"} in ${plans.length} plan${plans.length === 1 ? "" : "s"})`)), filterRow,
    h("div", { class: "table-scroll" }, h("table", {}, thead, tbody)),
    h("p", { class: "note" }, `One row per floor plan, showing its cheapest unit that fits; tap a plan to see its units. “Per month” is what you'd pay each month: rent after specials (spread over the lease) plus the required monthly fees the site lists. Tap an amount to see how it adds up. “Fees not listed” means the site doesn't publish its fees, so the real total is higher. Where a site prices several lease terms, each unit uses its cheapest term of ${crit.min_lease_months || 1}+ months (ties go to the shorter lease); the term shows under the amount. $/sq ft uses the monthly amount. Star ☆ a plan or a unit to add it to your shortlist; ★ after the count marks a plan with starred units.`),
  ));

  // Per complex: how many fit and the cheapest, with the same stale / check-data flags as All units.
  const byComplex = complexes.slice().sort((a, b) => (a.viable_min ?? 1e9) - (b.viable_min ?? 1e9) || a.name.localeCompare(b.name));
  add(root, h("div", { class: "card stack" },
    h("h2", {}, "By complex"),
    h("div", { class: "table-scroll" }, h("table", {},
      h("thead", {}, h("tr", {}, h("th", {}, "Complex"), h("th", { class: "r" }, "Viable"), h("th", { class: "r" }, "Cheapest/mo"), h("th", { class: "r hide-sm" }, "All units"))),
      h("tbody", {}, byComplex.map((c) => h("tr", { class: c.viable_units ? "" : "dim" },
        h("td", { class: "name-cell wrap-cell" }, h("a", { href: `complex.html?c=${encodeURIComponent(c.slug)}` }, c.name),
          c.stale ? h("span", { class: "badge warn", style: "margin-left:8px" }, "stale") : null,
          c.checks && c.checks.length ? h("span", { class: "badge warn", style: "margin-left:8px" }, "check data") : null,
          c.priced === false ? h("div", { class: "addr" }, "Doesn't publish prices") : null),
        // Unchanged deltas are left out here (no "no change"), so the table fits a phone.
        h("td", { class: "r num" }, c.stale ? "—" : (c.viable_units ?? 0), c.stale ? null : deltaEl(c.viable_units_delta || null)),
        h("td", { class: "r num" }, c.stale || c.viable_min == null ? "—" : money(c.viable_min), c.stale ? null : deltaEl(c.viable_min_delta || null, { isPrice: true })),
        h("td", { class: "r num hide-sm muted" }, c.units ?? "—")))))),
    h("p", { class: "note" }, "Deltas compare with the previous pull. “Check data” means the complex's latest data disagrees with itself; see its page, or All units."),
  ));

  const trends = trendsCard(complexes, [
    { id: "count", label: "Viable units", key: "viable_units" },
    { id: "min", label: "Cheapest per month", key: "viable_min", money: true, emptyText: "None fit" },
  ]);
  add(root, trends.card);
  trends.draw();
}

// ---------- complex detail page ----------
function describeTerms(t) {
  const parts = [];
  if (t.months_free) parts.push(`${+t.months_free.toFixed(2)} month${t.months_free === 1 ? "" : "s"} free`);
  if (t.one_time_off) parts.push(`${money(t.one_time_off)} off once`);
  if (t.monthly_off) parts.push(`${money(t.monthly_off)} off per month`);
  const beds = Object.entries(t.beds_off || {}).sort();
  if (beds.length) parts.push(beds.map(([k, v]) => `${money(v)} off once for ${k === "0" ? "studios" : k + " BR"}`).join(", "));
  const free = Object.entries(t.beds_free || {}).sort();
  if (free.length) parts.push(free.map(([k, v]) => `${+v.toFixed(2)} month${v === 1 ? "" : "s"} free for ${k === "0" ? "studios" : k + " BR"}`).join(", "));
  // The per-bedroom caveats ("$500 off 2 BR, ...", "1 month free for 3 BR") repeat what's spelled out above.
  const caveats = t.caveats.filter((c) => !(beds.length && c.startsWith("$")) && !(free.length && / free for /.test(c)));
  return `Read as: ${parts.join(" + ")}${caveats.length ? " — " + caveats.join(", ") : ""}.`;
}

/** A site-wide banner whose deadline passed before the pull (it's kept on the page, marked ended). */
const specialEnded = (t, asOf) => (t.expires && t.expires < asOf) || (t.move_in_by && t.move_in_by < asOf);
/** Site-wide banners show on a floorplan only while running and offered for its bedroom count. */
const siteWideShows = (t, f, asOf) => !specialEnded(t, asOf)
  && (!(Object.keys(t.beds_off || {}).length || Object.keys(t.beds_free || {}).length)
    || t.months_free || t.one_time_off || t.monthly_off
    || String(Math.trunc(f.beds)) in (t.beds_off || {}) || String(Math.trunc(f.beds)) in (t.beds_free || {}));

async function renderComplex() {
  const slug = new URLSearchParams(location.search).get("c");
  const root = document.getElementById("app");
  if (!slug) { add(root, h("p", {}, "No complex selected. ", h("a", { href: "./" }, "Back to viable units"))); return; }
  const [d, { complexes, viable_criteria: crit = {} }] = await Promise.all([getJSON(`data/${encodeURIComponent(slug)}.json`), getJSON("data/summary.json")]);
  const s = complexes.find((c) => c.slug === slug) || {};
  document.title = `${d.name} · Apartments`;
  document.getElementById("title").textContent = d.name;
  document.getElementById("updated").textContent = `Last pull ${fmtDate(d.date)}`;

  // Header
  add(root, 
    h("div", { class: "muted" },
      [d.property.address, d.property.phone].filter(Boolean).join(" · "), " · ",
      safeUrl(d.url) ? h("a", { href: safeUrl(d.url), target: "_blank", rel: "noopener" }, "Official site ↗") : null,
      d.source ? ` · Data: ${d.source}` : null),
    d.stale ? h("div", { class: "banner" }, `The latest pull failed (${d.error || "unknown error"}). Showing data from ${fmtDate(d.date)}.`) : null,
    d.checks && d.checks.length ? h("div", { class: "banner" },
      h("strong", {}, "Data looks off — double-check on the official site:"),
      h("ul", { style: "margin:6px 0 0 18px;padding:0" }, d.checks.map((r) => h("li", {}, r)))) : null,
  );

  const unitsByPlan = {};
  for (const u of d.units) (unitsByPlan[u.floorplan_code] ||= []).push(u);
  const today = d.date;
  const hasBuilding = d.units.some((u) => u.building), hasFloor = d.units.some((u) => u.floor);
  const hasNet = d.floorplans.some((f) => f.effective_min != null && f.effective_min < f.rent_min);
  const hasTotal = d.units.some((u) => u.total_price);
  const totalBasis = d.price_basis === "total";

  // Tiles
  const availPlans = d.floorplans.filter((f) => f.units_available > 0);
  add(root, 
    h("div", { class: "tiles" },
      h("div", { class: "card tile" }, h("div", { class: "label" }, "Viable units"), h("div", { class: "value num" }, s.viable_units ?? 0),
        h("div", { class: "sub" }, s.viable_min != null ? `from ${money(s.viable_min)}/mo` : criteriaText(crit))),
      h("div", { class: "card tile" }, h("div", { class: "label" }, "Units available"), h("div", { class: "value num" }, s.units ?? "—"), h("div", { class: "sub" }, deltaEl(s.units_delta) || "")),
      h("div", { class: "card tile" }, h("div", { class: "label" }, totalBasis ? "Lowest price (incl. fees)" : "Lowest price"),
        h("div", { class: "value num" }, s.priced === false ? "Call" : money(s.min_price)),
        h("div", { class: "sub" }, s.priced === false ? "This site doesn't publish prices" : [deltaEl(s.min_price_delta, { isPrice: true }) || "",
          netEl(s.min_effective, s.min_price), s.min_total && !totalBasis ? h("div", { class: "muted" }, `${money(s.min_total)} total/mo`) : null])),
      h("div", { class: "card tile" }, h("div", { class: "label" }, "Floorplans with availability"), h("div", { class: "value num" }, `${availPlans.length} / ${d.floorplans.length}`)),
    ),
  );

  // Filters
  const bedOptions = [...new Set(d.floorplans.map((f) => f.beds))].sort((a, b) => (a ?? 99) - (b ?? 99));
  // Viable only by default; it and "Starred only" are exclusive, so a starred unit that doesn't
  // fit is never hidden by the other filter.
  const viableCount = d.units.filter((u) => u.viable).length;
  const state = { beds: null, showAll: false, starredOnly: false, viableOnly: viableCount > 0, sort: "rent_min", dir: 1 };
  const filterRow = h("div", { class: "filters" });
  const tbody = h("tbody");
  const filterNote = h("p", { class: "note", style: "margin-top:8px" });
  const closed = new Set();  // plans the user collapsed while "Starred only" auto-opens them
  const starredCount = () => shortlist.all().filter((e) => e.slug === d.slug).length;
  const drawFilters = () => {
    const n = starredCount();
    if (!n) state.starredOnly = false;
    filterRow.replaceChildren(
      h("button", {
        class: "chip", "aria-pressed": String(state.viableOnly), disabled: !viableCount,
        onclick: () => { state.viableOnly = !state.viableOnly; if (state.viableOnly) state.starredOnly = false; drawFilters(); drawTable(); },
      }, `Viable only (${viableCount} of ${d.units.length})`),
      ...[null, ...bedOptions].map((b) =>
        h("button", { class: "chip", "aria-pressed": String(state.beds === b), onclick: () => { state.beds = b; drawFilters(); drawTable(); } }, b === null ? "All" : bedLabel(b))),
      h("button", {
        class: "chip star-chip", "aria-pressed": String(state.starredOnly), disabled: !n,
        title: n ? "Show only starred floorplans and units" : "Star ☆ a floorplan or unit to use this filter",
        onclick: () => { state.starredOnly = !state.starredOnly; if (state.starredOnly) state.viableOnly = false; closed.clear(); drawFilters(); drawTable(); },
      }, `★ Starred only${n ? ` (${n})` : ""}`),
      h("label", { class: "toggle" },
        h("input", { type: "checkbox", checked: state.showAll, disabled: state.starredOnly || state.viableOnly, onchange: (e) => { state.showAll = e.target.checked; drawTable(); } }),
        "Show plans with no availability"),
    );
  };

  // Precomputed so the generic column sort handles it; only plans with units have a current price.
  for (const f of d.floorplans) f.ppsf = f.units_available ? ppsf(f.rent_min, f.sqft) : null;
  const columns = [
    // col-* classes set fixed widths on wide screens (style.css), so filtering doesn't reflow the table.
    { key: "name", label: "Floorplan", col: "fp" },
    { key: "beds", label: "Bed / Bath", r: false, col: "bed" },
    { key: "sqft", label: "Sq ft", r: true, hideSm: true, col: "sqft" },
    { key: "rent_min", label: "From", r: true, col: "from" },
    { key: "ppsf", label: "$/sq ft", r: true, hideSm: true, col: "ppsf", title: "Lowest listed price per square foot; tap a value for net of specials" },
    hasNet && { key: "effective_min", label: "Net", r: true, col: "net" },
    { key: "units_available", label: "Units", r: true, col: "units" },
    { key: "earliest_available", label: "Earliest", r: false, col: "earliest" },
  ].filter(Boolean);
  const thead = h("thead");
  const drawHead = () => {
    thead.replaceChildren(h("tr", {},
      columns.map((c) => h("th", {
        class: `sortable col-${c.col} ${c.r ? "r" : ""} ${c.hideSm ? "hide-sm" : ""}`, title: c.title,
        "aria-sort": state.sort === c.key ? (state.dir > 0 ? "ascending" : "descending") : null,
        onclick: () => { state.dir = state.sort === c.key ? -state.dir : 1; state.sort = c.key; drawHead(); drawTable(); },
      }, c.label)),
      h("th", { class: "r hide-sm col-range" }, "90-day range"), h("th", { class: "hide-sm" }, "Specials")));
  };

  const caveatText = (t) => (t.caveats.length ? t.caveats.join(" · ") : "");
  const specialBadge = (t) => expander(`badge ${t.parsed ? "special" : ""}`,
    [t.title, t.parsed ? "" : " ?", t.caveats.length && t.parsed ? h("span", { class: "caveat" }, ` · ${caveatText(t)}`) : null],
    [t.description, t.parsed ? describeTerms(t) : "Terms not understood — not included in net rent"]);
  /** Compact badge for a site-wide banner: just this plan's discount and deadline; full text on tap. */
  const siteWideBadge = (t, f) => {
    const own = (t.beds_off || {})[String(Math.trunc(f.beds))];
    const parts = [];
    const months = (t.months_free || 0) + ((t.beds_free || {})[String(Math.trunc(f.beds))] || 0);
    if (months) parts.push(`${+months.toFixed(2)} mo free`);
    if (t.one_time_off || own) parts.push(`${money((t.one_time_off || 0) + (own || 0))} off`);
    if (t.monthly_off) parts.push(`${money(t.monthly_off)}/mo off`);
    const deadline = t.move_in_by ? `move in by ${shortDate(t.move_in_by)}` : t.expires ? `ends ${shortDate(t.expires)}` : null;
    return expander("badge special",
      [h("span", { class: "caveat" }, "Site-wide: "), parts.join(" + "), deadline ? h("span", { class: "caveat" }, ` · ${deadline}`) : null],
      ["Banner on the complex's website:", h("strong", {}, t.title), t.description, describeTerms(t)]);
  };
  const planSpecials = (f) => (f.special_terms || []).filter((t) => !t.site_wide || siteWideShows(t, f, today))
    .map((t) => (t.site_wide ? siteWideBadge(t, f) : specialBadge(t)));
  // A unit's tapped value (price by lease term, net rent, net $/sq ft) opens its details as a row under
  // the unit, one at a time per unit: inside the cell it squeezed the column to a word per line on phones.
  const openDetail = new Map();
  const detailBtn = (key, which, cls, label) => h("button", {
    type: "button", class: `expand-btn net-btn ${cls}`, "aria-expanded": String(openDetail.get(key) === which),
    onclick: (e) => { e.stopPropagation(); if (openDetail.get(key) === which) openDetail.delete(key); else openDetail.set(key, which); drawTable(); },
    onkeydown: (e) => e.stopPropagation(),
  }, label);
  const unitNetEl = (u) => {
    const e = u.effective;
    if (!e) return h("span", { class: "muted" }, "—");
    if (!e.applied.length) return detailBtn(unitKey(u), "net", "muted", "n/a");
    return detailBtn(unitKey(u), "net", "", [h("strong", {}, money(e.rent)), e.uncertain ? " *" : ""]);
  };
  const unitNetRent = (u) => (u.effective && u.effective.applied.length ? u.effective.rent : null);
  const unitPpsfEl = (u, f) => {
    const v = ppsf(u.price, u.sqft || f.sqft);
    if (v == null) return h("span", { class: "muted" }, "—");
    return netPpsf(u.price, unitNetRent(u), u.sqft || f.sqft) != null ? detailBtn(unitKey(u), "ppsf", "", fmtPpsf(v)) : fmtPpsf(v);
  };
  const unitDetailLines = (u, f, which) => {
    if (which === "price") return termLines(u, { minLease: crit.min_lease_months });
    if (which === "ppsf") return [`Net of specials: ${fmtPpsf(netPpsf(u.price, unitNetRent(u), u.sqft || f.sqft))}/sq ft`];
    const e = u.effective;
    return [
      e.applied.length ? `Applied: ${e.applied.join(", ")}` : "No specials apply",
      `${e.lease_months}-month lease${e.lease_assumed ? " (assumed)" : ""}`,
      ...e.skipped.map((x) => `Not applied — ${x}`),
      e.uncertain ? "Special is for select units only; ask whether this unit qualifies." : null,
    ];
  };
  // Unit, Price, Sq ft, $/sq ft, Available, Listed, Price change, Apply, plus the optional columns.
  const unitColumns = 8 + hasBuilding + hasFloor + hasTotal + hasNet;
  // 90-day low and high of the plan's From price (listed, and net of specials when they lowered it).
  const rangeText = (lo, hi) => (lo == null ? null : lo === hi ? `${money(lo)} (no change)` : `${money(lo)} – ${money(hi)}`);
  const listedRange = (f) => rangeText(f.low && f.low.rent_min, f.high && f.high.rent_min);
  const netRange = (f) => {
    const lo = f.low && f.low.effective_min, hi = f.high && f.high.effective_min;
    const listedLo = f.low && f.low.rent_min, listedHi = f.high && f.high.rent_min;
    return lo != null && (lo < (listedLo ?? Infinity) || hi < (listedHi ?? Infinity)) ? rangeText(lo, hi) : null;
  };
  const historyStart = d.history_start || d.dates[0];
  const open = new Set();
  const planStarred = (f) => shortlist.has(planId(d.slug, f.code));
  const unitStarred = (u) => shortlist.has(unitId(d.slug, u));
  const onStar = () => { drawFilters(); drawTable(); };
  const drawTable = () => {
    const starredOnly = state.starredOnly && starredCount() > 0;
    const viableOnly = state.viableOnly && !starredOnly;
    let plans = d.floorplans.filter((f) => (state.beds === null || f.beds === state.beds) && (starredOnly
      ? planStarred(f) || (unitsByPlan[f.code] || []).some(unitStarred)
      : viableOnly ? f.viable_units > 0 : state.showAll || f.units_available > 0));
    plans.sort((a, b) => {
      const av = a[state.sort], bv = b[state.sort];
      if (av == null && bv == null) return 0;
      if (av == null) return 1; if (bv == null) return -1;
      return (av < bv ? -1 : av > bv ? 1 : 0) * state.dir;
    });
    const rows = [];
    for (const f of plans) {
      let units = (unitsByPlan[f.code] || []).slice().sort((a, b) => (a.price ?? 1e9) - (b.price ?? 1e9));
      // Starred only: show just the starred units, unless the whole plan is starred; open plans with starred units.
      const hasStarredUnits = starredOnly && units.some(unitStarred);
      if (hasStarredUnits && !planStarred(f)) units = units.filter(unitStarred);
      if (viableOnly) units = units.filter((u) => u.viable);
      const isOpen = open.has(f.code) || (hasStarredUnits && !closed.has(f.code));
      const toggle = () => {
        if (!units.length) return;
        if (isOpen) { open.delete(f.code); closed.add(f.code); } else { open.add(f.code); closed.delete(f.code); }
        drawTable();
      };
      rows.push(h("tr", {
        class: `fp-row ${f.units_available ? "" : "unavailable"} ${units.length ? "" : "no-units"} ${isOpen ? "open" : ""}`,
        tabindex: units.length ? "0" : null, "aria-expanded": units.length ? String(isOpen) : null,
        onclick: toggle, onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } },
      },
        h("td", { class: "fp-name" }, starBtn(planEntry(d, f), onStar),
          f.image_url ? h("img", { class: "fp-thumb hide-sm", src: f.image_url, alt: "", loading: "lazy" }) : null, h("strong", {}, f.name)),
        h("td", { class: "bed-cell" }, `${bedLabel(f.beds)} / ${f.baths ?? "—"} BA`),
        h("td", { class: "r num hide-sm" }, f.sqft ? f.sqft.toLocaleString() : "—"),
        h("td", { class: "r num" }, f.units_available ? priceOrCall(f.rent_min, f.units_available) : "—",
          f.units_available && f.rent_max && f.rent_max !== f.rent_min ? h("span", { class: "muted small hide-sm" }, ` – ${money(f.rent_max)}`) : null,
          f.units_available && f.rent_min && f.lease_months ? h("div", { class: "muted small" }, `${f.lease_months} mo`) : null,
          f.units_available && f.total_min && !totalBasis ? h("div", { class: "muted small", title: "Base rent plus required monthly fees" }, `${money(f.total_min)} total`) : null,
          // Phones hide the $/sq ft column, so show it under the price instead.
          f.ppsf != null ? h("div", { class: "muted small show-sm" }, `${fmtPpsf(f.ppsf)}/sq ft`) : null,
          // Phones hide the range column, so the listed range sits under the price.
          listedRange(f) ? h("div", { class: "muted small show-sm" }, `90d ${listedRange(f)}`) : null),
        h("td", { class: "r num hide-sm" }, f.units_available ? ppsfEl(f.rent_min, f.effective_min, f.sqft) : h("span", { class: "muted" }, "—")),
        hasNet && h("td", { class: "r num" }, f.units_available && f.effective_min != null && f.effective_min < f.rent_min
          ? h("strong", { title: "Lowest effective monthly rent after specials" }, money(f.effective_min)) : h("span", { class: "muted" }, "—"),
          netRange(f) ? h("div", { class: "muted small show-sm" }, `90d ${netRange(f)}`) : null),
        h("td", { class: "r num" }, viableOnly ? [f.viable_units, h("span", { class: "muted small hide-sm" }, ` of ${f.units_available}`)] : f.units_available || h("span", { class: "muted" }, "0")),
        h("td", {}, f.units_available ? availLabel(f.earliest_available, today) : "—"),
        h("td", { class: "r num hide-sm" }, listedRange(f) ?? h("span", { class: "muted" }, "—"),
          netRange(f) ? h("div", { class: "muted small" }, `net ${netRange(f)}`) : null),
        h("td", { class: "hide-sm specials-cell" }, planSpecials(f)),
      ));
      if (isOpen) {
        const specialsSm = planSpecials(f);
        rows.push(h("tr", { class: "units-row" }, h("td", { colspan: columns.length + 2 },
          // Phones hide the Specials column, so the plan's specials lead its unit list instead.
          specialsSm.length ? h("div", { class: "show-sm specials-sm" }, specialsSm) : null,
          h("table", {},
            h("thead", {}, h("tr", {}, h("th", {}, "Unit"), hasBuilding && h("th", {}, "Building"), hasFloor && h("th", {}, "Floor"), h("th", { class: "r" }, totalBasis ? "Price (incl. fees)" : "Price"), hasTotal && h("th", { class: "r", title: "Base rent plus required monthly fees" }, "Total/mo"), hasNet && h("th", { class: "r" }, "Net"), h("th", { class: "r" }, "Sq ft"), h("th", { class: "r", title: "Listed price per square foot" }, "$/sq ft"), h("th", {}, "Available"), h("th", {}, "Listed"), h("th", {}, "Price change"), h("th", {}, ""))),
            h("tbody", {}, units.flatMap((u) => [h("tr", {},
              h("td", { class: "num unit-cell" }, starBtn(unitEntry(d, u, f), onStar), u.unit_number,
                u.viable && !viableOnly ? h("span", { class: "badge ok", style: "margin-left:6px" }, "Viable") : null), hasBuilding && h("td", {}, u.building || "—"), hasFloor && h("td", {}, u.floor || "—"),
              h("td", { class: "r num" }, (u.lease_options || []).length > 1
                ? detailBtn(unitKey(u), "price", "", money(u.price)) : priceOrCall(u.price, 1),
                termEl(u, crit.min_lease_months)),
              hasTotal && h("td", { class: "r num muted" }, u.total_price ? money(u.total_price) : "—"),
              hasNet && h("td", { class: "r num" }, unitNetEl(u)),
              h("td", { class: "r num" }, u.sqft ? u.sqft.toLocaleString() : "—"),
              h("td", { class: "r num" }, unitPpsfEl(u, f)),
              h("td", {}, availLabel(u.available_date, today)),
              h("td", {}, listedEl(u.history, historyStart)),
              h("td", { class: "num" }, priceChangeEl(u.history)),
              h("td", {}, safeUrl(u.apply_url) ? h("a", { href: safeUrl(u.apply_url), target: "_blank", rel: "noopener", onclick: (e) => e.stopPropagation() }, "Apply ↗") : ""),
            ), openDetail.has(unitKey(u)) ? detailRow(unitColumns, unitDetailLines(u, f, openDetail.get(unitKey(u))), "left") : null]))))));
      }
    }
    if (!rows.length) rows.push(h("tr", {}, h("td", { colspan: columns.length + 2, class: "muted" }, "No floorplans match.")));
    // Always says something, so toggling filters doesn't add or remove a line above the table.
    filterNote.textContent = starredOnly ? "Showing your starred floorplans and units."
      : viableOnly ? `Showing floorplans with units that fit (${criteriaText(crit)}); units listed are only those. Turn off “Viable only” to see everything.`
      : !viableCount ? `No units here fit right now (${criteriaText(crit)}).`
      : `Showing every floorplan${state.showAll ? ", including ones with nothing available" : " with units available"}. Turn on “Viable only” for units that fit (${criteriaText(crit)}).`;
    tbody.replaceChildren(...rows);
  };

  drawFilters(); drawHead(); drawTable();
  // Site-wide banners first (including ended ones, marked), then floorplan specials.
  const uniqueSpecials = [...new Map([...(d.property_special_terms || []), ...d.floorplans.flatMap((f) => f.special_terms || [])]
    .map((t) => [t.title + t.description, t])).values()];
  if (uniqueSpecials.length) {
    const lease = d.floorplans.map((f) => f.lease_months).find(Boolean);
    add(root, h("div", { class: "card stack" },
      h("h2", {}, "Current specials"),
      uniqueSpecials.map((t) => h("div", { class: "special-row" },
        h("div", {}, h("strong", {}, t.title),
          t.site_wide ? h("span", { class: "badge", style: "margin-left:8px", title: "From a banner on the complex's website; applies to every floorplan unless noted" }, "Site-wide banner") : null,
          t.site_wide && specialEnded(t, d.date) ? h("span", { class: "badge warn", style: "margin-left:6px" }, "ended — not applied") : null,
          t.parsed ? null : h("span", { class: "badge", style: "margin-left:8px" }, "not included in net rent")),
        t.description ? h("div", { class: "muted small" }, t.description) : null,
        t.parsed ? h("div", { class: "small" }, describeTerms(t)) : null)),
      h("p", { class: "note" }, d.units.some((u) => (u.lease_options || []).length > 1)
        ? "Each unit uses its cheapest lease term, and net rent spreads a discount over that unit's term (so a one-time discount can make a shorter lease the cheaper one)."
        : lease
        ? `Prices are quoted for a ${lease}-month lease, so net rent spreads the discount over ${lease} months.`
        : "The site doesn't say which lease term prices are for; net rent assumes 12 months."),
    ));
  }
  add(root, h("div", { class: "card stack" },
    h("h2", {}, "Floorplans"), filterRow, filterNote,
    h("div", { class: "table-scroll" }, h("table", { class: "fp-table" }, thead, tbody)),
    h("p", { class: "note" }, "Click a floorplan to see its available units. Star ☆ a floorplan or unit to add it to your shortlist on the overview (saved in this browser). “From” is the lowest listed price, with its lease term under it (where the site prices several terms, each unit uses its cheapest one; tap a unit's price to compare terms); “$/sq ft” is that price per square foot; “Net” is the lowest effective monthly rent after specials. Tap a special or a unit's net rent for the details (* = the special is for select units only, so confirm the unit qualifies). “90-day range” is the lowest and highest the From price has been over the last 90 days of pulls (with the net range under it when specials lowered it)."),
    totalBasis ? h("p", { class: "note" }, "This site only shows a “Total Monthly Leasing Price”, which already includes required monthly fees, so its prices run slightly higher than base rent elsewhere.") : null,
    hasTotal && !totalBasis ? h("p", { class: "note" }, "Prices are base rent. “Total/mo” adds the required monthly fees the site lists (e.g. trash, pest control).") : null,
    d.units.length && d.units.every((u) => u.price == null) ? h("p", { class: "note" }, "This site lists available units but doesn't publish prices (“Call”).") : null,
    d.gone_units && d.gone_units.length ? h("p", { class: "note" },
      `No longer listed since ${fmtDate(d.gone_units[0].last_seen)}: `,
      d.gone_units.map((g) => `${g.building ? g.building + " #" : "#"}${g.unit_number} (${money(g.last_price)})`).join(", ")) : null,
  ));

  // Price history by bedroom count (few series → readable; per-plan trends live in the table)
  const bedKeys = sortBedKeys(d.bed_history.flatMap((p) => Object.keys(p.by_beds)));
  const bedSeries = (key) => bedKeys.map((k, i) => ({
    label: k, colorIndex: i,
    data: d.bed_history.map((p) => (p.by_beds[k] ? p.by_beds[k][key] : null)),
  }));
  const series = bedSeries("min_price");
  const cxMode = { mode: "listed" };
  const canvas = h("canvas", { role: "img", "aria-label": "Lowest price over time by bedroom count" });
  add(root, h("div", { class: "card" },
    h("h2", {}, "Lowest price by bedroom count"),
    priceModeChips(cxMode, () => lineChart(canvas, d.dates, bedSeries(cxMode.mode === "net" ? "min_effective" : "min_price"))),
    legendEl(series), h("div", { class: "chart-box" }, canvas),
    d.dates.length < 2 ? h("p", { class: "note" }, "History builds up with each scheduled pull — trend lines appear after the second one.") : null,
  ));
  lineChart(canvas, d.dates, series);
}

// ---------- price trends page ----------
const DAY = 864e5;
const dayNum = (iso) => Math.round(Date.parse(iso + "T00:00:00Z") / DAY);
/** First of each month within [min, max] (day numbers), for the date axis. */
function monthTicks(min, max) {
  const out = [], d = new Date(min * DAY);
  for (let y = d.getUTCFullYear(), m = d.getUTCMonth(); ; m++) {
    const v = Date.UTC(y, m, 1) / DAY;
    if (v > max) return out;
    if (v >= min) out.push({ value: v });
  }
}

/**
 * One line per floorplan on a real date axis (pulls aren't evenly spaced). `picked` is drawn in the
 * accent color over the gray rest. Dashed where a plan wasn't listed. No tooltip: exact prices are
 * in the opened card's table.
 */
function planChart(canvas, { dates, plans, mode, picked, x, y }) {
  const xs = dates.map(dayNum), span = y[1] - y[0];
  // Round dollar labels; Chart.js's own stepSize divides the range evenly instead ($2,167).
  const step = span > 900 ? 500 : span > 400 ? 200 : 100, yTicks = [];
  for (let v = Math.ceil(y[0] / step) * step; v <= y[1]; v += step) yTicks.push({ value: v });
  return mountChart(canvas, () => {
    const text2 = cssVar("--text-2"), grid = cssVar("--grid"), surface = cssVar("--surface");
    const accent = cssVar("--accent"), gray = cssVar("--plan-line");
    return new Chart(canvas, {
      type: "line",
      data: {
        datasets: plans.map((p) => {
          const v = p[mode], on = p.name === picked, color = on ? accent : gray;
          const last = v.reduce((acc, val, i) => (val == null ? acc : i), -1);
          // A price listed for a single pull has no line to show it, so it gets a dot.
          const radius = v.map((val, i) => (val == null ? 0 : on && i === last ? 4 : v[i - 1] == null && v[i + 1] == null ? 2.5 : 0));
          return {
            label: p.name, data: v.map((val, i) => ({ x: xs[i], y: val })), spanGaps: true, order: on ? 0 : 1, clip: false,
            borderColor: color, backgroundColor: color, borderWidth: on ? 2.5 : 1.5, tension: 0,
            segment: { borderDash: (c) => (c.p0.skip || c.p1.skip || c.p1DataIndex - c.p0DataIndex > 1 ? [2, 4] : undefined) },
            pointRadius: radius, pointBorderColor: surface, pointBorderWidth: radius.map((n) => (n > 3 ? 2 : 0)),
          };
        }),
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false, events: [], layout: { padding: { right: 6 } },  // room for the last dot
        plugins: { legend: { display: false }, tooltip: { enabled: false } },
        scales: {
          x: {
            type: "linear", min: x[0], max: x[1], grid: { display: false }, border: { color: grid },
            afterBuildTicks: (axis) => { axis.ticks = monthTicks(axis.min, axis.max); },
            ticks: { color: text2, maxRotation: 0, callback: (v) => new Date(v * DAY).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }) },
          },
          y: { min: y[0], max: y[1], grid: { color: grid }, border: { display: false },
            afterBuildTicks: (axis) => { axis.ticks = yTicks.map((t) => ({ ...t })); }, ticks: { color: text2, autoSkip: false, callback: (v) => money(v) } },
        },
      },
    });
  });
}

const firstPrice = (values) => values.findIndex((v) => v != null);
const lastPrice = (values) => values.reduce((acc, v, i) => (v == null ? acc : i), -1);
/** [min, max] around the plans' prices, rounded out to $50s. */
function priceRange(plans, mode) {
  const all = plans.flatMap((p) => p[mode]).filter((v) => v != null);
  return [Math.floor((Math.min(...all) - 25) / 50) * 50, Math.ceil((Math.max(...all) + 25) / 50) * 50];
}

/** "▲ 6%" for the same floorplans' change (red up, green down). */
function trendChangeEl(pct, rough) {
  const n = Math.round(Math.abs(pct));
  const cls = n === 0 ? "flat" : pct > 0 ? "up" : "down";
  return h("span", { class: "trend-change" },
    h("span", { class: `delta ${cls}` }, n === 0 ? "0%" : `${pct > 0 ? "▲" : "▼"} ${n}%`),
    rough ? h("span", { class: "muted small" }, " rough") : null);
}

async function renderTrends() {
  const { complexes } = await getJSON("data/trends.json");
  const root = document.getElementById("app");
  const allDates = complexes.flatMap((c) => c.dates).sort();
  if (!allDates.length) { add(root, h("p", {}, "No price history yet.")); return; }
  document.getElementById("updated").textContent = `Last pull ${fmtDate(allDates[allDates.length - 1])}`;
  // From the start of the first month, so it gets a label too.
  const x = [dayNum(allDates[0].slice(0, 8) + "01"), Math.max(dayNum(allDates[allDates.length - 1]), dayNum(allDates[0]) + 7)];

  const state = { bed: "1", mode: "net", open: null, view: "chart", picked: null };
  const controls = h("div", { class: "filters" }), grid = h("div", { class: "trend-grid" }), missing = h("p", { class: "note" });

  /** Listed plans first (cheapest first), then the rest by how recently they were listed. */
  const sortedPlans = (b) => b.plans.slice().sort((p, q) => {
    const i = lastPrice(p[state.mode]), j = lastPrice(q[state.mode]);
    return j - i || p[state.mode][i] - q[state.mode][j];
  });
  const cheapestNow = (c, b) => {
    const [p] = sortedPlans(b);
    return lastPrice(p[state.mode]) === c.dates.length - 1 ? p : null;
  };

  function planList(c, plans, pick) {
    return h("div", { class: "table-scroll" }, h("table", { class: "plan-list" },
      h("thead", {}, h("tr", {}, h("th", {}, "Floorplan"), h("th", { class: "r" }, "First"), h("th", { class: "r" }, "Latest"), h("th", { class: "r" }, "Change"))),
      h("tbody", {}, plans.map((p) => {
        const v = p[state.mode], i = firstPrice(v), j = lastPrice(v), on = p.name === state.picked;
        return h("tr", { class: on ? "picked" : "", onclick: () => pick(p.name) },
          h("td", {}, h("button", { type: "button", class: "plan-pick", "aria-pressed": String(on) }, p.name),
            j < c.dates.length - 1 ? h("div", { class: "muted small" }, `last listed ${shortDate(c.dates[j])}`) : null),
          h("td", { class: "r num" }, money(v[i]), h("div", { class: "muted small" }, shortDate(c.dates[i]))),
          h("td", { class: "r num" }, money(v[j])),
          h("td", { class: "r num" }, v[j] === v[i] ? h("span", { class: "muted" }, "—")
            : h("span", { class: `delta ${v[j] > v[i] ? "up" : "down"}` }, `${v[j] > v[i] ? "▲" : "▼"} ${money(Math.abs(v[j] - v[i]))}`)));
      }))));
  }

  function priceTable(c, plans) {
    return h("div", { class: "price-table", tabindex: "0", role: "region", "aria-label": `${c.name} prices at every pull` }, h("table", {},
      h("thead", {}, h("tr", {}, h("th", {}, "Floorplan"), c.dates.map((d) => h("th", { class: "r" }, shortDate(d))))),
      h("tbody", {}, plans.map((p) => h("tr", {}, h("th", { scope: "row" }, p.name),
        p[state.mode].map((v) => h("td", { class: `r num ${v == null ? "muted" : ""}` }, v == null ? "–" : money(v))))))));
  }

  const draw = () => {
    const chip = (key, value, label) => h("button", { class: "chip", type: "button", "aria-pressed": String(state[key] === value),
      onclick: () => { if (key === "bed") state.picked = null; state[key] = value; draw(); } }, label);
    controls.replaceChildren(chip("bed", "1", "1 BR"), chip("bed", "2", "2 BR"), h("span", { class: "chip-gap" }),
      chip("mode", "net", "After specials"), chip("mode", "listed", "Listed price"));

    const shown = complexes.filter((c) => c.beds[state.bed])
      .sort((a, b) => a.beds[state.bed].change[state.mode] - b.beds[state.bed].change[state.mode]);
    const none = complexes.filter((c) => !c.beds[state.bed]).map((c) => c.name);
    missing.textContent = none.length ? `No ${state.bed} bedroom prices recorded at ${none.join(", ")}.` : "";
    const shared = shown.length ? priceRange(shown.flatMap((c) => c.beds[state.bed].plans), state.mode) : null;

    const pending = [];  // charts size themselves from their container, so draw once the cards are in the page
    grid.replaceChildren(...shown.map((c) => {
      const b = c.beds[state.bed], plans = sortedPlans(b), low = cheapestNow(c, b), isOpen = state.open === c.slug;
      const toggle = () => {
        state.open = isOpen ? null : c.slug; state.view = "chart"; state.picked = null;
        draw();
        const card = grid.querySelector(`[data-slug="${c.slug}"]`);
        card.querySelector(".trend-toggle").focus({ preventScroll: true });
        card.scrollIntoView({ block: "nearest" });
      };
      const canvas = h("canvas", { role: "img", "aria-label": `${c.name}: ${state.bed} bedroom price of each floorplan over time` });
      const head = [
        h("div", { class: "trend-head" },
          h("button", { type: "button", class: "trend-toggle", "aria-expanded": String(isOpen) }, c.name),
          trendChangeEl(b.change[state.mode], b.rough)),
        h("div", { class: "muted small" },
          low ? `Cheapest now: ${low.name}, ${money(low[state.mode][c.dates.length - 1])}` : "None listed now"),
        h("div", { class: "muted small" }, `Since ${shortDate(b.since)} · ${b.listed_now} of ${b.plans.length} plans listed now`,
          c.fees_known ? null : " · fees not listed",
          c.stale ? h("span", { class: "badge warn", style: "margin-left:6px" }, "stale") : null),
      ];
      if (!isOpen) {
        pending.push(() => planChart(canvas, { dates: c.dates, plans, mode: state.mode, picked: low && low.name, x, y: shared }));
        return h("div", { class: "card trend-card", "data-slug": c.slug, onclick: toggle }, head, h("div", { class: "trend-chart" }, canvas));
      }
      if (!plans.some((p) => p.name === state.picked)) state.picked = low ? low.name : plans[0].name;
      const view = (key, label) => h("button", { class: "chip", type: "button", "aria-pressed": String(state.view === key),
        onclick: () => { state.view = key; draw(); } }, label);
      const pick = (name) => {
        state.picked = name;
        draw();
        grid.querySelector(".plan-pick[aria-pressed=true]").focus({ preventScroll: true });
      };
      if (state.view === "chart") {
        pending.push(() => planChart(canvas, { dates: c.dates, plans, mode: state.mode, picked: state.picked, x, y: priceRange(plans, state.mode) }));
      } else {
        pending.push(() => { const box = grid.querySelector(".price-table"); box.scrollLeft = box.scrollWidth; grid.querySelector(".scroll-hint").hidden = box.scrollWidth <= box.clientWidth; });  // newest pull first
      }
      return h("div", { class: "card trend-card open", "data-slug": c.slug },
        h("div", { class: "trend-open-head", onclick: toggle }, head),
        h("div", { class: "filters", style: "margin:12px 0" }, view("chart", "Chart"), view("table", "Table"),
          h("a", { class: "small", href: `complex.html?c=${encodeURIComponent(c.slug)}` }, "Units and specials →")),
        state.view === "chart"
          ? [h("div", { class: "trend-chart" }, canvas), h("p", { class: "note" }, "Tap a floorplan to turn its line blue. Dashed means it wasn't listed."), planList(c, plans, pick)]
          : [priceTable(c, plans), h("p", { class: "note" }, "Cheapest unit of each floorplan at each pull. – means none were listed.", h("span", { class: "scroll-hint" }, " Scroll left for older pulls."))]);
    }));
    pending.forEach((f) => f());
  };

  add(root,
    h("p", { class: "muted", style: "margin:0" }, "Each line is one floorplan's cheapest unit. Blue is the cheapest plan now. ▲▼ is how much the same floorplans have changed. Tap a complex for its floorplans and exact prices."),
    controls, grid, missing,
    h("p", { class: "note" }, "Prices are monthly cost, including required fees where the site lists them, on the cheapest lease of 11 months or more. The change compares each floorplan only with itself, so a cheap plan leasing out doesn't count as an increase. “Rough” means one plan or fewer is listed now, or under half of those tracked."));
  draw();
}

// ---------- boot ----------
const page = document.body.dataset.page;
(page === "complex" ? renderComplex() : page === "all" ? renderAll() : page === "trends" ? renderTrends() : renderViable()).catch((err) => {
  console.error(err);
  document.getElementById("app").append(h("div", { class: "banner" }, `Couldn't load data: ${err.message}`));
});
