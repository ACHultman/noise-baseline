// Small SVG charts. No library. Colours come from CSS classes so light and dark both work.

const NS = "http://www.w3.org/2000/svg";

export function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) el.setAttribute(k, v);
  for (const c of children) el.append(c);
  return el;
}

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children) el.append(c);
  return el;
}

export const fmt = (n) => (n === null || n === undefined ? "withheld" : Math.round(n).toLocaleString("en-CA"));
export const fmt1 = (n) => (n === null || n === undefined ? "withheld" : n.toLocaleString("en-CA", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));

export function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

// One tooltip for the page. Marks carry data-tip.
const tip = () => document.getElementById("tip");
export function attachTips(root) {
  const show = (e) => {
    const mark = e.target.closest?.("[data-tip]");
    const t = tip();
    if (!mark) {
      t.hidden = true;
      return;
    }
    t.textContent = mark.getAttribute("data-tip");
    t.hidden = false;
    const box = mark.getBoundingClientRect();
    const x = e.clientX ?? box.left + box.width / 2;
    const y = e.clientY ?? box.top;
    t.style.left = `${Math.max(4, Math.min(window.innerWidth - t.offsetWidth - 4, x + 12))}px`;
    t.style.top = `${Math.max(4, y - t.offsetHeight - 10)}px`;
  };
  root.addEventListener("pointermove", show);
  root.addEventListener("pointerleave", () => (tip().hidden = true));
  root.addEventListener("focusin", show);
  root.addEventListener("focusout", () => (tip().hidden = true));
}

function axes(svg, { w, hgt, left, right, top, bottom, ymax, ticks = 4, format = fmt }) {
  for (let k = 0; k <= ticks; k++) {
    const y = top + (hgt - top - bottom) * (1 - k / ticks);
    svg.append(s("line", { class: "grid", x1: left, x2: w - right, y1: y, y2: y }));
    svg.append(s("text", { x: left - 6, y: y + 4, "text-anchor": "end" }, format((ymax * k) / ticks)));
  }
  svg.append(s("line", { class: "axis", x1: left, x2: w - right, y1: hgt - bottom, y2: hgt - bottom }));
}

/**
 * Bars, optionally stacked. data: [{ label, tip?, dim?, partial?, values: [numbers] }]
 * series: [{ name, cls }]. A stack has a 2px gap between its segments.
 */
export function barChart({ data, series, label, every = 1, ymax, height = 240, width = 720, format = fmt }) {
  const w = width, hgt = height, left = 48, right = 8, top = 10, bottom = 26;
  const svg = s("svg", { viewBox: `0 0 ${w} ${hgt}`, role: "img", "aria-label": label });
  const total = (d) => d.values.reduce((a, b) => a + (b ?? 0), 0);
  const max = niceMax(ymax ?? Math.max(1, ...data.map(total)));
  axes(svg, { w, hgt, left, right, top, bottom, ymax: max, format });
  const plotW = w - left - right, plotH = hgt - top - bottom;
  const step = plotW / data.length;
  const bw = Math.max(2, Math.min(32, step * 0.72));
  data.forEach((d, i) => {
    const x = left + i * step + (step - bw) / 2;
    let y = hgt - bottom;
    d.values.forEach((v, k) => {
      if (!v) return;
      const full = (plotH * v) / max;
      const gap = k > 0 && full > 3 ? 2 : 0;
      svg.append(s("rect", { class: `bar ${series[k].cls}${d.dim ? " dim" : ""}${d.partial ? " partial" : ""}`, x, y: y - full, width: bw, height: Math.max(0.5, full - gap), rx: Math.min(2, bw / 4) }));
      y -= full;
    });
    if (i % every === 0) svg.append(s("text", { x: x + bw / 2, y: hgt - bottom + 16, "text-anchor": "middle" }, d.label));
    svg.append(s("rect", { class: "hit", x: left + i * step, y: top, width: step, height: plotH, "data-tip": d.tip ?? `${d.label}: ${format(total(d))}` }));
  });
  return svg;
}

/** One small line chart on a given y scale. points: [{ x, y|null }] in order. */
export function sparkLine({ points, ymax, label, band, cls = "s1", tips, width = 180, height = 70 }) {
  const w = width, hgt = height, left = 4, right = 4, top = 6, bottom = 14;
  const svg = s("svg", { viewBox: `0 0 ${w} ${hgt}`, role: "img", "aria-label": label });
  const xs = points.map((p) => p.x);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const px = (x) => left + ((w - left - right) * (x - x0)) / Math.max(1, x1 - x0);
  const py = (y) => top + (hgt - top - bottom) * (1 - y / ymax);
  if (band) svg.append(s("rect", { class: "band", x: px(band[0]) - 2, y: top, width: px(band[1]) - px(band[0]) + 4, height: hgt - top - bottom }));
  svg.append(s("line", { class: "axis", x1: left, x2: w - right, y1: hgt - bottom, y2: hgt - bottom }));
  // Break the line where a value is withheld.
  let run = [];
  const flush = () => {
    if (run.length > 1) svg.append(s("polyline", { class: `line ${cls}`, points: run.map((p) => `${px(p.x).toFixed(1)},${py(p.y).toFixed(1)}`).join(" ") }));
    else if (run.length === 1) svg.append(s("circle", { class: `dot ${cls}`, cx: px(run[0].x), cy: py(run[0].y), r: 2 }));
    run = [];
  };
  for (const p of points) (p.y === null ? flush() : run.push(p));
  flush();
  svg.append(s("text", { x: left, y: hgt - 2 }, String(x0)));
  svg.append(s("text", { x: w - right, y: hgt - 2, "text-anchor": "end" }, String(x1)));
  if (tips) {
    const step = (w - left - right) / Math.max(1, points.length - 1);
    points.forEach((p, i) => svg.append(s("rect", { class: "hit", x: px(p.x) - step / 2, y: 0, width: step, height: hgt, "data-tip": tips[i] })));
  }
  return svg;
}

/** The 22 areas. values: Map(name -> number|null). Returns { svg, breaks }. */
export function choropleth({ geo, values, selected, label, describe, onSelect }) {
  const svg = s("svg", { viewBox: `-4 -4 ${geo.width + 8} ${geo.height + 8}`, role: "group", "aria-label": label });
  const known = [...values.values()].filter((v) => v !== null && v !== undefined);
  // Five equal steps, the step rounded up to two significant figures so the legend reads cleanly
  // and the top class ends just above the largest value.
  const raw = Math.max(0, ...known) / 5 || 1;
  const unit = 10 ** (Math.floor(Math.log10(raw)) - 1);
  const step = Math.ceil(raw / unit - 1e-9) * unit;
  const breaks = [1, 2, 3, 4, 5].map((k) => Number((step * k).toPrecision(6)));
  const klass = (v) => (v === null || v === undefined ? "q0" : `q${Math.min(5, 1 + breaks.findIndex((b) => v <= b))}`);
  for (const a of geo.areas) {
    const v = values.get(a.name);
    const path = s("path", {
      d: a.path,
      class: `area ${klass(v)}${selected === a.name ? " selected" : ""}`,
      tabindex: 0,
      role: "button",
      "aria-pressed": selected === a.name ? "true" : "false",
      "aria-label": describe(a.name, v),
      "data-tip": describe(a.name, v),
      "data-area": a.name,
    });
    const pick = () => onSelect(selected === a.name ? "all" : a.name);
    path.addEventListener("click", pick);
    path.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        pick();
      }
    });
    svg.append(path);
  }
  // Draw the selected outline last so neighbours do not cover it.
  const chosen = svg.querySelector(".selected");
  if (chosen) svg.append(chosen);
  return { svg, breaks };
}
