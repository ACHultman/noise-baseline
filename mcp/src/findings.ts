import { gate, type Findings, type Manifest } from "./data.js";
import { MONTHS } from "./query.js";

/**
 * The headline findings, as sentences. The wording follows the Summary of
 * REPORT.md. Every number comes from findings.json when the tool is called:
 * none is written here.
 */

export interface Finding {
  id: string;
  title: string;
  statement: string;
  caveat: string;
}

const thousands = new Intl.NumberFormat("en-US");

/** A whole-number percentage, without its sign: the sentence says "rose" or "fell". */
const pct = (share: number): string => `${Math.round(Math.abs(share) * 100)}%`;
/** A small share keeps one decimal, so 0.8% does not become 1%. */
const pct1 = (share: number): string => `${(Math.abs(share) * 100).toFixed(1)}%`;
const moved = (change: number): string => (change < 0 ? "fell" : "rose");
const span = ([from, to]: readonly [number, number]): string => `${from} to ${to}`;

function monthYear(value: string): string {
  const [year, month] = value.split("-");
  return `${MONTHS[Number(month) - 1] ?? ""} ${year ?? ""}`.trim();
}

function ordinal(n: number): string {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${suffix}`;
}

export function buildFindings(f: Findings, manifest: Manifest): Finding[] {
  // A count from findings.json goes through the same rule as a count from a table.
  const n = (value: number): string => {
    const published = gate(value, manifest.minCell);
    return published === null ? `fewer than ${manifest.minCell}` : thousands.format(published);
  };
  const { channel, relabel, hours, areas, models } = f;
  // The share in the file is already rounded to four places. From the two counts it rounds once, as the report does.
  const earlyNight =
    gate(hours.early_night_requests, manifest.minCell) !== null && hours.early_requests > 0 ? hours.early_night_requests / hours.early_requests : hours.night_share_early;
  return [
    {
      id: "new_channel",
      title: "The rise from 2016 to 2019 came through a new door",
      statement: [
        `Noise requests ${moved(channel.noise_change_2016_2019)} ${pct(channel.noise_change_2016_2019)} between 2016 and 2019: ${n(channel.noise_2016)} to ${n(channel.noise_2019)}.`,
        `Over the same years requests by phone and e-mail ${moved(channel.phone_email_change_2016_2019)} ${pct(channel.phone_email_change_2016_2019)}.`,
        `The rise arrived by web form and app, which first took noise reports in ${monthYear(channel.first_web_month)},`,
        `and ${pct(channel.night_share_of_rise)} of it was filed between 22:00 and 07:00, when the phone line takes almost nothing.`,
      ].join(" "),
      caveat: "The data cannot tell new complainers from people who used to phone, and nothing in it shows whether the city got louder. It counts complaints.",
    },
    {
      id: "filing_hour",
      title: "The hour on a request is the hour it was filed",
      statement: [
        `From ${span(hours.window)}, ${pct1(hours.phone_night_share)} of noise requests by phone were opened between 22:00 and 07:00, and ${pct(hours.online_night_share)} of those made online.`,
        `From ${span(hours.early_window)}, before online reporting, ${n(hours.early_night_requests)} of ${n(hours.early_requests)} noise requests were opened at night (${pct1(earlyNight)}).`,
        `Since ${hours.window[0]} it is ${pct(hours.night_share_late)}.`,
      ].join(" "),
      caveat: "A count of noise requests by hour shows when the phone line is open and when people file. It is office hours, not quiet. Online hours are closer to the event and are still filing times.",
    },
    {
      id: "two_types",
      title: "Two request types, split and half merged",
      statement: [
        `In 2024, requests under the construction noise type ${moved(relabel.construction_change)} ${pct(relabel.construction_change)} (${n(relabel.construction_2023)} to ${n(relabel.construction_2024)})`,
        `and requests under the general noise type ${moved(relabel.general_change)} ${pct(relabel.general_change)} (${n(relabel.general_2023)} to ${n(relabel.general_2024)}).`,
        `Online reports had all but stopped arriving under the construction type. The two types together ${moved(relabel.noise_change)} ${pct(relabel.noise_change)}.`,
      ].join(" "),
      caveat: "Only the two types added together mean the same thing from one year to the next, which is why the noise category here is their sum. It cannot separate construction from other noise, and the city's data does not say why the online reports moved.",
    },
    {
      id: "denominators",
      title: "Which area has the most depends on what you divide by",
      statement: [
        `From ${span(areas.window)}, ${areas.top_raw.area} has the most noise requests (${n(areas.top_raw.noise)}).`,
        `${areas.top_rate.area} has the most per resident (${areas.top_rate.per_1000_residents.toFixed(1)} per 1,000 residents a year, against ${areas.city_per_1000_residents.toFixed(1)} for the city),`,
        `and is ${ordinal(areas.top_rate.rank_per_other)} of ${areas.rows.length} when its noise requests are set against everything else reported there.`,
      ].join(" "),
      caveat: "These are complaints under three denominators and none of them is right. The area is where the noise was said to come from, residents are not the only people who make or hear it, and one household can file many requests. Nobody measured anything, so this is not an ordering of places by sound.",
    },
    {
      id: "two_covariates",
      title: "Most of the spread between areas goes with two things that are not noise",
      statement: [
        `How much an area reports in general, and how many of its homes are in apartment buildings, account for ${pct(models.explained_main)} of the spread between areas in noise requests per resident`,
        `(${span(models.window)}, ${models.areas} areas).`,
      ].join(" "),
      caveat: "This does not show that apartments are noisier. In shared buildings more sound reaches more people, and readiness to report may differ too. The coefficient is all of that at once, from area-level data.",
    },
    {
      id: "permits",
      title: "More building permits in a year, no more noise requests",
      statement: `Years with more new-building and demolition permits in an area do not have more noise requests there: rate ratio ${models.within_permits.irr.toFixed(2)} per doubling, 95% interval ${models.within_permits.low.toFixed(2)} to ${models.within_permits.high.toFixed(2)}.`,
      caveat: "Weak evidence of absence. A permit's issue year is not the year of the work, a count of permits ignores their size, and a local area is far bigger than the reach of a jackhammer.",
    },
  ];
}
