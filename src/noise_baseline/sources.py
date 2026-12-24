"""What the pipeline reads, from where, and what it expects to find there.

Every source is asked for named fields only. Address, latitude and longitude
exist on the 3-1-1 datasets and are never requested. Business names and permit
applicants are never requested either: those two datasets are aggregated by the
portal before anything is downloaded.
"""

from __future__ import annotations

from dataclasses import dataclass, field

PORTAL = "https://opendata.vancouver.ca"
PORTAL_API = f"{PORTAL}/api/explore/v2.1/catalog/datasets"
STATCAN_SDMX = "https://api.statcan.gc.ca/census-recensement/profile/sdmx/rest"
STATCAN_GEO = (
    "https://geo.statcan.gc.ca/geo_wa/rest/services/2021/Cartographic_boundary_files/MapServer"
)

# Says what this is and where to find it. No personal contact details.
USER_AGENT = "noise-baseline/0.1 (+https://github.com/ACHultman/noise-baseline)"

CITY_LICENCE = "Open Government Licence - Vancouver"
CITY_LICENCE_URL = "https://opendata.vancouver.ca/pages/licence/"
CITY_ATTRIBUTION = "Contains information licensed under the Open Government Licence – Vancouver."
STATCAN_LICENCE = "Statistics Canada Open Licence"
STATCAN_LICENCE_URL = "https://www.statcan.gc.ca/en/reference/licence"
STATCAN_ATTRIBUTION = (
    "Adapted from Statistics Canada, Census Profile, 2021 Census of Population, and 2021 Census "
    "cartographic boundary files. This does not constitute an endorsement by Statistics Canada "
    "of this product."
)

# The 22 local areas. A value outside this list in any source stops the run.
LOCAL_AREAS = (
    "Arbutus Ridge",
    "Downtown",
    "Dunbar-Southlands",
    "Fairview",
    "Grandview-Woodland",
    "Hastings-Sunrise",
    "Kensington-Cedar Cottage",
    "Kerrisdale",
    "Killarney",
    "Kitsilano",
    "Marpole",
    "Mount Pleasant",
    "Oakridge",
    "Renfrew-Collingwood",
    "Riley Park",
    "Shaughnessy",
    "South Cambie",
    "Strathcona",
    "Sunset",
    "Victoria-Fraserview",
    "West End",
    "West Point Grey",
)


@dataclass(frozen=True)
class PortalDataset:
    """One dataset on the city's Opendatasoft portal."""

    key: str
    dataset_id: str
    # Field name to the type the portal's metadata must report for it.
    fields: dict[str, str]
    # Fewer rows than this means the export is broken, not that the city shrank.
    min_rows: int
    export_format: str
    # Query parameters for the export. `select` is always explicit.
    params: dict[str, str] = field(default_factory=dict)

    @property
    def meta_url(self) -> str:
        return f"{PORTAL_API}/{self.dataset_id}"

    @property
    def export_url(self) -> str:
        return f"{PORTAL_API}/{self.dataset_id}/exports/{self.export_format}"

    @property
    def page_url(self) -> str:
        return f"{PORTAL}/explore/dataset/{self.dataset_id}/"


_REQUEST_FIELDS = {
    "department": "text",
    "service_request_type": "text",
    "status": "text",
    "closure_reason": "text",
    "service_request_open_timestamp": "datetime",
    "service_request_close_date": "date",
    "last_modified_timestamp": "datetime",
    "local_area": "text",
    "channel": "text",
}
# Present on the portal, deliberately not requested.
REQUEST_FIELDS_NOT_TAKEN = ("address", "latitude", "longitude", "geom")

DATASETS: dict[str, PortalDataset] = {
    d.key: d
    for d in (
        PortalDataset(
            key="requests_current",
            dataset_id="3-1-1-service-requests",
            fields=_REQUEST_FIELDS,
            min_rows=1_000_000,
            export_format="parquet",
            params={"select": ",".join(_REQUEST_FIELDS)},
        ),
        PortalDataset(
            key="requests_archive",
            dataset_id="3-1-1-service-requests-2009-2021",
            fields=_REQUEST_FIELDS,
            min_rows=2_000_000,
            export_format="parquet",
            params={"select": ",".join(_REQUEST_FIELDS)},
        ),
        PortalDataset(
            key="areas",
            dataset_id="local-area-boundary",
            fields={"name": "text", "geom": "geo_shape"},
            min_rows=22,
            export_format="geojson",
            params={"select": "name,geom"},
        ),
        PortalDataset(
            key="permits",
            dataset_id="issued-building-permits",
            fields={"issueyear": "text", "geolocalarea": "text", "typeofwork": "text"},
            min_rows=40_000,
            export_format="csv",
            # Counted by the portal. No permit row, address or applicant is downloaded.
            params={
                "select": "issueyear,geolocalarea,typeofwork,count(*) as n",
                "group_by": "issueyear,geolocalarea,typeofwork",
                "delimiter": ",",
            },
        ),
        PortalDataset(
            key="licences",
            dataset_id="business-licences",
            fields={
                "folderyear": "text",
                "localarea": "text",
                "businesstype": "text",
                "status": "text",
            },
            min_rows=150_000,
            export_format="csv",
            # Counted by the portal. No business name or address is downloaded.
            params={
                "select": "folderyear,localarea,businesstype,status,count(*) as n",
                "group_by": "folderyear,localarea,businesstype,status",
                "delimiter": ",",
            },
        ),
    )
}

# Census Profile characteristics taken for each dissemination area.
CENSUS_CHARACTERISTICS = {
    1: "population",
    4: "dwellings_total",
    5: "dwellings_occupied",
    41: "structure_total",
    42: "single_detached",
    43: "semi_detached",
    44: "row_house",
    45: "duplex_apartment",
    46: "apartment_under_5",
    47: "apartment_5_plus",
    48: "other_attached",
    49: "movable",
    1400: "tenure_total",
    1401: "owner",
    1402: "renter",
}
# Vancouver (census subdivision) and Musqueam 2, used only to check the totals.
CENSUS_CHECK_AREAS = {"2021A00055915022": "Vancouver CSD", "2021A00055915803": "Musqueam 2"}
# A box around the city. Dissemination areas are then kept or dropped by overlap.
CITY_BBOX = (-123.23, 49.19, -123.02, 49.32)
