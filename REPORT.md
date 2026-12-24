# Noise complaints in Vancouver, 2011 to 2025

What the city's 3-1-1 service requests can and cannot say about noise. Data through 2026-12-23. Every number below is computed by the pipeline from the city's open data and written into this page by `report.py`. None is typed by hand.

This is not a City of Vancouver publication. Contains information licensed under the Open Government Licence – Vancouver. Adapted from Statistics Canada, Census Profile, 2021 Census of Population, and 2021 Census cartographic boundary files. This does not constitute an endorsement by Statistics Canada of this product.

## Summary

A complaint records that someone complained. It does not record a sound. The results below show how far apart those are.

1. **Noise requests doubled between 2016 and 2019 because a door opened.** There were 2,628 noise requests in 2016 and 5,296 in 2019. Over the same years requests by phone and e-mail fell 36%. The rise arrived by web form and app, which first took noise reports in July 2017. Caveat: I cannot tell new complainers from old ones who switched channel.
2. **The hour on a request is the hour it was filed.** By phone, 0.8% of noise requests are opened between 22:00 and 07:00, because the line takes almost nothing then. Online, 37% are. Before 2017 the data shows almost no noise at night. That is office hours, not quiet.
3. **Which area looks worst depends on what you divide by.** Downtown has the most requests. Strathcona has the most per resident, and ranks 8th when noise is compared with everything else reported there. The West End is 2nd by count, 2nd per resident and 1st against other requests, and has 1.47 times the requests expected from its general reporting and its share of apartments (section 8). Caveat: that is still a count of complaints. Nobody measured anything.

## 1. The data

The city publishes every 3-1-1 service request since 2009 as open data: 3,440,223 rows on the day I fetched it, under 315 request types. Each row has a type, a department, a timestamp to the second, a status, a channel and, for most types, a local area.

Two types are about noise. "Noise on Private Property Case" starts in July 2010. "Private Property Construction Noise Case" starts in October 2016. Together they hold 69,731 requests. For both, the city withholds the address and coordinates and publishes only the local area, one of 22. I did not download the address columns for any type.

What is not here matters as much. There is no type for traffic, aircraft, sirens or anything else in the street. Animal complaints are one type that covers barking, bites and dogs off leash without saying which. Noise that people report to the police does not pass through 3-1-1. Nothing records what the sound was, how loud, or for how long. Nothing records the outcome beyond a closure reason, and 77% of noise requests are closed as "Assigned to inspector", which says where the request went and not what was found.

## 2. Volumes

*Noise requests by year, by type and channel.*

| Year | General type | Construction type | Both | By phone or e-mail | Online | Opened at night | All 3-1-1 requests |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2011 | 1,293 | 0 | 1,293 | 1,291 | 0 | fewer than 10 requests | 96,231 |
| 2012 | 1,401 | 0 | 1,401 | 1,401 | 0 | fewer than 10 requests | 106,981 |
| 2013 | 1,955 | 0 | 1,955 | 1,955 | 0 | fewer than 10 requests | 140,819 |
| 2014 | 2,098 | 0 | 2,098 | 2,098 | 0 | fewer than 10 requests | 137,303 |
| 2015 | 2,269 | 0 | 2,269 | 2,267 | 0 | fewer than 10 requests | 160,749 |
| 2016 | 2,482 | 146 | 2,628 | 2,616 | 0 | fewer than 10 requests | 189,526 |
| 2017 | 2,423 | 1,135 | 3,558 | 2,616 | 935 | 11% | 203,087 |
| 2018 | 4,144 | 1,085 | 5,229 | 1,864 | 3,348 | 22% | 204,156 |
| 2019 | 3,855 | 1,441 | 5,296 | 1,673 | 3,610 | 26% | 214,972 |
| 2020 | 4,640 | 1,991 | 6,631 | 1,720 | 4,866 | 25% | 247,451 |
| 2021 | 4,947 | 1,397 | 6,344 | 1,265 | 5,052 | 33% | 253,010 |
| 2022 | 4,702 | 1,545 | 6,247 | 1,318 | 4,890 | 32% | 283,839 |
| 2023 | 4,651 | 1,956 | 6,607 | 1,334 | 5,260 | 30% | 267,128 |
| 2024 | 5,143 | 876 | 6,019 | 1,242 | 4,764 | 28% | 271,017 |
| 2025 | 5,302 | 554 | 5,856 | 1,001 | 4,849 | 27% | 272,565 |
| 2026 (to 2026-12-23) | 5,029 | 641 | 5,670 | 1,071 | 4,594 | 29% | 262,583 |

Noise requests went from 1,293 in 2011 to 5,856 in 2025, 4.5 times as many. All requests grew 2.8 times over the same years. The peak was 6,631 in 2020.

Read as a measure of noise, that is a city getting much louder. The next two sections are about why it should not be read that way.

## 3. The 2018 jump is a new door

Until mid-2017, a noise complaint could be made by phone or e-mail. The first noise request by web form is in July 2017; the first by app, July 2017. E-mail all but stops at the same time.

- The general noise type went from 2,423 requests in 2017 to 4,144 in 2018, up 71%.
- Both noise types together went from 2,628 in 2016, the last year without online reporting, to 5,296 in 2019, up 102%.
- Phone and e-mail went the other way: 2,616 in 2016, 1,673 in 2019, down 36%.
- By 2019, 68% of noise requests came in online.
- All 3-1-1 requests grew 13% over those three years.

In this data the phone line opens requests from 07:00 to 22:00 and almost never outside those hours. A web form does not close. In 2016, fewer than 10 noise requests were opened between 22:00 and 07:00. In 2019, 1,387 were. Those night requests alone are 52% of the rise from 2016 to 2019. Almost none of them could have been made before.

**What I can say.** The rise coincides with a new channel, happened entirely in that channel, and 52% of it is requests filed at hours when no channel existed before.

**What I cannot say.** That noise did not also rise. The data has no way to show it either way. I also cannot say how many online complainers would have phoned the next morning if the form had not existed.

**The check that could have overturned this.** If phone and e-mail requests had also risen from 2016 to 2019, the new channel would not be enough to explain the jump. They fell 36%.

## 4. Two types, split and half merged

The construction type was carved out of the general type in October 2016. On the phone line, where nothing else changed, general noise requests in June to August fell from 742 in 2016 to 396 in 2017, down 47%. Add the 280 filed under the new type and the fall is 9%.

In May 2024 it went the other way. Online requests under the construction type went from 86 in April to 10 in May and stayed there. Phone requests under it carried on (40, then 33). The city's data does not say why. It looks like the online form stopped offering the type.

Two headlines are available from 2024 and both are wrong:

- "Construction noise complaints fell 55%" (1,956 to 876).
- "Noise complaints rose 11%" (4,651 to 5,143, the general type).

Together the two types fell 9%, from 6,607 to 6,019.

**The check that could have overturned this.** If the online requests had simply moved from one type to the other, the two types together would be flat from May to December. They are not quite: 4,117 online requests in those months of 2023, 3,597 in 2024, down 13%. The construction type lost 963 online requests and the general type gained 443. So 46% of the drop is relabelling that I can see, and the rest is either a real fall or requests that went somewhere I cannot follow. I do not know which.

For this reason everything below, the explorer and the published files use the two types added together. It is the only noise series that means the same thing from one year to the next, and it cannot separate construction from other noise.

## 5. The hour is when it was filed

From 2018 to 2025, phone requests about noise peak at 09:00 and 0.8% of them are opened between 22:00 and 07:00. Online requests peak at 23:00, and 37% are opened at night.

From 2011 to 2016, before online reporting, 29 of 11,644 noise requests were opened at night: 0.2%. Since 2018 it is 28%.

A chart of noise complaints by hour for the phone years shows a city that is silent at night and loudest at 09:00. It is a chart of when the call centre is open.

The online hours are closer to the event, but they are still filing times. Someone kept awake at 02:00 may file at 02:00, at 08:00, or not at all. The explorer therefore offers four parts of the day and not exact hours by area, labels every hour chart as time of filing, and keeps the phone years and the online years apart.

**The check that could have overturned this.** If the phone line took requests at night, the night gap would be about behaviour and not opening hours. Across every request type since 2018, the phone channel is busy only from 07:00 to 22:00.

## 6. Season and weekday

From 2018 to 2025, July has 2.6 times the daily rate of January. Saturdays and Sundays hold 35% of requests, against 29% if every day were equal.

*Noise requests by month, 2018 to 2025.*

| Month | Requests | Share |
| --- | --- | --- |
| January | 2,406 | 5% |
| February | 2,239 | 5% |
| March | 3,028 | 6% |
| April | 3,635 | 8% |
| May | 5,134 | 11% |
| June | 5,419 | 11% |
| July | 6,261 | 13% |
| August | 5,797 | 12% |
| September | 4,774 | 10% |
| October | 3,876 | 8% |
| November | 3,057 | 6% |
| December | 2,603 | 5% |

Summer is when windows are open and people are outside, which raises both the sound and the number of people placed to hear it. The data cannot split the two.

In 2020 noise requests rose 25% on 2019, while all requests rose 15%. One reading is that more people were at home to hear the same things. That would be a change in exposure, and in this data it looks exactly like a change in noise.

## 7. Areas: three denominators

*Noise requests by local area, 2023 to 2025, in alphabetical order.*

| Local area | Noise requests | Residents, 2021 | Per 1,000 residents a year | Other requests per 1,000 residents a year | Per 1,000 other requests | Rank by count | Rank per resident | Rank per other request |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Arbutus Ridge | 270 | 15,083 | 6.0 | 277 | 21.6 | 18 | 16 | 15 |
| Downtown | 2,854 | 69,829 | 13.6 | 291 | 46.8 | 1 | 3 | 2 |
| Dunbar-Southlands | 371 | 22,233 | 5.6 | 314 | 17.7 | 17 | 18 | 19 |
| Fairview | 1,101 | 33,969 | 10.8 | 253 | 42.7 | 7 | 7 | 3 |
| Grandview-Woodland | 1,160 | 28,730 | 13.5 | 417 | 32.3 | 5 | 4 | 7 |
| Hastings-Sunrise | 709 | 35,461 | 6.7 | 313 | 21.3 | 10 | 13 | 16 |
| Kensington-Cedar Cottage | 1,142 | 50,159 | 7.6 | 320 | 23.7 | 6 | 11 | 11 |
| Kerrisdale | 247 | 15,572 | 5.3 | 299 | 17.7 | 20 | 19 | 20 |
| Killarney | 483 | 32,167 | 5.0 | 181 | 27.7 | 13 | 21 | 9 |
| Kitsilano | 1,485 | 44,481 | 11.1 | 297 | 37.4 | 3 | 6 | 5 |
| Marpole | 476 | 27,245 | 5.8 | 255 | 22.8 | 14 | 17 | 13 |
| Mount Pleasant | 1,292 | 37,091 | 11.6 | 299 | 38.9 | 4 | 5 | 4 |
| Oakridge | 428 | 14,071 | 10.1 | 305 | 33.2 | 15 | 8 | 6 |
| Renfrew-Collingwood | 828 | 53,673 | 5.1 | 243 | 21.2 | 8 | 20 | 17 |
| Riley Park | 666 | 23,682 | 9.4 | 384 | 24.4 | 12 | 9 | 10 |
| Shaughnessy | 162 | 8,034 | 6.7 | 454 | 14.8 | 22 | 12 | 22 |
| South Cambie | 241 | 9,846 | 8.2 | 346 | 23.6 | 21 | 10 | 12 |
| Strathcona | 712 | 13,783 | 17.2 | 579 | 29.7 | 9 | 1 | 8 |
| Sunset | 669 | 37,186 | 6.0 | 266 | 22.5 | 11 | 15 | 14 |
| Victoria-Fraserview | 410 | 31,095 | 4.4 | 230 | 19.1 | 16 | 22 | 18 |
| West End | 2,197 | 46,513 | 15.7 | 188 | 83.8 | 2 | 2 | 1 |
| West Point Grey | 257 | 12,886 | 6.7 | 404 | 16.4 | 19 | 14 | 21 |

Counts are for 2023 to 2025. Population is from the 2021 Census. "Other requests" is every 3-1-1 request that is not in one of the categories this project tracks.

Raw counts mostly rank areas by size. Downtown is first with 2,854 requests and has 69,829 residents, against 29,912 for the median area. Renfrew-Collingwood is 8th by count and 20th per resident.

Per resident, Strathcona is first at 17.2 requests per 1,000 residents a year, against 9.1 for the city. But Strathcona also files 579 other requests per 1,000 residents a year, the most of any area, against 292 for the city. Measured against everything else that gets reported there, its noise requests rank 8th. A naive per-capita map would call it the noisiest place in the city.

Per-capita rates are still a flawed denominator for complaints, for reasons that do not go away:

- The location is where the noise was said to come from, not where the complainer lives. Near a boundary these are different areas.
- Residents are not the only people who make or hear noise. Downtown has far more people in it by day and in the evening than live there, and the census counts only the second group.
- One household can file many requests. The data has no complainant identifier, rightly, so ten requests may be ten households or one.
- The population is from 2021 and the requests run to 2025.
- Willingness to complain differs: by tenure, language, trust in the city, knowing the form exists, and whether the neighbour is also the landlord. None of that is noise.

Dividing by other requests is not a fix either. It assumes an area's use of 3-1-1 for potholes and missed collections reflects its residents' readiness to report noise. That is doubtful where many requests are about street conditions that anyone passing can report. Strathcona files the most other requests per resident of any area, and I cannot tell how many come from residents. The two rankings agree only loosely (rank correlation 0.75). I show both because neither is right.

322 noise requests in these years (1.7%) have no local area and are in none of the rows.

## 8. Models

The question: how much of the difference between areas in noise requests per resident goes away once two things that are not noise are taken into account?

**Setup.** One row per area and year, 2018 to 2025: 22 areas, 8 years, 176 rows. I start in 2018 because it is the first full year with online reporting. The outcome is the count of noise requests (both types). The model is a negative binomial regression with the log of 2021 population as an offset, a separate intercept for each year, and standard errors clustered by area.

**Result.** Two covariates:

| Covariate | Rate ratio | 95% interval |
| --- | --- | --- |
| Other requests per resident, per doubling | 1.56 | 1.29 to 1.90 |
| Share of dwellings in apartment buildings, per 10 points | 1.12 | 1.09 to 1.16 |

An area whose residents file twice as many other requests has about 56% more noise requests per resident. Ten more points of dwellings in apartment buildings goes with about 12% more. The unexplained spread between areas (the dispersion parameter) falls by 17% with the first covariate alone and by 76% with both.

Raw rates are strongly clustered on the map (Moran's I 0.68, permutation p below 0.001). The residuals of this model are not (I -0.03, p 0.89). With 22 areas that test has little power, so "no clustering detected" is all it says.

*Noise requests against what the two-covariate model expects, 2018 to 2025, in alphabetical order.*

| Local area | Requests | Expected | Ratio |
| --- | --- | --- | --- |
| Arbutus Ridge | 739 | 781 | 0.95 |
| Downtown | 7,801 | 8,242 | 0.95 |
| Dunbar-Southlands | 1,061 | 847 | 1.25 |
| Fairview | 2,677 | 3,087 | 0.87 |
| Grandview-Woodland | 2,717 | 2,618 | 1.04 |
| Hastings-Sunrise | 1,693 | 1,597 | 1.06 |
| Kensington-Cedar Cottage | 2,644 | 2,478 | 1.07 |
| Kerrisdale | 600 | 865 | 0.69 |
| Killarney | 1,139 | 1,168 | 0.97 |
| Kitsilano | 3,502 | 3,510 | 1.00 |
| Marpole | 1,173 | 1,637 | 0.72 |
| Mount Pleasant | 3,776 | 3,494 | 1.08 |
| Oakridge | 826 | 715 | 1.15 |
| Renfrew-Collingwood | 2,050 | 2,468 | 0.83 |
| Riley Park | 1,624 | 1,340 | 1.21 |
| Shaughnessy | 487 | 453 | 1.07 |
| South Cambie | 570 | 647 | 0.88 |
| Strathcona | 1,698 | 1,990 | 0.85 |
| Sunset | 1,506 | 1,488 | 1.01 |
| Victoria-Fraserview | 943 | 1,177 | 0.80 |
| West End | 5,773 | 3,917 | 1.47 |
| West Point Grey | 790 | 739 | 1.07 |

After both adjustments the West End still has 1.47 times the requests the model expects. Every other area is between 0.69 and 1.25.

**What this does not show.** That apartments are noisier. One reading is that people in apartment buildings share walls, floors and courtyards, so more sound reaches more people. Another is that they differ in how ready they are to report. The coefficient is all of that at once.

**A model I tried that tells you nothing, and why.** Adding the share of renters, licensed restaurants, bars and venues per resident, and new-building and demolition permits per dwelling:

*The five-covariate model.*

| Covariate | Rate ratio | 95% interval |
| --- | --- | --- |
| Other requests per resident, per doubling | 1.58 | 1.25 to 1.99 |
| Share of dwellings in apartment buildings, per 10 points | 1.04 | 0.97 to 1.13 |
| Share of households renting, per 10 points | 1.03 | 0.92 to 1.15 |
| Restaurants, bars and venues per resident, per doubling | 1.04 | 0.88 to 1.22 |
| New-building and demolition permits per dwelling, per doubling | 0.93 | 0.86 to 1.01 |

Only the general-reporting term keeps an interval that excludes 1. Across 22 areas the share of apartments moves together with the share of renters (correlation 0.87), with venues per resident (0.81) and against heavy permits per dwelling (-0.91). Dense areas rent, have the bars and are not where houses get torn down. The data cannot say which of these goes with noise complaints, and anyone who reports "venues predict complaints" or "renters complain more" from area-level data like this has picked one name for a bundle.

**Construction permits, within areas.** A fairer test of a proxy holds the area fixed: in years when an area has more new-building and demolition permits, does it have more noise requests? With area and year intercepts (Poisson, clustered errors), a doubling of those permits goes with a rate ratio of 1.00 (0.93 to 1.08). For the construction noise type alone, 2018 to 2023 while that type was stable, it is 1.03 (0.91 to 1.17). No association that I can detect. That is weak evidence of absence: a permit's issue year is not the year of the digging, a count of permits ignores their size, and a local area is far bigger than the reach of a jackhammer.

**Robustness of the two-covariate model.**

| Check | Other requests, per doubling | Apartments, per 10 points |
| --- | --- | --- |
| As reported | 1.56 (1.29 to 1.90) | 1.12 (1.09 to 1.16) |
| Poisson instead of negative binomial | 1.40 (1.11 to 1.78) | 1.14 (1.10 to 1.18) |
| Occupied dwellings as the exposure | 1.50 (1.27 to 1.78) | 1.10 (1.07 to 1.12) |
| Last three complete years only | 1.49 (1.24 to 1.78) | 1.13 (1.10 to 1.16) |
| Leaving out one area at a time, range of estimates | 1.53 to 1.75 | 1.10 to 1.13 |

The apartment estimate is lowest without the West End and never reaches 1.

**Modelling choices, all of them.**

- Outcome: both noise types added, because neither is stable alone (section 4).
- Window: 2018 to 2025, so that the channel mix is roughly constant. The current, partial year is left out.
- Negative binomial, not Poisson: the counts are far more spread out than Poisson allows (dispersion 0.19 with year intercepts only). Dispersion is estimated by maximum likelihood, then held fixed for the clustered errors.
- Offset: log of 2021 population, fixed over the window. It is stale by the end.
- Year intercepts absorb anything city-wide: the pandemic, form changes, growth in 3-1-1 use.
- Errors clustered by area, because an area's years are not independent. With 22 clusters these intervals are somewhat too narrow. I report them and do not lean on the second decimal.
- Logged covariates are reported per doubling. Shares are reported per 10 percentage points.
- "Other requests" excludes every category this project tracks, so noise is not on both sides.
- Census figures are sums over dissemination areas assigned to the local area that holds most of their land. 41 of 1,018 straddle a boundary, with 26,719 residents. The 22 areas sum to 662,789, against 663,894 published for the city and Musqueam 2 (minus 0.17%).
- Licensed premises are counted per area from one licence year. No business is named or located.
- Moran's I uses shared borders, row-standardised, with 9,999 permutations and a fixed seed.
- No causal claim is made anywhere. The data are 22 areas observed, not assigned.

## 9. Changes in the data itself

These explain more of the "trends" than anything in the city does.

| When | What changed | What it does to a naive reading |
| --- | --- | --- |
| July 2010 | The general noise type begins. The request data starts in 2009. | 2011 is the first full year. Earlier noise complaints are not in the data. |
| 2014 to 2016 | The app starts taking some request types, not noise. | All requests grow faster than noise requests. |
| October 2016 | Construction noise gets its own type. | The general type falls 47% on the phone line, summer on summer. |
| July 2017 | Noise can be reported by web form and app. E-mail stops. | Requests go from 2,628 in 2016 to 5,296 in 2019. Night requests appear. |
| 2020 to 2022 | Many noise requests have no local area: 11% in 2021. | Every area's count is too low in those years, by an unknown and probably uneven amount. |
| August 2022 | The city replaces its case system. 71 types first appear on or after the day, 70 had ended before it. | "Other requests" is not the same basket before and after. |
| May 2024 | Online reports stop arriving under the construction type. | One type falls 55%, the other rises 11%. |

Other things I checked:

- **Missing area.** 2,627 noise requests have no local area. In 2025 it is 1.3%. Across all request types 15% have none, mostly types that are not about a place.
- **Duplicates.** 27 rows are identical to another row in every column I downloaded, 13 of them noise. Without an identifier I cannot tell a duplicate from two requests in the same second. I kept them.
- **Repeat requests.** Several requests about one source are several rows. There is no way to group them, and there should not be.
- **Retired types.** 48 types are marked "ZZ OLD" by the city.
- **Time zone.** Timestamps are published in UTC. I convert to Vancouver time before taking the hour, the day or the year.

## 10. What a crowd-measured map could add, and what it could not

Adam's [noise-log](https://github.com/ACHultman/noise-log) is an app for logging noise on your own phone. It has a designed, unbuilt option to share reduced records to a common map ([design note](https://github.com/ACHultman/noise-log/blob/main/docs/crowd-map.md)). This report is the baseline that map would be compared with.

What a crowd map could add that this data cannot:

- **What the sound was.** A category chosen by the person who heard it, and a spectrum shape. 3-1-1 has two types.
- **When it happened.** The hour of the sound, not the hour of the paperwork.
- **How long, and how much above quiet.** A duration bucket and a level relative to that phone's own baseline. 3-1-1 has nothing.
- **Noise nobody complains about.** Traffic, aircraft, the street. There is no form for those, so there is no row.
- **Disturbance below the threshold of complaining.** Most people who are bothered never file.

What this data has that a crowd map would not:

- **Coverage that does not depend on recruitment.** Every area, every year since 2011, 5,856 requests a year. A pilot will have far fewer people than that.
- **A known process.** For all its faults, the route a complaint takes is documented and stable for years at a time.
- **Enough volume for the small-count rule.** See the table below.

What neither has: a measurement. Phone levels are relative to each phone. Both are records of people being bothered. Both are biased towards those who know the tool exists.

## 11. How the pilot should be evaluated against this baseline

Written before any pilot data exists, so that the test cannot be fitted to the result.

**The grain.** Compare by local area and by part of day, pooled over the whole pilot. Not by month, not by hour. In 2023 to 2025 the median area had 16 noise requests in a month, and 31% of area-months had fewer than 10. By area and hour of the week, only 16% of cells reach 10 over three years. The baseline cannot support a finer comparison, and a pilot with fewer people than the city has complainers cannot either.

**Questions, each with what would count as an answer.**

1. *Does the pilot see the same places?* Rank correlation between pilot records per contributor-week and 3-1-1 noise requests per resident, across areas with at least five contributors. A high value is not success: it may only mean both are measuring who complains. Report it with the number of areas it rests on.
2. *Does it see different hours?* Share of pilot records at night against the 37% of online 3-1-1 requests opened at night. A lower night share in the pilot would suggest people file complaints when woken and log at other times. A higher one would suggest the complaint record misses night noise. Either is worth knowing.
3. *Does it see sources 3-1-1 has no form for?* Share of pilot records in categories with no 3-1-1 type (traffic, aircraft, street). This is the clearest thing the pilot can add. If it is small, the map is a slower copy of 3-1-1.
4. *Is it the same people?* Ask contributors, once, whether they have filed a 3-1-1 noise request in the past year. If most have, the pilot samples the same population and inherits its biases.
5. *Does the season look the same?* Only if the pilot runs across a summer. The baseline's July rate is 2.6 times its January rate.

**What would count against the pilot.** Fewer than five contributors in most areas. Records concentrated in a handful of people. No category that 3-1-1 lacks. Any of these means the map cannot say more than this report does.

**What must not be done with either.** No ranking of areas presented as a ranking of noise. No comparison of decibels across phones. No cell shown below its minimum: 10 requests here, five contributors there. No join of the two datasets below the local area.

## Reproduce

```
uv sync
uv run noise-baseline all
```

That downloads the sources (cached in `data/raw/`), checks them, and rewrites the published tables, the findings, this report and the site data. The published tables alone are enough to re-draw every chart; the models need the download. Sources, licences and checksums are in `site/data/manifest.json`. Column meanings are in `docs/data-dictionary.md`.
