# Privacy rules, and the reasoning

The source data is a record of people complaining about their neighbours. Every row is public already: the city publishes it. That does not make every use of it harmless. A tidy page that says "the noisy building" does something the raw file does not. These are the rules this project follows so that it does not become that page.

## 1. Only what the city publishes, and less

The 3-1-1 datasets have `address`, `latitude`, `longitude` and `geom` columns. The city leaves them empty for noise requests and fills them for some other types, such as potholes. The pipeline never asks for those columns, for any type. The export request names nine fields. After download the file is checked, and an unexpected column stops the run (`validate.check_requests_file`, tested with an export that has an address column added).

Why not take them for the types that have them: I do not need them, and a pipeline that holds addresses can leak addresses.

## 2. Nothing finer than a local area

A local area has between 8,000 and 70,000 residents. It is the finest geography the city attaches to a noise request, and it is the finest this project uses for requests. I do not try to refine it: no joining on time to permits at an address, no matching against other datasets to guess a block.

Dissemination areas, which are much smaller, are used for one thing: adding up census population into local areas. They are never joined to requests.

## 3. Businesses and permits are counted, never listed

The business licence dataset names every business. The permit dataset names applicants and addresses. For both, the portal does the counting: the pipeline asks for `count(*)` grouped by year, local area and type, and receives no row about a business or a property. A test checks that no export URL mentions a name, address or applicant field.

There is no ranking of venues, addresses or blocks, because there is no venue, address or block in the data to rank. The licence counts are published only as totals per area, with small counts withheld like any other.

## 4. No count from 1 to 9

A cell is one combination of the things a table is broken down by: for example noise requests, in Oakridge, in 2015, at night. If a cell has between 1 and 9 requests, the count is not published. The row stays, with `n` null and `suppressed` true, so a reader can see something was withheld. A cell with no requests has no row.

Why: three requests in a small area in one part of the day in one year is close to a statement about three households, and the people next door know which. Thresholds from five to eleven are common in public health reporting. I took ten. It is a judgement, not a guarantee.

Where it is applied:

- **In the published files.** `aggregate.suppress` applies it. `aggregate.publish` then checks every file separately before writing and refuses if a small count is present. A test breaks the first step on purpose to prove the second catches it.
- **Along one dimension, to stop subtraction.** `area_year` and `area_year_daypart` together would let anyone recover a single withheld part of day as the year total minus the other three. Where exactly one part of day is withheld, the next smallest goes too.
- **In the explorer.** It reads only the published files, so it never has a small count to show. Its query function also refuses to return a sum between 1 and 9, in case that ever stops being true. A browser test checks the results of every query on several filter settings.
- **In the MCP server.** Enforced again in the server, independently of the files.
- **In the report and `findings.json`.** Area tables use pooled years. City-wide counts from 1 to 9, such as noise requests opened at night in a year before online reporting, are written as "fewer than 10", and the figures draw them as empty. Tests check both.

What it does not do: this is not differential privacy, and I do not claim that no small number can be worked out by subtracting across different tables. One example I know of: the report's yearly table gives all noise requests and those by phone or e-mail, and in the years before online reporting the difference is a handful of requests through some other channel, city-wide, in a year. The rows themselves are on the city's portal, with timestamps to the second. The rule is about what this project puts in front of people, not a claim to have made public data secret.

## 5. Time is coarse where place is fine

By area, the explorer offers years and four parts of the day. Hours by area exist only pooled over two long eras. There is no table by area and date, or area and month. City-wide tables go down to the month and the hour.

## 6. No rankings, no adjectives

Areas are listed alphabetically. The explorer's summaries give a range across areas without naming the ends. The report names areas where an argument needs an example, and each time it is to show that a ranking falls apart when the denominator changes. Nothing is called noisy, a hotspot or a problem. The data counts complaints, and the people complained about are not here to answer.

## 7. The row-level table stays on the machine

`data/raw/` and `data/build/` are in `.gitignore`. The published files are counts.

One exception, stated plainly: `tests/fixtures/portal/` contains a sample of rows as the city publishes them (type, timestamps, status, channel, local area), about one in ten of the tracked types and one in a hundred of the rest. The pipeline's tests need real input to mean anything. The sample contains nothing that is not on the portal, and no address.

## 8. The site collects nothing

No analytics, cookies, fonts or third-party requests. The filters are kept in the URL fragment, which browsers do not send to the server. GitHub Pages sees requests for static files, as it does for any site it hosts.

## If something here is wrong

If a figure on the site or in the files lets you pick out a household or a business, that is a bug in these rules. Report it privately: see [SECURITY.md](../SECURITY.md).
