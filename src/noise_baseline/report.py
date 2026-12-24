"""Render the report, the README's findings block and the site's report page from findings.json.

Templates hold the prose. Numbers enter only through `{{ path | format }}` placeholders that
point into the findings, so the text cannot drift from the data. A test checks that the
templates contain no other figures.
"""

from __future__ import annotations

import html
import json
import re
from importlib import resources
from pathlib import Path

from markdown_it import MarkdownIt

from .categories import MIN_CELL

MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
PLACEHOLDER = re.compile(r"\{\{\s*([\w.]+)\s*(?:\|\s*(\w+))?\s*\}\}")
TABLE = re.compile(r"^\{\{ table:(\w+) \}\}$", re.M)
FIGURE = re.compile(r"^\[\[figure:(\w+)\]\]\n\n?", re.M)
README_START, README_END = "<!-- findings:start -->", "<!-- findings:end -->"


def _ordinal(n: int) -> str:
    suffix = "th" if 10 <= n % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return f"{n}{suffix}"


FORMATS = {
    None: lambda v: str(v),
    # None is a count the minimum cell rule withheld.
    "int": lambda v: "fewer than 10" if v is None else f"{round(v):,}",
    "pct": lambda v: "a share too small to publish" if v is None else f"{v * 100:.0f}%",
    "pct1": lambda v: "a share too small to publish" if v is None else f"{v * 100:.1f}%",
    "apct": lambda v: f"{abs(v) * 100:.0f}%",
    "spct2": lambda v: f"{v * 100:+.2f}%".replace("-", "minus ").replace("+", "plus "),
    "f1": lambda v: f"{v:.1f}",
    "f2": lambda v: f"{v:.2f}",
    "ratio_pct": lambda v: f"{(v - 1) * 100:.0f}%",
    "p": lambda v: "below 0.001" if v < 0.001 else f"{v:.2f}",
    "month": lambda v: f"{MONTHS[int(v[5:7]) - 1]} {v[:4]}",
    "hour": lambda v: f"{int(v):02d}:00",
    "hourend": lambda v: f"{int(v) + 1:02d}:00",
    "ordinal": lambda v: _ordinal(int(v)),
}


def lookup(data: dict, path: str):
    value = data
    for part in path.split("."):
        value = value[int(part)] if isinstance(value, list) else value[part]
    return value


def fill(template: str, data: dict) -> str:
    def replace(match: re.Match) -> str:
        path, fmt = match.group(1), match.group(2)
        if fmt not in FORMATS:
            raise KeyError(f"unknown format '{fmt}' for {path}")
        return FORMATS[fmt](lookup(data, path))

    return PLACEHOLDER.sub(replace, template)


def context(findings: dict, manifest: dict) -> dict:
    """The findings, plus the few derived values the prose needs."""
    f = json.loads(json.dumps(findings))
    r, m, c, a = f["relabel"], f["models"], f["census"], f["areas"]
    r["construction_online_lost"] = r["construction_online_may_dec_2023"] - r["construction_online_may_dec_2024"]
    r["general_online_gained"] = r["general_online_may_dec_2024"] - r["general_online_may_dec_2023"]
    r["relabelled_share"] = r["general_online_gained"] / r["construction_online_lost"]
    ratios = sorted(x["ratio"] for x in m["observed_over_expected"])
    m["ratio_second"] = ratios[-2]
    c["population_published"] = c["population_published_vancouver_csd"] + c["population_published_musqueam_2"]
    populations = sorted(x["population"] for x in a["rows"])
    a["median_population"] = (populations[10] + populations[11]) / 2
    a["standout"] = next(x for x in a["rows"] if x["area"] == m["ratio_max_area"])
    f["attribution"] = manifest["attribution"]
    return f


# Tables: (caption, header, rows). Used for Markdown and for HTML.


def _tables(f: dict) -> dict[str, tuple[str, list[str], list[list[str]]]]:
    i, pct = FORMATS["int"], FORMATS["pct"]
    yearly = [
        [str(y["year"]) + ("" if y["complete"] else f" (to {f['data_through']})"), i(y["general"]), i(y["construction"]), i(y["noise"]), i(y["noise_phone_email"]), i(y["noise_online"]), ("fewer than 10 requests" if y["noise_night_share"] is None else pct(y["noise_night_share"])), i(y["all_requests"])]
        for y in f["yearly"]
    ]
    months = [[m["name"], i(m["n"]), pct(m["share"])] for m in f["seasons"]["by_month"]]
    areas = [
        [r["area"], i(r["noise"]), i(r["population"]), f"{r['per_1000_residents']:.1f}", f"{r['other_per_1000_residents']:.0f}", f"{r['per_1000_other']:.1f}", str(r["rank_raw"]), str(r["rank_per_resident"]), str(r["rank_per_other"])]
        for r in f["areas"]["rows"]
    ]
    ratios = [[r["area"], i(r["observed"]), i(r["expected"]), f"{r['ratio']:.2f}"] for r in f["models"]["observed_over_expected"]]
    full = [[t["label"], f"{t['irr']:.2f}", f"{t['low']:.2f} to {t['high']:.2f}"] for t in f["models"]["full"]]
    w, mw = f["areas"]["window"], f["models"]["window"]
    return {
        "yearly": ("Noise requests by year, by type and channel", ["Year", "General type", "Construction type", "Both", "By phone or e-mail", "Online", "Opened at night", "All 3-1-1 requests"], yearly),
        "months": (f"Noise requests by month, {f['seasons']['window'][0]} to {f['seasons']['window'][1]}", ["Month", "Requests", "Share"], months),
        "areas": (f"Noise requests by local area, {w[0]} to {w[1]}, in alphabetical order", ["Local area", "Noise requests", "Residents, 2021", "Per 1,000 residents a year", "Other requests per 1,000 residents a year", "Per 1,000 other requests", "Rank by count", "Rank per resident", "Rank per other request"], areas),
        "ratios": (f"Noise requests against what the two-covariate model expects, {mw[0]} to {mw[1]}, in alphabetical order", ["Local area", "Requests", "Expected", "Ratio"], ratios),
        "full_model": ("The five-covariate model", ["Covariate", "Rate ratio", "95% interval"], full),
    }


def _md_table(table: tuple[str, list[str], list[list[str]]]) -> str:
    caption, header, rows = table
    lines = [f"*{caption}.*", "", "| " + " | ".join(header) + " |", "| " + " | ".join("---" for _ in header) + " |"]
    lines += ["| " + " | ".join(r) + " |" for r in rows]
    return "\n".join(lines)


def render_markdown(findings: dict, manifest: dict, *, figures: bool = False) -> str:
    f = context(findings, manifest)
    template = resources.files("noise_baseline").joinpath("templates/report.md.tmpl").read_text()
    tables = _tables(f)
    text = TABLE.sub(lambda m: _md_table(tables[m.group(1)]), template)
    text = fill(text, f)
    if not figures:
        text = FIGURE.sub("", text)
    return text


# Figures for the HTML report: plain SVG, drawn here, coloured by CSS variables.

W, H, LEFT, RIGHT, TOP, BOTTOM = 720, 300, 52, 130, 16, 34


def _nice_max(v: float) -> float:
    for step in (1, 2, 2.5, 5, 10):
        for power in range(0, 8):
            if step * 10**power >= v:
                return step * 10**power
    return v


def _axes(ymax: float, xlabels: list[tuple[float, str]], w: int = W) -> list[str]:
    out = []
    for k in range(5):
        value = ymax * k / 4
        y = TOP + (H - TOP - BOTTOM) * (1 - k / 4)
        out.append(f'<line class="grid" x1="{LEFT}" x2="{w - RIGHT}" y1="{y:.1f}" y2="{y:.1f}"/>')
        out.append(f'<text class="tick" x="{LEFT - 8}" y="{y + 4:.1f}" text-anchor="end">{value:,.0f}</text>')
    out.append(f'<line class="axis" x1="{LEFT}" x2="{w - RIGHT}" y1="{H - BOTTOM}" y2="{H - BOTTOM}"/>')
    for x, label in xlabels:
        out.append(f'<text class="tick" x="{x:.1f}" y="{H - BOTTOM + 18}" text-anchor="middle">{html.escape(label)}</text>')
    return out


def line_figure(title: str, xs: list[str], series: list[tuple[str, list[float]]], every: int = 2) -> str:
    """Lines with the series named at their right-hand ends."""
    ymax = _nice_max(max(max(v) for _, v in series))
    plot_w, plot_h = W - LEFT - RIGHT, H - TOP - BOTTOM

    def x(k: int) -> float:
        return LEFT + plot_w * k / (len(xs) - 1)

    def y(v: float) -> float:
        return TOP + plot_h * (1 - v / ymax)

    parts = _axes(ymax, [(x(k), xs[k]) for k in range(0, len(xs), every)])
    ends = sorted(((y(v[-1]), n) for n, (_, v) in enumerate(series)))
    placed: dict[int, float] = {}
    last = -100.0
    for pos, n in ends:  # keep end labels at least 14px apart
        pos = max(pos, last + 14)
        placed[n], last = pos, pos
    for n, (name, values) in enumerate(series):
        points = " ".join(f"{x(k):.1f},{y(v):.1f}" for k, v in enumerate(values))
        parts.append(f'<polyline class="line s{n + 1}" points="{points}"/>')
        parts.append(f'<circle class="dot s{n + 1}" cx="{x(len(values) - 1):.1f}" cy="{y(values[-1]):.1f}" r="4"/>')
        parts.append(f'<text class="label" x="{W - RIGHT + 10}" y="{placed[n] + 4:.1f}">{html.escape(name)}</text>')
    return f'<svg viewBox="0 0 {W} {H}" role="img" aria-label="{html.escape(title)}">' + "".join(parts) + "</svg>"


def bar_panels(title: str, panels: list[tuple[str, list[float]]], xlabels: list[str], every: int = 3) -> str:
    """Small multiples of bars on a shared scale, one panel per series."""
    ymax = _nice_max(max(max(v) for _, v in panels))
    gap, pw = 28, (W - LEFT - 20 - 28 * (len(panels) - 1)) / len(panels)
    plot_h = H - TOP - BOTTOM - 16
    parts = []
    for k in range(5):
        yy = TOP + 16 + plot_h * (1 - k / 4)
        parts.append(f'<line class="grid" x1="{LEFT}" x2="{W - 20}" y1="{yy:.1f}" y2="{yy:.1f}"/>')
        parts.append(f'<text class="tick" x="{LEFT - 8}" y="{yy + 4:.1f}" text-anchor="end">{ymax * k / 4:,.0f}</text>')
    for n, (name, values) in enumerate(panels):
        x0 = LEFT + n * (pw + gap)
        bw = pw / len(values)
        parts.append(f'<text class="label" x="{x0:.1f}" y="{TOP + 6}">{html.escape(name)}</text>')
        for k, v in enumerate(values):
            h = plot_h * v / ymax
            parts.append(f'<rect class="bar s{n + 1}" x="{x0 + k * bw + 1:.1f}" y="{TOP + 16 + plot_h - h:.1f}" width="{bw - 2:.1f}" height="{h:.1f}"/>')
            if k % every == 0:
                parts.append(f'<text class="tick" x="{x0 + (k + 0.5) * bw:.1f}" y="{H - BOTTOM + 18}" text-anchor="middle">{html.escape(xlabels[k])}</text>')
        parts.append(f'<line class="axis" x1="{x0:.1f}" x2="{x0 + pw:.1f}" y1="{TOP + 16 + plot_h}" y2="{TOP + 16 + plot_h}"/>')
    return f'<svg viewBox="0 0 {W} {H}" role="img" aria-label="{html.escape(title)}">' + "".join(parts) + "</svg>"


def _figures(f: dict, extra: dict) -> dict[str, tuple[str, str, str]]:
    """name -> (caption, svg, one-sentence summary)."""
    years = [y for y in f["yearly"] if y["complete"]]
    xs = [str(y["year"]) for y in years]
    c, h, r = f["channel"], f["hours"], f["relabel"]
    yearly_svg = line_figure(
        "Noise requests per year by channel",
        xs,
        [("Online", [y["noise_online"] for y in years]), ("Phone or e-mail", [y["noise_phone_email"] for y in years]), ("All channels", [y["noise"] for y in years])],
    )
    months = extra["type_months"]
    types_svg = line_figure(
        "Noise requests per month by type, 2023 and 2024",
        [m["label"] for m in months],
        [("General type", [m["general"] for m in months]), ("Construction type", [m["construction"] for m in months]), ("Both", [m["general"] + m["construction"] for m in months])],
        every=3,
    )
    hours_svg = bar_panels(
        "Noise requests by hour opened, phone and online",
        [("By phone", extra["hours_phone"]), ("Online (web form and app)", extra["hours_online"])],
        [f"{k:02d}" for k in range(24)],
    )
    return {
        "yearly": (
            f"Noise requests per year by how they arrived, {xs[0]} to {xs[-1]}.",
            yearly_svg,
            f"Phone and e-mail requests peak in 2016 and 2017 at {FORMATS['int'](c['phone_email_2016'])} a year and then fall. Online requests start in 2017 and reach {FORMATS['int'](c['online_2019'])} by 2019. The total follows the online line.",
        ),
        "types": (
            "Noise requests per month under each type, January 2023 to December 2024.",
            types_svg,
            f"In May 2024 the construction type drops and the general type rises above its 2023 level. The sum falls {FORMATS['apct'](r['noise_change'])} over the year.",
        ),
        "hours": (
            f"Noise requests by the hour they were opened, {h['window'][0]} to {h['window'][1]}, on one scale.",
            hours_svg,
            f"Phone requests sit between 07:00 and 22:00 and peak at {FORMATS['hour'](h['phone_peak_hour'])}. Online requests are opened at every hour and peak at {FORMATS['hour'](h['online_peak_hour'])}. An hour with fewer than 10 requests is drawn as empty.",
        ),
    }


def figure_data(con) -> dict:
    """The few series the report's figures need beyond the findings. Whole-city counts only."""
    from .analysis import MODEL_FIRST_YEAR
    from .categories import CONSTRUCTION_NOISE_TYPE, GENERAL_NOISE_TYPE

    rows = con.execute(
        "select year, month, count(*) filter (type = ?), count(*) filter (type = ?) from requests"
        " where category = 'noise' and year in (2023, 2024) group by 1, 2 order by 1, 2",
        [GENERAL_NOISE_TYPE, CONSTRUCTION_NOISE_TYPE],
    ).fetchall()
    last = con.execute("select max(year) - 1 from requests").fetchone()[0]
    hours = dict(
        ((c, h), n)
        for c, h, n in con.execute(
            "select case when channel_group = 'Phone' then 'phone' else 'online' end, hour, count(*) from requests"
            " where category = 'noise' and channel_group in ('Phone', 'Web', 'Mobile app') and year between ? and ? group by 1, 2",
            [MODEL_FIRST_YEAR, last],
        ).fetchall()
    )
    def gate(n: int) -> int:
        return 0 if 0 < n < MIN_CELL else n

    return {
        "type_months": [{"label": f"{MONTHS[m - 1][:3]} {y}", "general": gate(g), "construction": gate(c)} for y, m, g, c in rows],
        # An hour with 1 to 9 requests is drawn as empty, like every other small count.
        "hours_phone": [gate(hours.get(("phone", h), 0)) for h in range(24)],
        "hours_online": [gate(hours.get(("online", h), 0)) for h in range(24)],
    }


def render_html(findings: dict, manifest: dict) -> str:
    f = context(findings, manifest)
    figures = _figures(f, findings["figure_data"])
    tables = _tables(f)
    md = MarkdownIt("commonmark").enable("table")
    text = render_markdown(findings, manifest, figures=True)

    def table_html(name: str) -> str:
        caption, header, rows = tables[name]
        head = "".join(f'<th scope="col">{html.escape(h)}</th>' for h in header)
        body = "".join("<tr>" + "".join((f'<th scope="row">{html.escape(c)}</th>' if k == 0 else f"<td>{html.escape(c)}</td>") for k, c in enumerate(r)) + "</tr>" for r in rows)
        return f'<div class="table-wrap" tabindex="0" role="region" aria-label="{html.escape(caption)}"><table><caption>{html.escape(caption)}</caption><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table></div>'

    # Swap the Markdown tables that came from table directives for captioned HTML tables.
    for name in tables:
        text = text.replace(_md_table(tables[name]), f"[[table:{name}]]")
    body = md.render(text)
    for name in tables:
        body = body.replace(f"<p>[[table:{name}]]</p>", table_html(name))
    for name, (caption, svg, summary) in figures.items():
        body = body.replace(
            f"<p>[[figure:{name}]]</p>",
            f'<figure class="viz-root">{svg}<figcaption>{html.escape(caption)} {html.escape(summary)} The numbers are in the table below.</figcaption></figure>',
        )
    if "[[" in body:
        raise RuntimeError("a figure or table marker was left in the report page")
    # Tables written directly in the template get a scrolling wrapper with its own name.
    plain = iter(range(1, 100))
    body = re.sub(
        r"(?<!</caption>)(?<!\">)<table>\n<thead>",
        lambda m: f'<div class="table-wrap" tabindex="0" role="region" aria-label="Table {next(plain)} in the text"><table>\n<thead>',
        body,
    )
    body = body.replace("</tbody>\n</table>\n", "</tbody>\n</table></div>\n")
    page = resources.files("noise_baseline").joinpath("templates/report.html.tmpl").read_text()
    return page.replace("<!--BODY-->", body).replace("<!--THROUGH-->", html.escape(findings["data_through"]))


def readme_block(findings: dict, manifest: dict) -> str:
    template = resources.files("noise_baseline").joinpath("templates/readme-findings.md.tmpl").read_text()
    return fill(template, context(findings, manifest)).strip()


def update_readme(readme: str, block: str) -> str:
    start, end = readme.index(README_START) + len(README_START), readme.index(README_END)
    return readme[:start] + "\n" + block + "\n" + readme[end:]


def render_all(root: Path, site_dir: Path, findings: dict, manifest: dict) -> None:
    (root / "REPORT.md").write_text(render_markdown(findings, manifest))
    (site_dir / "report.html").write_text(render_html(findings, manifest))
    readme = root / "README.md"
    if readme.exists() and README_START in readme.read_text():
        readme.write_text(update_readme(readme.read_text(), readme_block(findings, manifest)))
