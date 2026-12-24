"""Every number the report states, computed from the data in one place.

`analyse` returns a plain dictionary. The report, the README and the site are
rendered from it by `report.py`; no statistic is typed by hand anywhere else.

The models are deliberately small. There are 22 local areas, so there is very
little information about differences between areas, and the comments say where
that limit bites.
"""

from __future__ import annotations

import warnings

import duckdb
import numpy as np
import pandas as pd
import statsmodels.api as sm

from .categories import CONSTRUCTION_NOISE_TYPE, GENERAL_NOISE_TYPE, MIN_CELL, UNKNOWN_AREA
from .sources import LOCAL_AREAS

SEED = 20261224
PERMUTATIONS = 9999
# The first full calendar year in which noise could be reported by web form or app.
MODEL_FIRST_YEAR = 2018
# The general noise type starts in July 2010, so 2011 is its first full year.
FIRST_FULL_YEAR = 2011
NIGHT_HOURS = (22, 23, 0, 1, 2, 3, 4, 5, 6)


def _q(con: duckdb.DuckDBPyConnection, sql: str, params: list | None = None) -> pd.DataFrame:
    return con.execute(sql, params or []).df()


def _one(con: duckdb.DuckDBPyConnection, sql: str, params: list | None = None):
    value = con.execute(sql, params or []).fetchone()[0]
    return value.item() if hasattr(value, "item") else value


def _r(x: float, digits: int = 4) -> float:
    return round(float(x), digits)


def yearly(con, last_year: int) -> list[dict]:
    df = _q(
        con,
        f"""
        select year,
          count(*) filter (type = '{GENERAL_NOISE_TYPE}') as general,
          count(*) filter (type = '{CONSTRUCTION_NOISE_TYPE}') as construction,
          count(*) filter (category = 'noise') as noise,
          count(*) filter (category = 'noise' and channel_group in ('Phone', 'E-mail')) as noise_phone_email,
          count(*) filter (category = 'noise' and channel_group in ('Web', 'Mobile app')) as noise_online,
          count(*) filter (category = 'noise' and hour in {NIGHT_HOURS}) as noise_night,
          count(*) filter (category = 'noise' and area = '{UNKNOWN_AREA}') as noise_no_area,
          count(*) as all_requests,
          count(*) filter (channel_group in ('Web', 'Mobile app')) as all_online,
          count(*) filter (area = '{UNKNOWN_AREA}') as all_no_area
        from requests where year between {FIRST_FULL_YEAR} and {last_year + 1} group by 1 order by 1
        """,
    )
    rows = []
    for r in df.to_dict("records"):
        r = {k: int(v) for k, v in r.items()}
        r["complete"] = r["year"] <= last_year
        r["noise_per_1000_requests"] = _r(1000 * r["noise"] / r["all_requests"], 2)
        r["noise_online_share"] = _r(r["noise_online"] / r["noise"])
        r["noise_night_share"] = _r(r["noise_night"] / r["noise"])
        r["noise_no_area_share"] = _r(r["noise_no_area"] / r["noise"])
        # The minimum cell rule applies to the findings too. A share would give the count back.
        r["_night_exact"] = r["noise_night"]
        for key in ("noise_night", "noise_no_area"):
            if 0 < r[key] < MIN_CELL:
                r[key] = r[key + "_share"] = None
        r["all_online_share"] = _r(r["all_online"] / r["all_requests"])
        r["all_no_area_share"] = _r(r["all_no_area"] / r["all_requests"])
        rows.append(r)
    return rows


def channel_finding(con, years: dict[int, dict]) -> dict:
    """The 2018 jump: did noise rise, or did a new way to report it open?"""
    first = _q(
        con,
        "select channel_group, strftime(min(opened_local), '%Y-%m') as first_month from requests"
        " where category = 'noise' and channel_group in ('Web', 'Mobile app') group by 1",
    ).set_index("channel_group")["first_month"].to_dict()
    y16, y17, y18, y19 = (years[y] for y in (2016, 2017, 2018, 2019))
    phone_night = _one(con, f"select count(*) from requests where category = 'noise' and channel_group = 'Phone' and hour in {NIGHT_HOURS}")
    phone_all = _one(con, "select count(*) from requests where category = 'noise' and channel_group = 'Phone'")
    online_night = _one(con, f"select count(*) from requests where category = 'noise' and channel_group in ('Web', 'Mobile app') and hour in {NIGHT_HOURS}")
    online_all = _one(con, "select count(*) from requests where category = 'noise' and channel_group in ('Web', 'Mobile app')")
    return {
        "first_web_month": first["Web"],
        "first_app_month": first["Mobile app"],
        "general_2017": y17["general"],
        "general_2018": y18["general"],
        "general_change_2017_2018": _r(y18["general"] / y17["general"] - 1),
        "noise_2016": y16["noise"],
        "noise_2017": y17["noise"],
        "noise_2018": y18["noise"],
        "noise_2019": y19["noise"],
        "noise_change_2016_2019": _r(y19["noise"] / y16["noise"] - 1),
        "noise_change_2017_2018": _r(y18["noise"] / y17["noise"] - 1),
        "phone_email_2016": y16["noise_phone_email"],
        "phone_email_2019": y19["noise_phone_email"],
        "phone_email_change_2016_2019": _r(y19["noise_phone_email"] / y16["noise_phone_email"] - 1),
        "online_2019": y19["noise_online"],
        "online_share_2019": y19["noise_online_share"],
        "night_2016": y16["noise_night"],
        "night_2019": y19["noise_night"],
        "night_share_2016": y16["noise_night_share"],
        "night_share_2019": y19["noise_night_share"],
        # How much of the 2016 to 2019 rise arrived in hours the phone line is closed.
        # Two digits, so a withheld night count cannot be worked back out of it.
        "night_share_of_rise": _r((y19["_night_exact"] - y16["_night_exact"]) / (y19["noise"] - y16["noise"]), 2),
        "all_requests_change_2016_2019": _r(y19["all_requests"] / y16["all_requests"] - 1),
        "phone_night_requests_all_years": int(phone_night),
        "phone_night_share_all_years": _r(phone_night / phone_all),
        "online_night_share_all_years": _r(online_night / online_all),
    }


def relabel_finding(con, years: dict[int, dict]) -> dict:
    """2024: the general type rose and the construction type fell. Together they barely moved."""

    def online(type_: str, year: int, first_month: int, last_month: int) -> int:
        return int(
            _one(
                con,
                "select count(*) from requests where type = ? and year = ? and month between ? and ?"
                " and channel_group in ('Web', 'Mobile app')",
                [type_, year, first_month, last_month],
            )
        )

    def phone(type_: str, year: int, first_month: int, last_month: int) -> int:
        return int(
            _one(
                con,
                "select count(*) from requests where type = ? and year = ? and month between ? and ? and channel_group = 'Phone'",
                [type_, year, first_month, last_month],
            )
        )

    y23, y24 = years[2023], years[2024]
    g23, g24 = online(GENERAL_NOISE_TYPE, 2023, 5, 12), online(GENERAL_NOISE_TYPE, 2024, 5, 12)
    c23, c24 = online(CONSTRUCTION_NOISE_TYPE, 2023, 5, 12), online(CONSTRUCTION_NOISE_TYPE, 2024, 5, 12)
    first_construction = _one(con, "select strftime(min(opened_local), '%Y-%m') from requests where type = ?", [CONSTRUCTION_NOISE_TYPE])
    # The 2016 split, seen from the phone line: June to August, before and after.
    p16 = phone(GENERAL_NOISE_TYPE, 2016, 6, 8)
    p17 = phone(GENERAL_NOISE_TYPE, 2017, 6, 8)
    c17 = phone(CONSTRUCTION_NOISE_TYPE, 2017, 6, 8)
    return {
        "construction_first_month": first_construction,
        "general_2023": y23["general"],
        "general_2024": y24["general"],
        "general_change": _r(y24["general"] / y23["general"] - 1),
        "construction_2023": y23["construction"],
        "construction_2024": y24["construction"],
        "construction_change": _r(y24["construction"] / y23["construction"] - 1),
        "noise_2023": y23["noise"],
        "noise_2024": y24["noise"],
        "noise_change": _r(y24["noise"] / y23["noise"] - 1),
        "construction_online_apr_2024": online(CONSTRUCTION_NOISE_TYPE, 2024, 4, 4),
        "construction_online_may_2024": online(CONSTRUCTION_NOISE_TYPE, 2024, 5, 5),
        "construction_phone_apr_2024": phone(CONSTRUCTION_NOISE_TYPE, 2024, 4, 4),
        "construction_phone_may_2024": phone(CONSTRUCTION_NOISE_TYPE, 2024, 5, 5),
        "general_online_may_dec_2023": g23,
        "general_online_may_dec_2024": g24,
        "construction_online_may_dec_2023": c23,
        "construction_online_may_dec_2024": c24,
        "both_online_may_dec_2023": g23 + c23,
        "both_online_may_dec_2024": g24 + c24,
        "both_online_may_dec_change": _r((g24 + c24) / (g23 + c23) - 1),
        "general_phone_summer_2016": p16,
        "general_phone_summer_2017": p17,
        "general_phone_summer_change": _r(p17 / p16 - 1),
        "construction_phone_summer_2017": c17,
        "both_phone_summer_change": _r((p17 + c17) / p16 - 1),
    }


def hours_finding(con, last_year: int) -> dict:
    """The hour on a request is when it was filed, and the phone line keeps office hours."""
    df = _q(
        con,
        f"""
        select channel_group, hour, count(*) as n from requests
        where category = 'noise' and year between {MODEL_FIRST_YEAR} and {last_year} and channel_group in ('Phone', 'Web', 'Mobile app')
        group by all
        """,
    )
    df["channel"] = df["channel_group"].where(df["channel_group"] == "Phone", "Online")
    by = df.groupby(["channel", "hour"])["n"].sum().unstack(0).fillna(0)
    early = _q(con, f"select hour, count(*) as n from requests where category = 'noise' and year between {FIRST_FULL_YEAR} and 2016 group by 1").set_index("hour")["n"]
    late = by.sum(axis=1)
    night = list(NIGHT_HOURS)
    phone_open = _q(
        con,
        "select hour, count(*) as n from requests where channel_group = 'Phone' and year >= 2018 group by 1",
    ).set_index("hour")["n"]
    busy = phone_open[phone_open >= 0.01 * phone_open.sum()]
    return {
        "window": [MODEL_FIRST_YEAR, last_year],
        "phone_peak_hour": int(by["Phone"].idxmax()),
        "online_peak_hour": int(by["Online"].idxmax()),
        "phone_night_share": _r(by["Phone"].reindex(night).sum() / by["Phone"].sum()),
        "online_night_share": _r(by["Online"].reindex(night).sum() / by["Online"].sum()),
        "online_share_22_to_01": _r(by["Online"].reindex([22, 23, 0]).sum() / by["Online"].sum()),
        "night_share_early": _r(early.reindex(night).fillna(0).sum() / early.sum()),
        "night_share_late": _r(late.reindex(night).sum() / late.sum()),
        "early_window": [FIRST_FULL_YEAR, 2016],
        "early_night_requests": int(early.reindex(night).fillna(0).sum()),
        "early_requests": int(early.sum()),
        # Hours in which the phone line took at least 1% of its requests of any kind.
        "phone_first_busy_hour": int(busy.index.min()),
        "phone_last_busy_hour": int(busy.index.max()),
    }


def seasons(con, years: dict[int, dict], last_year: int) -> dict:
    month = _q(con, f"select month, count(*) as n from requests where category = 'noise' and year between {MODEL_FIRST_YEAR} and {last_year} group by 1 order by 1").set_index("month")["n"]
    dow = _q(con, f"select dow, count(*) as n from requests where category = 'noise' and year between {MODEL_FIRST_YEAR} and {last_year} group by 1 order by 1").set_index("dow")["n"]
    names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
    days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
    # Per-day rates, so that short months are not penalised.
    lengths = pd.Series([31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31], index=range(1, 13))
    per_day = month / lengths
    return {
        "window": [MODEL_FIRST_YEAR, last_year],
        "by_month": [{"month": int(m), "name": names[m - 1], "n": int(n), "share": _r(n / month.sum())} for m, n in month.items()],
        "by_dow": [{"dow": int(d), "name": days[d - 1], "n": int(n), "share": _r(n / dow.sum())} for d, n in dow.items()],
        "peak_month": names[int(per_day.idxmax()) - 1],
        "trough_month": names[int(per_day.idxmin()) - 1],
        "peak_to_trough": _r(per_day.max() / per_day.min(), 2),
        "weekend_share": _r((dow[6] + dow[7]) / dow.sum()),
        "weekend_share_if_even": _r(2 / 7),
        "busiest_day": days[int(dow.idxmax()) - 1],
        "noise_change_2019_2020": _r(years[2020]["noise"] / years[2019]["noise"] - 1),
        "all_change_2019_2020": _r(years[2020]["all_requests"] / years[2019]["all_requests"] - 1),
    }


def area_table(con, last_year: int) -> dict:
    """Three ways to compare areas, over the last three complete years."""
    first = last_year - 2
    df = _q(
        con,
        f"""
        select f.area, f.population, f.dwellings_occupied, f.renter_share, f.apartment_share, f.hospitality,
          sum(a.n) filter (a.category = 'noise') as noise,
          sum(a.n) filter (a.category = 'other') as other
        from area_facts_full f join full_area_year a using (area)
        where a.year between {first} and {last_year} group by all order by f.area
        """,
    )
    years = last_year - first + 1
    df["per_1000_residents"] = df["noise"] / years / df["population"] * 1000
    df["per_1000_other"] = df["noise"] / df["other"] * 1000
    df["other_per_1000_residents"] = df["other"] / years / df["population"] * 1000
    for column in ("noise", "per_1000_residents", "per_1000_other"):
        df[f"rank_{column}"] = df[column].rank(ascending=False, method="min").astype(int)
    df["rank_shift"] = df["rank_per_1000_residents"] - df["rank_per_1000_other"]
    city_noise, city_pop, city_other = df["noise"].sum(), df["population"].sum(), df["other"].sum()
    no_area = int(_one(con, f"select coalesce(sum(n), 0) from full_area_year where category = 'noise' and area = '{UNKNOWN_AREA}' and year between {first} and {last_year}"))
    rows = [
        {
            "area": r["area"],
            "noise": int(r["noise"]),
            "population": int(r["population"]),
            "per_1000_residents": _r(r["per_1000_residents"], 2),
            "per_1000_other": _r(r["per_1000_other"], 1),
            "other_per_1000_residents": _r(r["other_per_1000_residents"], 0),
            "rank_raw": int(r["rank_noise"]),
            "rank_per_resident": int(r["rank_per_1000_residents"]),
            "rank_per_other": int(r["rank_per_1000_other"]),
        }
        for r in df.to_dict("records")
    ]
    by = {r["area"]: r for r in rows}
    top_raw = df.loc[df["rank_noise"] == 1, "area"].item()
    top_rate = df.loc[df["rank_per_1000_residents"] == 1, "area"].item()
    # The area whose standing changes most when the denominator changes from residents to other requests.
    mover = df.loc[df["rank_shift"].abs().idxmax(), "area"]
    top_other = df.loc[df["other_per_1000_residents"].idxmax(), "area"]
    riser = df.loc[(df["rank_noise"] - df["rank_per_1000_residents"]).idxmax(), "area"]
    faller = df.loc[(df["rank_noise"] - df["rank_per_1000_residents"]).idxmin(), "area"]
    rates = df["per_1000_residents"]
    return {
        "window": [first, last_year],
        "rows": rows,
        "city_per_1000_residents": _r(city_noise / years / city_pop * 1000, 2),
        "city_per_1000_other": _r(city_noise / city_other * 1000, 1),
        "city_other_per_1000_residents": _r(city_other / years / city_pop * 1000, 0),
        "noise_without_area": no_area,
        "noise_without_area_share": _r(no_area / (no_area + city_noise)),
        "top_raw": by[top_raw],
        "top_rate": by[top_rate],
        "mover": by[mover],
        "top_other": by[top_other],
        "riser": by[riser],
        "faller": by[faller],
        "rate_max_over_min": _r(rates.max() / rates.min(), 1),
        "per_other_max_over_median": _r(df["per_1000_other"].max() / df["per_1000_other"].median(), 1),
        "rank_correlation_resident_vs_other": _r(df["per_1000_residents"].corr(df["per_1000_other"], method="spearman"), 2),
    }


def _panel(con, last_year: int) -> pd.DataFrame:
    df = _q(
        con,
        f"""
        select a.area, a.year, a.n as noise, o.n as other, f.population, f.dwellings_occupied,
          f.renter_share, f.apartment_share, f.hospitality, p.permits_heavy, p.permits_all,
          coalesce(c.n, 0) as construction_noise
        from full_area_year a
        join full_area_year o on o.area = a.area and o.year = a.year and o.category = 'other'
        join area_facts_full f on f.area = a.area
        join area_year_permits_full p on p.area = a.area and p.year = a.year
        left join (select area, year, count(*) as n from requests where type = '{CONSTRUCTION_NOISE_TYPE}' group by all) c
          on c.area = a.area and c.year = a.year
        where a.category = 'noise' and a.year between {MODEL_FIRST_YEAR} and {last_year}
        order by a.area, a.year
        """,
    )
    expected = len(LOCAL_AREAS) * (last_year - MODEL_FIRST_YEAR + 1)
    if len(df) != expected:
        raise RuntimeError(f"model panel has {len(df)} rows, expected {expected}: an area-year is missing")
    df["log_pop"] = np.log(df["population"])
    df["log_dwellings"] = np.log(df["dwellings_occupied"])
    df["log_other_rate"] = np.log(df["other"] / df["population"] * 1000)
    df["apartment_10"] = df["apartment_share"] * 10
    df["renter_10"] = df["renter_share"] * 10
    df["log_hospitality_rate"] = np.log(df["hospitality"] / df["population"] * 1000)
    df["log_heavy_permit_rate"] = np.log(df["permits_heavy"] / df["dwellings_occupied"] * 1000)
    return df


def _design(df: pd.DataFrame, columns: list[str], area_effects: bool = False) -> pd.DataFrame:
    x = pd.get_dummies(df["year"], prefix="year", drop_first=True).astype(float)
    if area_effects:
        x = x.join(pd.get_dummies(df["area"], prefix="area", drop_first=True).astype(float))
    for column in columns:
        x[column] = df[column]
    return sm.add_constant(x)


def _fit_nb(df: pd.DataFrame, columns: list[str], y: str = "noise", offset: str = "log_pop") -> dict:
    """Negative binomial (NB2), dispersion by maximum likelihood, standard errors clustered on area."""
    x = _design(df, columns)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        ml = sm.NegativeBinomial(df[y], x, offset=df[offset]).fit(disp=0, maxiter=500)
        alpha = float(ml.params["alpha"])
        fit = sm.GLM(df[y], x, family=sm.families.NegativeBinomial(alpha=alpha), offset=df[offset]).fit(
            cov_type="cluster", cov_kwds={"groups": pd.factorize(df["area"])[0]}
        )
    if not ml.mle_retvals.get("converged", False):
        raise RuntimeError(f"negative binomial model did not converge for {columns}")
    return {"fit": fit, "alpha": alpha, "llf": float(ml.llf), "aic": float(ml.aic), "x": x}


def _fit_poisson(df: pd.DataFrame, columns: list[str], y: str = "noise", area_effects: bool = False) -> object:
    x = _design(df, columns, area_effects)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return sm.GLM(df[y], x, family=sm.families.Poisson(), offset=df["log_pop"]).fit(
            cov_type="cluster", cov_kwds={"groups": pd.factorize(df["area"])[0]}
        )


def _irr(fit, column: str, per: float = 1.0) -> dict:
    low, high = fit.conf_int().loc[column]
    return {
        "irr": _r(np.exp(fit.params[column] * per), 3),
        "low": _r(np.exp(low * per), 3),
        "high": _r(np.exp(high * per), 3),
        "p": _r(fit.pvalues[column], 4),
    }


LABELS = {
    "log_other_rate": "Other requests per resident, per doubling",
    "apartment_10": "Share of dwellings in apartment buildings, per 10 points",
    "renter_10": "Share of households renting, per 10 points",
    "log_hospitality_rate": "Restaurants, bars and venues per resident, per doubling",
    "log_heavy_permit_rate": "New-building and demolition permits per dwelling, per doubling",
}
LOG_TERMS = {"log_other_rate", "log_hospitality_rate", "log_heavy_permit_rate"}


def _terms(fit, columns: list[str]) -> list[dict]:
    return [{"term": c, "label": LABELS[c], **_irr(fit, c, np.log(2) if c in LOG_TERMS else 1.0)} for c in columns]


def morans_i(values: pd.Series, neighbours: dict[str, list[str]]) -> dict:
    """Moran's I with row-standardised border weights, and a permutation p-value."""
    names = list(values.index)
    index = {n: i for i, n in enumerate(names)}
    w = np.zeros((len(names), len(names)))
    for a, others in neighbours.items():
        for b in others:
            w[index[a], index[b]] = 1.0
    w = w / w.sum(axis=1, keepdims=True)
    z = values.to_numpy() - values.mean()

    def stat(v: np.ndarray) -> float:
        return float(len(v) / w.sum() * (v @ w @ v) / (v @ v))

    observed = stat(z)
    rng = np.random.default_rng(SEED)
    simulated = np.array([stat(rng.permutation(z)) for _ in range(PERMUTATIONS)])
    p = (1 + np.sum(np.abs(simulated - simulated.mean()) >= abs(observed - simulated.mean()))) / (PERMUTATIONS + 1)
    return {"i": _r(observed, 3), "expected": _r(-1 / (len(names) - 1), 3), "p": _r(p, 4), "permutations": PERMUTATIONS}


def models(con, last_year: int, neighbours: dict[str, list[str]]) -> dict:
    df = _panel(con, last_year)
    main_columns = ["log_other_rate", "apartment_10"]
    full_columns = ["log_other_rate", "apartment_10", "renter_10", "log_hospitality_rate", "log_heavy_permit_rate"]

    null = _fit_nb(df, [])
    proxy = _fit_nb(df, ["log_other_rate"])
    main = _fit_nb(df, main_columns)
    full = _fit_nb(df, full_columns)

    # How much of the spread between areas each step accounts for, as the fall in the dispersion
    # parameter: alpha is the extra-Poisson variance the model leaves unexplained.
    def explained(m: dict) -> float:
        return _r(1 - m["alpha"] / null["alpha"], 3)

    # Robustness 1: Poisson with the same clustered errors.
    poisson = _fit_poisson(df, main_columns)
    # Robustness 2: leave one area out, 22 times.
    loo = {c: [] for c in main_columns}
    for area in LOCAL_AREAS:
        fit = _fit_nb(df[df["area"] != area].reset_index(drop=True), main_columns)["fit"]
        for c in main_columns:
            loo[c].append((area, float(np.exp(fit.params[c] * (np.log(2) if c in LOG_TERMS else 1.0)))))
    # Robustness 3: dwellings instead of residents as the exposure.
    dwell = df.assign(log_other_rate=np.log(df["other"] / df["dwellings_occupied"] * 1000))
    dwellings = _fit_nb(dwell, main_columns, offset="log_dwellings")
    # Robustness 4: a different window, the last three complete years only.
    recent = _fit_nb(df[df["year"] >= last_year - 2].reset_index(drop=True), main_columns)

    # Observed over expected under the main model, by area, pooled over the window.
    df["expected"] = main["fit"].predict(main["x"], offset=df["log_pop"])
    by_area = df.groupby("area")[["noise", "expected"]].sum()
    by_area["ratio"] = by_area["noise"] / by_area["expected"]
    # Pearson-type residual on the area totals, for the spatial check.
    residual = np.log(by_area["ratio"])
    raw_rate = np.log(df.groupby("area")["noise"].sum() / df.groupby("area")["population"].first())

    # Within areas over time: in years with more heavy permits, does the same area get more noise requests?
    within = _fit_poisson(df, ["log_heavy_permit_rate", "log_other_rate"], area_effects=True)
    # The same question for the construction noise type alone, in the years that type was stable.
    stable = df[df["year"] <= 2023].reset_index(drop=True)
    within_construction = _fit_poisson(stable, ["log_heavy_permit_rate", "log_other_rate"], y="construction_noise", area_effects=True)
    across_construction = _fit_nb(stable, ["log_heavy_permit_rate"], y="construction_noise")

    corr = df.groupby("area")[["apartment_share", "renter_share", "log_hospitality_rate", "log_heavy_permit_rate", "log_other_rate"]].mean().corr()

    def loo_summary(column: str) -> dict:
        values = loo[column]
        low, high = min(values, key=lambda v: v[1]), max(values, key=lambda v: v[1])
        return {"min": _r(low[1], 3), "min_without": low[0], "max": _r(high[1], 3), "max_without": high[0]}

    return {
        "window": [MODEL_FIRST_YEAR, last_year],
        "observations": int(len(df)),
        "areas": len(LOCAL_AREAS),
        "years": int(df["year"].nunique()),
        "alpha_null": _r(null["alpha"], 4),
        "alpha_proxy": _r(proxy["alpha"], 4),
        "alpha_main": _r(main["alpha"], 4),
        "alpha_full": _r(full["alpha"], 4),
        "explained_proxy": explained(proxy),
        "explained_main": explained(main),
        "explained_full": explained(full),
        "aic": {"null": _r(null["aic"], 1), "proxy": _r(proxy["aic"], 1), "main": _r(main["aic"], 1), "full": _r(full["aic"], 1)},
        "proxy_only": _terms(proxy["fit"], ["log_other_rate"])[0],
        "main": {t["term"]: t for t in _terms(main["fit"], main_columns)},
        "full": _terms(full["fit"], full_columns),
        "full_significant_terms": [t["term"] for t in _terms(full["fit"], full_columns) if t["p"] < 0.05],
        "correlation_apartment_renter": _r(corr.loc["apartment_share", "renter_share"], 2),
        "correlation_apartment_hospitality": _r(corr.loc["apartment_share", "log_hospitality_rate"], 2),
        "correlation_apartment_heavy_permits": _r(corr.loc["apartment_share", "log_heavy_permit_rate"], 2),
        "robust_poisson": {t["term"]: t for t in _terms(poisson, main_columns)},
        "robust_dwellings": {t["term"]: t for t in _terms(dwellings["fit"], main_columns)},
        "robust_recent": {t["term"]: t for t in _terms(recent["fit"], main_columns)},
        "robust_leave_one_out": {c: loo_summary(c) for c in main_columns},
        "observed_over_expected": [
            {"area": a, "observed": int(r["noise"]), "expected": _r(r["expected"], 0), "ratio": _r(r["ratio"], 2)}
            for a, r in by_area.iterrows()
        ],
        "ratio_min": _r(by_area["ratio"].min(), 2),
        "ratio_max": _r(by_area["ratio"].max(), 2),
        "ratio_max_area": by_area["ratio"].idxmax(),
        "ratio_min_area": by_area["ratio"].idxmin(),
        "moran_raw_rate": morans_i(raw_rate, neighbours),
        "moran_residual": morans_i(residual, neighbours),
        "within_permits": _irr(within, "log_heavy_permit_rate", np.log(2)),
        "within_other": _irr(within, "log_other_rate", np.log(2)),
        "construction_window": [MODEL_FIRST_YEAR, 2023],
        "construction_requests": int(stable["construction_noise"].sum()),
        "within_permits_construction": _irr(within_construction, "log_heavy_permit_rate", np.log(2)),
        "across_permits_construction": _irr(across_construction["fit"], "log_heavy_permit_rate", np.log(2)),
    }


def data_quality(con, facts: dict, years: list[dict]) -> dict:
    noise_rows = int(_one(con, "select count(*) from requests where category = 'noise'"))
    noise_distinct = int(_one(con, "select count(*) from (select distinct type, opened_local, area, channel, status, closure_reason, closed_date from requests where category = 'noise')"))
    reasons = _q(con, "select closure_reason, count(*) as n from requests where category = 'noise' group by 1 order by 2 desc")
    assigned = int(reasons.loc[reasons["closure_reason"] == "Assigned to inspector", "n"].sum())
    types = _q(con, "select type, min(opened_local) as first, max(opened_local) as last from requests group by 1")
    upgrade = pd.Timestamp("2022-08-17")
    complete = [y for y in years if y["complete"]]
    worst = max(complete, key=lambda y: y["noise_no_area_share"] or 0)
    channel_first = _q(con, "select channel_group, min(year) as y from requests where channel_group in ('Web', 'Mobile app') group by 1").set_index("channel_group")["y"].to_dict()
    return {
        "rows": facts["rows"],
        "distinct_types": facts["distinct_types"],
        "identical_rows": facts["identical_rows"],
        "noise_rows": noise_rows,
        "noise_first_month": _one(con, "select strftime(min(opened_local), '%Y-%m') from requests where category = 'noise'"),
        "noise_identical_rows": noise_rows - noise_distinct,
        "noise_assigned_to_inspector_share": _r(assigned / noise_rows),
        "noise_without_area": int(_one(con, f"select count(*) from requests where category = 'noise' and area = '{UNKNOWN_AREA}'")),
        "noise_no_area_worst_year": worst["year"],
        "noise_no_area_worst_share": worst["noise_no_area_share"],
        "noise_no_area_latest_share": complete[-1]["noise_no_area_share"],
        "all_without_area_share": _r(_one(con, f"select count(*) filter (area = '{UNKNOWN_AREA}') / count(*) from requests")),
        "types_ended_before_upgrade": int((types["last"] < upgrade).sum()),
        "types_started_at_or_after_upgrade": int((types["first"] >= upgrade).sum()),
        "types_zz_old": int(types["type"].str.startswith("ZZ").sum()),
        "first_year_web_any_type": int(channel_first["Web"]),
        "first_year_app_any_type": int(channel_first["Mobile app"]),
    }


def pilot_baseline(con, last_year: int) -> dict:
    """What the complaint baseline looks like at the grain the crowd pilot would report at."""
    first = last_year - 2
    cells = _q(
        con,
        f"""
        with grid as (
          select a.area, y.year, m.month from (select distinct area from area_facts_full) a,
            (select unnest(range({first}, {last_year + 1})) as year) y, (select unnest(range(1, 13)) as month) m
        )
        select g.area, g.year, g.month, count(r.type) as n
        from grid g left join requests r on r.area = g.area and r.year = g.year and r.month = g.month and r.category = 'noise'
        group by all
        """,
    )
    hour_week = _q(
        con,
        f"""
        select area, dow, hour, count(*) as n from requests
        where category = 'noise' and year between {first} and {last_year} and area <> '{UNKNOWN_AREA}' group by all
        """,
    )
    possible = len(LOCAL_AREAS) * 7 * 24
    return {
        "window": [first, last_year],
        "area_months": int(len(cells)),
        "median_per_area_month": _r(cells["n"].median(), 1),
        "area_months_below_min_cell": int((cells["n"] < MIN_CELL).sum()),
        "area_months_below_min_cell_share": _r((cells["n"] < MIN_CELL).mean()),
        "hour_of_week_cells": possible,
        "hour_of_week_cells_at_min_cell": int((hour_week["n"] >= MIN_CELL).sum()),
        "hour_of_week_cells_at_min_cell_share": _r((hour_week["n"] >= MIN_CELL).sum() / possible),
    }


def analyse(con: duckdb.DuckDBPyConnection, *, facts: dict, census_check: dict, neighbours: dict[str, list[str]]) -> dict:
    last_year = facts["last_complete_year"]
    rows = yearly(con, last_year)
    by_year = {r["year"]: r for r in rows}
    first, last = by_year[FIRST_FULL_YEAR], by_year[last_year]
    findings = {
        "data_through": facts["data_through"],
        "first_full_year": FIRST_FULL_YEAR,
        "last_complete_year": last_year,
        "min_cell": MIN_CELL,
        "yearly": rows,
        "headline": {
            "noise_first": first["noise"],
            "noise_last": last["noise"],
            "noise_ratio": _r(last["noise"] / first["noise"], 1),
            "all_ratio": _r(last["all_requests"] / first["all_requests"], 1),
            "noise_per_1000_first": first["noise_per_1000_requests"],
            "noise_per_1000_last": last["noise_per_1000_requests"],
            "noise_peak_year": max((r for r in rows if r["complete"]), key=lambda r: r["noise"])["year"],
            "noise_peak": max(r["noise"] for r in rows if r["complete"]),
        },
        "channel": channel_finding(con, by_year),
        "relabel": relabel_finding(con, by_year),
        "hours": hours_finding(con, last_year),
        "seasons": seasons(con, by_year, last_year),
        "areas": area_table(con, last_year),
        "models": models(con, last_year, neighbours),
        "quality": data_quality(con, facts, rows),
        "census": census_check,
        "pilot": pilot_baseline(con, last_year),
    }
    for r in rows:
        del r["_night_exact"]
    return findings
