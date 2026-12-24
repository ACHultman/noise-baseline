import { parquetReadObjects } from "./vendor/hyparquet/index.js";
import { attachTips, barChart, choropleth, fmt, fmt1, h, niceMax, sparkLine } from "./charts.js";
import { MIN_CELL, run, toSql } from "./query.js";

const DATA = new URL("data/", location.href).href;
const TABLES = ["area_year", "area_year_daypart", "city_year_channel", "city_year_month", "city_year_hour", "city_year_dow", "area_era_hour", "area_facts"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const CHANNELS = [
  { name: "Phone", cls: "s1", from: ["Phone"] },
  { name: "Web form", cls: "s2", from: ["Web"] },
  { name: "Mobile app", cls: "s3", from: ["Mobile app"] },
  { name: "E-mail and other", cls: "s4", from: ["E-mail", "Other"] },
];
const FIRST_YEAR = 2011;

const $ = (id) => document.getElementById(id);
const db = {};
let manifest, geo, state;
// Every query the page has shown, for the test that replays them in DuckDB.
window.noiseBaseline = { queries: [] };

async function load() {
  const json = (name) => fetch(DATA + name).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${name}: HTTP ${r.status}`))));
  const parquet = async (name) => {
    const r = await fetch(`${DATA}${name}.parquet`);
    if (!r.ok) throw new Error(`${name}.parquet: HTTP ${r.status}`);
    db[name] = await parquetReadObjects({ file: await r.arrayBuffer() });
  };
  [manifest, geo] = await Promise.all([json("manifest.json"), json("areas.json"), ...TABLES.map(parquet)]);
}

function query(spec) {
  const rows = run(spec, db[spec.table]);
  const sql = toSql(spec, DATA);
  window.noiseBaseline.queries.push({ sql, rows });
  return { rows, sql };
}

// State lives in the URL fragment, which is not sent to any server.
function readState() {
  const p = new URLSearchParams(location.hash.slice(1));
  const last = manifest.last_complete_year;
  const year = (k, d) => {
    const v = Number(p.get(k));
    return Number.isInteger(v) && v >= FIRST_YEAR && v <= last + 1 ? v : d;
  };
  const oneOf = (k, allowed, d) => (allowed.includes(p.get(k)) ? p.get(k) : d);
  const s = {
    cat: oneOf("cat", manifest.categories.map((c) => c.key), "noise"),
    y0: year("y0", last - 2),
    y1: year("y1", last),
    part: oneOf("part", ["all", ...manifest.dayparts.map((d) => d.key)], "all"),
    area: oneOf("area", ["all", ...manifest.areas], "all"),
    measure: oneOf("measure", ["count", "resident", "other"], "count"),
  };
  if (s.y0 > s.y1) [s.y0, s.y1] = [s.y1, s.y0];
  if (s.cat === "other" && s.measure === "other") s.measure = "count";
  return s;
}

function writeState() {
  const p = new URLSearchParams(state);
  history.replaceState(null, "", `#${p}`);
}

function fillControls() {
  const opt = (value, text) => h("option", { value, text });
  $("f-cat").replaceChildren(...manifest.categories.map((c) => opt(c.key, c.label)));
  const years = [];
  for (let y = FIRST_YEAR; y <= manifest.last_complete_year + 1; y++) years.push(y);
  const label = (y) => (y > manifest.last_complete_year ? `${y} (part year)` : String(y));
  $("f-y0").replaceChildren(...years.map((y) => opt(y, label(y))));
  $("f-y1").replaceChildren(...years.map((y) => opt(y, label(y))));
  $("f-part").replaceChildren(opt("all", "Any time"), ...manifest.dayparts.map((d) => opt(d.key, d.label)));
  $("f-area").replaceChildren(opt("all", "All areas"), ...manifest.areas.map((a) => opt(a, a === "Unknown" ? "No area published" : a)));
  $("filters").addEventListener("change", () => {
    state = { cat: $("f-cat").value, y0: Number($("f-y0").value), y1: Number($("f-y1").value), part: $("f-part").value, area: $("f-area").value, measure: $("f-measure").value };
    if (state.y0 > state.y1) [state.y0, state.y1] = [state.y1, state.y0];
    writeState();
    render();
  });
  $("filters").addEventListener("submit", (e) => e.preventDefault());
}

function syncControls() {
  $("f-cat").value = state.cat;
  $("f-y0").value = state.y0;
  $("f-y1").value = state.y1;
  $("f-part").value = state.part;
  $("f-area").value = state.area;
  $("f-measure").value = state.measure;
  $("f-measure").querySelector('[value="other"]').disabled = state.cat === "other";
}

// --- pieces shared by the views

const catLabel = () => manifest.categories.find((c) => c.key === state.cat).label;
const partLabel = () => (state.part === "all" ? "" : `, ${manifest.dayparts.find((d) => d.key === state.part).label.toLowerCase()}`);
const yearsLabel = () => (state.y0 === state.y1 ? String(state.y0) : `${state.y0} to ${state.y1}`);
const partial = () => state.y1 > manifest.last_complete_year;
const areaTable = () => (state.part === "all" ? "area_year" : "area_year_daypart");
const partWhere = () => (state.part === "all" ? [] : [{ col: "daypart", op: "=", value: state.part }]);
const cell = (r) => (r.n === null ? (r.withheld ? "withheld" : "0") : fmt(r.n) + (r.withheld ? " or more" : ""));
const withheldNote = (rows) => {
  const k = rows.reduce((a, r) => a + (r.withheld ?? 0), 0);
  return k ? ` ${k} ${k === 1 ? "count is" : "counts are"} withheld because ${k === 1 ? "it is" : "they are"} below ${MIN_CELL}, so some figures are a little low.` : "";
};

function table(caption, header, rows) {
  return h(
    "div",
    { class: "table-wrap", tabindex: "0", role: "region", "aria-label": caption },
    h(
      "table",
      {},
      h("caption", { text: caption }),
      h("thead", {}, h("tr", {}, ...header.map((t) => h("th", { scope: "col", text: t })))),
      h("tbody", {}, ...rows.map((r) => h("tr", {}, ...r.map((c, i) => (i === 0 ? h("th", { scope: "row", text: c }) : h("td", { text: c })))))),
    ),
  );
}

function view({ id, title, scope, summary, chart, legend, tableEl, sqls }) {
  const sec = h("section", { class: "view", id, "aria-labelledby": `${id}-h` }, h("h2", { id: `${id}-h`, text: title }));
  if (scope) sec.append(h("p", { class: "scope", text: scope }));
  sec.append(h("p", { class: "summary", text: summary }));
  if (legend) sec.append(h("ul", { class: "legend", "aria-label": "Legend" }, ...legend.map((l) => h("li", {}, h("span", { class: `swatch ${l.cls}` }), l.name))));
  if (chart) sec.append(chart);
  if (tableEl) sec.append(h("details", {}, h("summary", { text: "Show the numbers" }), tableEl));
  sec.append(
    h(
      "details",
      { class: "query" },
      h("summary", { text: sqls.length > 1 ? "Show the queries" : "Show the query" }),
      h("p", { class: "scope", text: "This is the SQL behind the figure. Paste it into DuckDB and it reads the same published file." }),
      ...sqls.map((q) => h("pre", { class: "sql", tabindex: "0", text: q })),
    ),
  );
  return sec;
}

// --- views

function mapView() {
  const where = [{ col: "category", op: "=", value: state.cat }, { col: "year", op: "between", lo: state.y0, hi: state.y1 }, ...partWhere()];
  const main = query({ table: areaTable(), where, group: ["area"] });
  const sqls = [main.sql];
  const by = new Map(main.rows.map((r) => [r.area, r]));
  const facts = query({ table: "area_facts", columns: ["area", "population"] });
  const pop = new Map(facts.rows.map((r) => [r.area, r.population]));
  let other = null;
  if (state.measure === "resident") sqls.push(facts.sql);
  if (state.measure === "other") {
    const o = query({ table: "area_year", where: [{ col: "category", op: "=", value: "other" }, { col: "year", op: "between", lo: state.y0, hi: state.y1 }], group: ["area"] });
    other = new Map(o.rows.map((r) => [r.area, r.n]));
    sqls.push(o.sql);
  }
  const span = state.y1 - state.y0 + 1;
  const names = geo.areas.map((a) => a.name);
  const value = (name) => {
    const n = by.get(name)?.n ?? (by.get(name)?.withheld ? null : 0);
    if (n === null) return null;
    if (state.measure === "resident") return (n / span / pop.get(name)) * 1000;
    if (state.measure === "other") return other.get(name) ? (n / other.get(name)) * 1000 : null;
    return n;
  };
  const unit = { count: "requests", resident: "per 1,000 residents a year", other: "per 1,000 other requests" }[state.measure];
  const show = state.measure === "count" ? fmt : fmt1;
  const values = new Map(names.map((n) => [n, value(n)]));
  const describe = (name, v) => `${name}: ${v === null ? "withheld, fewer than " + MIN_CELL : show(v) + " " + unit}`;
  const { svg, breaks } = choropleth({
    geo,
    values,
    selected: state.area,
    label: `Map of the 22 local areas shaded by ${unit}. The same numbers are in the table below.`,
    describe,
    onSelect: (name) => {
      state.area = name;
      writeState();
      render(name);
    },
  });
  const known = names.filter((n) => values.get(n) !== null);
  const total = main.rows.filter((r) => r.area !== "Unknown").reduce((a, r) => a + (r.n ?? 0), 0);
  const unknown = by.get("Unknown")?.n ?? 0;
  const spread = known.map((n) => values.get(n));
  let summary = `${fmt(total)} requests in ${yearsLabel()}${partLabel()} across the 22 areas${unknown ? `, and ${fmt(unknown)} more with no area published` : ""}.`;
  if (known.length) summary += ` Across areas the figure runs from ${show(Math.min(...spread))} to ${show(Math.max(...spread))} ${unit}.`;
  summary += state.measure === "count" ? " Counts mostly follow population." : " Neither rate is a measure of noise: the report's section on areas says why.";
  summary += partial() ? ` ${manifest.last_complete_year + 1} is a part year, to ${manifest.data_through}.` : "";
  summary += withheldNote(main.rows);
  const legend = [{ cls: "q0", name: "Withheld" }, ...breaks.map((b, i) => ({ cls: `q${i + 1}`, name: `${show(i ? breaks[i - 1] : 0)} to ${show(b)}` }))];
  const rows = [...names, "Unknown"].map((n) => {
    const r = by.get(n) ?? { n: 0, withheld: 0 };
    const row = [n === "Unknown" ? "No area published" : n, cell(r)];
    if (state.measure !== "count") row.push(n === "Unknown" || values.get(n) === null ? "" : fmt1(values.get(n)));
    return row;
  });
  const header = ["Local area", "Requests", ...(state.measure === "count" ? [] : [unit[0].toUpperCase() + unit.slice(1)])];
  return view({
    id: "v-map",
    title: `${catLabel()} by local area`,
    scope: "Select an area on the map, or in the filter above, to follow it through the charts below. Listed alphabetically, never ranked.",
    summary,
    legend,
    chart: h("div", { class: "chart map" }, svg),
    tableEl: table(`${catLabel()} by local area, ${yearsLabel()}${partLabel()}`, header, rows),
    sqls,
  });
}

function multiplesView() {
  const where = [{ col: "category", op: "=", value: state.cat }, { col: "year", op: "between", lo: FIRST_YEAR, hi: manifest.last_complete_year }, { col: "area", op: "<>", value: "Unknown" }, ...partWhere()];
  const q = query({ table: areaTable(), where, group: ["area", "year"] });
  const facts = query({ table: "area_facts", columns: ["area", "population"] });
  const pop = new Map(facts.rows.map((r) => [r.area, r.population]));
  const perResident = state.measure !== "count";
  const years = [];
  for (let y = FIRST_YEAR; y <= manifest.last_complete_year; y++) years.push(y);
  const key = (a, y) => `${a}|${y}`;
  const by = new Map(q.rows.map((r) => [key(r.area, r.year), r]));
  const val = (a, y) => {
    const r = by.get(key(a, y));
    const n = r ? r.n : 0;
    if (n === null) return null;
    return perResident ? (n / pop.get(a)) * 1000 : n;
  };
  const names = geo.areas.map((a) => a.name);
  const ymax = niceMax(Math.max(1, ...names.flatMap((a) => years.map((y) => val(a, y) ?? 0))));
  const show = perResident ? fmt1 : fmt;
  const unit = perResident ? "per 1,000 residents" : "requests";
  const grid = h("div", { class: "multiples" });
  for (const a of names) {
    const points = years.map((y) => ({ x: y, y: val(a, y) }));
    const lastV = points.at(-1).y, firstV = points[0].y;
    grid.append(
      h(
        "figure",
        { class: a === state.area ? "selected" : null },
        h("figcaption", { text: a }),
        sparkLine({
          points,
          ymax,
          band: [Math.max(FIRST_YEAR, state.y0), Math.min(manifest.last_complete_year, state.y1)],
          label: `${a}: ${show(firstV)} ${unit} in ${years[0]}, ${show(lastV)} in ${years.at(-1)}.`,
          tips: points.map((p) => `${a}, ${p.x}: ${show(p.y)} ${unit}`),
        }),
      ),
    );
  }
  const header = ["Local area", ...years.map(String)];
  const rows = names.map((a) => [a, ...years.map((y) => (val(a, y) === null ? "withheld" : show(val(a, y))))]);
  return view({
    id: "v-areas",
    title: "Each area over time",
    scope: `${catLabel()}${partLabel()}, ${unit} per year, ${years[0]} to ${years.at(-1)}. Every panel has the same vertical scale, 0 to ${show(ymax)}. The shaded band is the years selected.`,
    summary: `${state.cat === "noise" ? "Nearly every area steps up in 2017 and 2018, when the web form and app began taking noise reports. " : ""}A step that appears in every area in the same year is a change in how requests are made or labelled, not in the areas.${withheldNote(q.rows)}`,
    chart: h("div", { class: "chart" }, grid),
    tableEl: table(`${catLabel()}${partLabel()} by area and year, ${unit}`, header, rows),
    sqls: perResident ? [q.sql, facts.sql] : [q.sql],
  });
}

function channelView() {
  const q = query({ table: "city_year_channel", where: [{ col: "category", op: "=", value: state.cat }, { col: "year", op: "between", lo: FIRST_YEAR, hi: manifest.last_complete_year + 1 }], group: ["year", "channel"] });
  const years = [...new Set(q.rows.map((r) => r.year))];
  const get = (y, names) => q.rows.filter((r) => r.year === y && names.includes(r.channel)).reduce((a, r) => a + (r.n ?? 0), 0);
  const data = years.map((y) => {
    const values = CHANNELS.map((c) => get(y, c.from));
    const isPartial = y > manifest.last_complete_year;
    return { label: String(y), values, partial: isPartial, dim: y < state.y0 || y > state.y1, tip: `${y}${isPartial ? " (part year)" : ""}: ${CHANNELS.map((c, i) => `${c.name} ${fmt(values[i])}`).join(", ")}` };
  });
  const total = (d) => d.values.reduce((a, b) => a + b, 0);
  const complete = data.filter((d) => !d.partial);
  const first = complete[0], last = complete.at(-1);
  const online = (d) => (d.values[1] + d.values[2]) / Math.max(1, total(d));
  const summary = `City-wide, ${fmt(total(first))} requests in ${first.label} and ${fmt(total(last))} in ${last.label}. The web form and app carried ${Math.round(online(first) * 100)}% of them in ${first.label} and ${Math.round(online(last) * 100)}% in ${last.label}. When a new way to report opens, counts rise whether or not anything else changed.${withheldNote(q.rows)}`;
  return view({
    id: "v-channel",
    title: "By year and by how the request arrived",
    scope: `${catLabel()}, whole city, every part of the day. Channel is published city-wide only. The last bar is a part year, to ${manifest.data_through}. Years outside the selection are faded.`,
    summary,
    legend: CHANNELS,
    chart: h("div", { class: "chart" }, barChart({ data, series: CHANNELS, label: `Stacked bars of ${catLabel().toLowerCase()} requests per year by channel. The same numbers are in the table below.`, every: 2 })),
    tableEl: table(`${catLabel()} per year by channel, whole city`, ["Year", ...CHANNELS.map((c) => c.name), "All"], data.map((d) => [d.label + (d.partial ? " (part)" : ""), ...d.values.map(fmt), fmt(total(d))])),
    sqls: [q.sql],
  });
}

function monthView() {
  const q = query({ table: "city_year_month", where: [{ col: "category", op: "=", value: state.cat }, { col: "year", op: "between", lo: state.y0, hi: state.y1 }], group: ["month"] });
  const by = new Map(q.rows.map((r) => [r.month, r.n ?? 0]));
  const data = MONTHS.map((m, i) => ({ label: m, values: [by.get(i + 1) ?? 0] }));
  const total = data.reduce((a, d) => a + d.values[0], 0);
  const hi = data.reduce((a, d) => (d.values[0] > a.values[0] ? d : a));
  const lo = data.reduce((a, d) => (d.values[0] < a.values[0] ? d : a));
  let summary = total ? `The busiest month is ${hi.label} with ${fmt(hi.values[0])} requests and the quietest is ${lo.label} with ${fmt(lo.values[0])}.` : "No requests in these years.";
  if (state.cat === "noise") summary += " Summer has open windows and people outdoors: more sound, and more people placed to hear it. The count cannot tell those apart.";
  if (partial()) summary += ` ${manifest.last_complete_year + 1} is a part year, so its last days are missing.`;
  return view({
    id: "v-month",
    title: "By month",
    scope: `${catLabel()}, whole city, ${yearsLabel()}, every part of the day.`,
    summary: summary + withheldNote(q.rows),
    chart: h("div", { class: "chart" }, barChart({ data, series: [{ name: "Requests", cls: "s1" }], label: `Bars of ${catLabel().toLowerCase()} requests by month. The same numbers are in the table below.`, height: 200 })),
    tableEl: table(`${catLabel()} by month, whole city, ${yearsLabel()}`, ["Month", "Requests"], data.map((d) => [d.label, fmt(d.values[0])])),
    sqls: [q.sql],
  });
}

function hourPanels(rowsFor, panels, labelPrefix) {
  const hours = [...Array(24).keys()];
  const series = panels.map((p) => hours.map((hr) => rowsFor(p, hr)));
  const ymax = niceMax(Math.max(1, ...series.flat()));
  const grid = h("div", { class: "multiples wide" });
  panels.forEach((p, i) => {
    const data = hours.map((hr) => ({ label: String(hr).padStart(2, "0"), values: [series[i][hr]], tip: `${p.name}, ${String(hr).padStart(2, "0")}:00 to ${String(hr).padStart(2, "0")}:59: ${fmt(series[i][hr])}` }));
    grid.append(h("figure", {}, h("figcaption", { text: p.name }), barChart({ data, series: [{ name: p.name, cls: p.cls }], ymax, every: 6, width: 360, height: 180, label: `${labelPrefix}, ${p.name}, by hour opened.` })));
  });
  return { grid, series, ymax };
}

function hourView() {
  const q = query({ table: "city_year_hour", where: [{ col: "category", op: "=", value: state.cat }, { col: "year", op: "between", lo: state.y0, hi: state.y1 }], group: ["hour", "channel"] });
  const panels = CHANNELS.slice(0, 3);
  const get = (p, hr) => q.rows.filter((r) => r.hour === hr && p.from.includes(r.channel)).reduce((a, r) => a + (r.n ?? 0), 0);
  const { grid, series } = hourPanels(get, panels, catLabel());
  const night = [22, 23, 0, 1, 2, 3, 4, 5, 6];
  const share = (v) => {
    const t = v.reduce((a, b) => a + b, 0);
    return t ? Math.round((100 * night.reduce((a, hr) => a + v[hr], 0)) / t) : 0;
  };
  const online = series[1].map((v, i) => v + series[2][i]);
  const summary = `By phone, ${share(series[0])}% of these requests were opened between 22:00 and 07:00. By web form and app, ${share(online)}%. The phone line takes almost nothing at night, so its hours show when the line is open. The online hours are when someone filed, which may be during the noise, the next morning or days later.${withheldNote(q.rows)}`;
  const hours = [...Array(24).keys()];
  return view({
    id: "v-hour",
    title: "By hour the request was opened",
    scope: `${catLabel()}, whole city, ${yearsLabel()}. One panel per channel, same vertical scale. This is the time of filing, not the time of the noise.`,
    summary,
    chart: h("div", { class: "chart" }, grid),
    tableEl: table(`${catLabel()} by hour opened and channel, whole city, ${yearsLabel()}`, ["Hour", ...panels.map((p) => p.name)], hours.map((hr) => [`${String(hr).padStart(2, "0")}:00`, ...series.map((v) => fmt(v[hr]))])),
    sqls: [q.sql],
  });
}

function dowView() {
  const q = query({ table: "city_year_dow", where: [{ col: "category", op: "=", value: state.cat }, { col: "year", op: "between", lo: state.y0, hi: state.y1 }, ...partWhere()], group: ["dow"] });
  const by = new Map(q.rows.map((r) => [r.dow, r.n ?? 0]));
  const data = DAYS.map((d, i) => ({ label: d.slice(0, 3), values: [by.get(i + 1) ?? 0], tip: `${d}: ${fmt(by.get(i + 1) ?? 0)}` }));
  const total = data.reduce((a, d) => a + d.values[0], 0);
  const weekend = total ? Math.round((100 * (data[5].values[0] + data[6].values[0])) / total) : 0;
  return view({
    id: "v-dow",
    title: "By day of the week",
    scope: `${catLabel()}, whole city, ${yearsLabel()}${partLabel()}.`,
    summary: `Saturday and Sunday hold ${weekend}% of these requests. Two days in seven is 29%.${withheldNote(q.rows)}`,
    chart: h("div", { class: "chart" }, barChart({ data, series: [{ name: "Requests", cls: "s1" }], label: `Bars of ${catLabel().toLowerCase()} requests by day of the week. The same numbers are in the table below.`, height: 200 })),
    tableEl: table(`${catLabel()} by day of the week, whole city, ${yearsLabel()}${partLabel()}`, ["Day", "Requests"], data.map((d, i) => [DAYS[i], fmt(d.values[0])])),
    sqls: [q.sql],
  });
}

function areaHourView() {
  if (state.area === "all") return null;
  const q = query({ table: "area_era_hour", where: [{ col: "category", op: "=", value: state.cat }, { col: "area", op: "=", value: state.area }], group: ["era", "hour"] });
  const panels = manifest.eras.map((e, i) => ({ name: e.label, key: e.key, cls: i ? "s2" : "s1" }));
  const row = (p, hr) => q.rows.find((r) => r.era === p.key && r.hour === hr);
  const { grid } = hourPanels((p, hr) => row(p, hr)?.n ?? 0, panels, `${catLabel()} in ${state.area}`);
  const hours = [...Array(24).keys()];
  const name = state.area === "Unknown" ? "requests with no area published" : state.area;
  return view({
    id: "v-area-hour",
    title: `${name}: by hour opened, in two eras`,
    scope: `${catLabel()}. All years in each era added together, because one area in one year is too few requests to split by hour. The year filter does not apply here.`,
    summary: `Before 2018 almost every request came by phone, between 07:00 and 22:00. The two panels differ because the ways to report differ. They do not show a change in when ${name} is noisy.${withheldNote(q.rows)}`,
    chart: h("div", { class: "chart" }, grid),
    tableEl: table(`${catLabel()} in ${name} by hour opened and era`, ["Hour", ...panels.map((p) => p.name)], hours.map((hr) => [`${String(hr).padStart(2, "0")}:00`, ...panels.map((p) => cell(row(p, hr) ?? { n: 0, withheld: 0 }))])),
    sqls: [q.sql],
  });
}

function render(focusArea) {
  window.noiseBaseline.queries.length = 0;
  syncControls();
  const cat = manifest.categories.find((c) => c.key === state.cat);
  $("category-note").textContent = cat.note;
  const views = [mapView(), multiplesView(), areaHourView(), channelView(), monthView(), hourView(), dowView()].filter(Boolean);
  $("views").replaceChildren(...views);
  if (focusArea) $("views").querySelector(`[data-area="${CSS.escape(focusArea)}"]`)?.focus();
  $("status").textContent = `Showing ${catLabel().toLowerCase()}, ${yearsLabel()}${partLabel()}, ${state.area === "all" ? "all areas" : state.area}.`;
}

try {
  await load();
  $("through").textContent = `Data through ${manifest.data_through}.`;
  $("rule").textContent = `A count from 1 to ${manifest.min_cell - 1} is never shown: it is withheld in the published files and again here. The city publishes a local area for each noise request and nothing finer, and neither does this page.`;
  fillControls();
  state = readState();
  attachTips(document.body);
  render();
  window.addEventListener("hashchange", () => {
    state = readState();
    render();
  });
  document.documentElement.dataset.ready = "true";
} catch (error) {
  $("status").replaceChildren(h("span", { class: "error", text: `The data could not be loaded (${error.message}). Try reloading the page.` }));
  document.documentElement.dataset.ready = "error";
}
