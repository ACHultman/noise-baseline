"""How the city's service request types are grouped here, and the other fixed vocabularies.

The groups are mine, not the city's. Each one lists the exact type names it
takes. Anything not listed is "other". If the city renames a type, the listed
name stops receiving rows and the pipeline stops (see `validate.check_requests`).
"""

from __future__ import annotations

from dataclasses import dataclass

# Counts from 1 to MIN_CELL - 1 are never published. See docs/privacy.md.
MIN_CELL = 10


@dataclass(frozen=True)
class Category:
    key: str
    label: str
    types: tuple[str, ...]
    note: str
    # A type listed here must still be receiving requests, or the run stops.
    watched: bool = True


GENERAL_NOISE_TYPE = "Noise on Private Property Case"
CONSTRUCTION_NOISE_TYPE = "Private Property Construction Noise Case"
NOISE_TYPES = (GENERAL_NOISE_TYPE, CONSTRUCTION_NOISE_TYPE)

CATEGORIES: tuple[Category, ...] = (
    Category(
        "noise",
        "Noise on private property",
        NOISE_TYPES,
        "Both noise types together: the general one (music, parties, machinery, voices) and the "
        "construction one. The city split construction noise out in October 2016 and most online "
        "reports went back to the general type in May 2024, so only the sum is comparable over "
        "time. Neither type says what the sound was.",
    ),
    Category(
        "construction_concern",
        "Private property construction concern",
        ("Private Property Construction Concern Case",),
        "Construction complaints that are not filed as noise: work without a permit, site safety, "
        "hours. Some are about noise. The type does not say.",
    ),
    Category(
        "street_construction",
        "Street and utility construction concern",
        (
            "Street Construction Concern Case",
            "Sewer Construction Concern Case",
            "Waterworks Operations Construction Concern Case",
            "Traffic Operations Construction Concern Case",
            "City Construction Project Concern Case",
            "Construction Related Concerns Case",
        ),
        "Concerns about the city's own and utility works in the street.",
        watched=False,
    ),
    Category(
        "animal",
        "Animal concern",
        ("Animal Concern Case",),
        "Includes barking, and also dogs off leash, bites and welfare. The type does not say which.",
    ),
    Category(
        "property",
        "Private property concern",
        ("Private Property Concern Case",),
        "Untidy premises, overgrowth and similar. A neighbour-complaint type with no sound in it, "
        "kept as a comparison.",
    ),
    Category(
        "short_term_rental",
        "Short-term rental concern",
        ("Short-Term Rental Concern Case",),
        "Kept as a comparison. Starts July 2017.",
        watched=False,
    ),
)
OTHER = Category("other", "All other requests", (), "Every other service request type.", False)

CATEGORY_KEYS = tuple(c.key for c in CATEGORIES) + (OTHER.key,)
CATEGORY_LABELS = {c.key: c.label for c in (*CATEGORIES, OTHER)}
TYPE_TO_CATEGORY = {t: c.key for c in CATEGORIES for t in c.types}

# How a request arrived. The city's values, grouped.
CHANNEL_GROUPS = {
    "Phone": "Phone",
    "WEB": "Web",
    "Mobile App": "Mobile app",
    "E-mail": "E-mail",
}
CHANNEL_OTHER = "Other"
CHANNEL_KEYS = ("Phone", "Web", "Mobile app", "E-mail", "Other")

# Parts of the day, by the hour a request was opened, Vancouver time.
# "night" is exactly the hours the 3-1-1 phone line is closed.
DAYPARTS = (
    ("night", "Night, 22:00 to 06:59", (22, 23, 0, 1, 2, 3, 4, 5, 6)),
    ("morning", "Morning, 07:00 to 11:59", (7, 8, 9, 10, 11)),
    ("afternoon", "Afternoon, 12:00 to 16:59", (12, 13, 14, 15, 16)),
    ("evening", "Evening, 17:00 to 21:59", (17, 18, 19, 20, 21)),
)
DAYPART_KEYS = tuple(d[0] for d in DAYPARTS)
HOUR_TO_DAYPART = {h: key for key, _, hours in DAYPARTS for h in hours}

# Before and after noise could be reported online. Hours are not comparable across the two.
ERAS = (
    ("2010-2017", "2010 to 2017: phone and e-mail", 2010, 2017),
    ("2018-now", "2018 on: web form and app available", 2018, 9999),
)

UNKNOWN_AREA = "Unknown"
