"""Inventory of the FCC download tree, with every field cross-checked against the filename."""

import csv
import io
import re
import zipfile
from dataclasses import dataclass
from pathlib import Path

from coverage_pipeline import paths
from coverage_pipeline.tiers import tier_for_source

FILENAME_RE = re.compile(
    r"^bdc_(?P<fips>\d{2})_(?P<pid>\d+)_"
    r"(?P<tech>4GLTE|5GNR_7_1|5GNR_35_3|3G|MobileVoice)_"
    r"mobile_(?P<kind>broadband|voice)_h3_"
    r"(?P<vintage>[A-Z]\d{2})_(?P<gen>\d{2}[a-z]{3}\d{4})\.zip$"
)

PROVIDER_LIST_RE = re.compile(r"^bdc_us_provider_list_(?P<vintage>[A-Z]\d{2})_.*\.zip$")

STATE_NAMES = {
    "01": "Alabama",
    "02": "Alaska",
    "04": "Arizona",
    "05": "Arkansas",
    "06": "California",
    "08": "Colorado",
    "09": "Connecticut",
    "10": "Delaware",
    "11": "District of Columbia",
    "12": "Florida",
    "13": "Georgia",
    "15": "Hawaii",
    "16": "Idaho",
    "17": "Illinois",
    "18": "Indiana",
    "19": "Iowa",
    "20": "Kansas",
    "21": "Kentucky",
    "22": "Louisiana",
    "23": "Maine",
    "24": "Maryland",
    "25": "Massachusetts",
    "26": "Michigan",
    "27": "Minnesota",
    "28": "Mississippi",
    "29": "Missouri",
    "30": "Montana",
    "31": "Nebraska",
    "32": "Nevada",
    "33": "New Hampshire",
    "34": "New Jersey",
    "35": "New Mexico",
    "36": "New York",
    "37": "North Carolina",
    "38": "North Dakota",
    "39": "Ohio",
    "40": "Oklahoma",
    "41": "Oregon",
    "42": "Pennsylvania",
    "44": "Rhode Island",
    "45": "South Carolina",
    "46": "South Dakota",
    "47": "Tennessee",
    "48": "Texas",
    "49": "Utah",
    "50": "Vermont",
    "51": "Virginia",
    "53": "Washington",
    "54": "West Virginia",
    "55": "Wisconsin",
    "56": "Wyoming",
    "60": "American Samoa",
    "66": "Guam",
    "69": "Northern Mariana Islands",
    "72": "Puerto Rico",
    "78": "Virgin Islands",
}

EXPECTED_TECHS = ("4GLTE", "5GNR_7_1", "5GNR_35_3", "MobileVoice")


@dataclass(frozen=True)
class SourceFile:
    zip_path: Path
    carrier_dir: str
    state_dir: str
    state_fips: str
    provider_id: int
    tech_token: str
    tier: int
    vintage_code: str
    generated: str
    is_voice: bool

    @property
    def extracted_name(self) -> str:
        return self.zip_path.name.removesuffix(".zip") + ".gpkg"


@dataclass(frozen=True)
class Manifest:
    files: tuple[SourceFile, ...]
    provider_names: dict[int, str]
    states: tuple[str, ...]
    carriers: tuple[str, ...]
    vintage_code: str

    def by_carrier(self) -> dict[str, list[SourceFile]]:
        grouped: dict[str, list[SourceFile]] = {c: [] for c in self.carriers}
        for f in self.files:
            grouped[f.carrier_dir].append(f)
        return grouped

    def provider_id_for(self, carrier_dir: str) -> int:
        ids = {f.provider_id for f in self.files if f.carrier_dir == carrier_dir}
        if len(ids) != 1:
            raise ValueError(f"carrier dir {carrier_dir!r} maps to provider ids {sorted(ids)}")
        return ids.pop()


def _parse_source(zip_path: Path, carrier_dir: str, state_dir: str) -> SourceFile:
    m = FILENAME_RE.match(zip_path.name)
    if not m:
        raise ValueError(f"unrecognized BDC filename: {zip_path}")
    tech = m["tech"]
    is_voice = m["kind"] == "voice"
    if is_voice != (tech == "MobileVoice"):
        raise ValueError(f"technology token and broadband/voice kind disagree: {zip_path}")
    return SourceFile(
        zip_path=zip_path,
        carrier_dir=carrier_dir,
        state_dir=state_dir,
        state_fips=m["fips"],
        provider_id=int(m["pid"]),
        tech_token=tech,
        tier=tier_for_source(tech),
        vintage_code=m["vintage"],
        generated=m["gen"],
        is_voice=is_voice,
    )


def _load_provider_names(data_root: Path) -> dict[int, str]:
    matches = [p for p in data_root.glob("*.zip") if PROVIDER_LIST_RE.match(p.name)]
    if not matches:
        return {}
    names: dict[int, str] = {}
    with zipfile.ZipFile(matches[0]) as z:
        csv_names = [n for n in z.namelist() if n.lower().endswith(".csv")]
        if not csv_names:
            raise ValueError(f"provider list {matches[0]} contains no CSV")
        with z.open(csv_names[0]) as fh:
            reader = csv.DictReader(io.TextIOWrapper(fh, encoding="utf-8-sig"))
            for row in reader:
                names[int(row["provider_id"])] = row["holding_company"]
    return names


def build_manifest(data_root: Path | None = None) -> Manifest:
    root = data_root or paths.DATA_ROOT
    if not root.is_dir():
        raise FileNotFoundError(f"data root not found: {root}")

    files: list[SourceFile] = []
    for carrier_path in sorted(p for p in root.iterdir() if p.is_dir()):
        for state_path in sorted(p for p in carrier_path.iterdir() if p.is_dir()):
            for zip_path in sorted(state_path.glob("*.zip")):
                files.append(_parse_source(zip_path, carrier_path.name, state_path.name))

    if not files:
        raise ValueError(f"no BDC coverage archives found under {root}")

    vintages = {f.vintage_code for f in files}
    if len(vintages) != 1:
        raise ValueError(
            f"mixed data vintage across the tree: {sorted(vintages)}. "
            "Every provider must use the same 'Availability Data As Of' date."
        )

    return Manifest(
        files=tuple(files),
        provider_names=_load_provider_names(root),
        states=tuple(sorted({f.state_fips for f in files})),
        carriers=tuple(sorted({f.carrier_dir for f in files})),
        vintage_code=vintages.pop(),
    )


def report_gaps(manifest: Manifest) -> list[str]:
    have = {(f.carrier_dir, f.state_fips, f.tech_token) for f in manifest.files}
    return [
        f"{carrier} / {fips} ({STATE_NAMES.get(fips, 'unknown state')}) has no {tech} file"
        for carrier in manifest.carriers
        for fips in manifest.states
        for tech in EXPECTED_TECHS
        if (carrier, fips, tech) not in have
    ]


def print_manifest(manifest: Manifest) -> None:
    print(f"vintage {manifest.vintage_code}, {len(manifest.files)} coverage archives")
    print(f"carriers: {', '.join(manifest.carriers)}")
    labeled = ", ".join(f"{s} {STATE_NAMES.get(s, '?')}" for s in manifest.states)
    print(f"states:   {labeled}")
    for carrier in manifest.carriers:
        pid = manifest.provider_id_for(carrier)
        name = manifest.provider_names.get(pid, "(not in provider list)")
        print(f"\n  {carrier}  provider_id={pid}  {name}")
        header = f"    {'state':<14}" + "".join(f"{t:>13}" for t in EXPECTED_TECHS)
        print(header)
        for fips in manifest.states:
            present = {
                f.tech_token
                for f in manifest.files
                if f.carrier_dir == carrier and f.state_fips == fips
            }
            marks = "".join(f"{'yes' if t in present else 'MISSING':>13}" for t in EXPECTED_TECHS)
            print(f"    {fips} {STATE_NAMES.get(fips, '?'):<11}{marks}")
