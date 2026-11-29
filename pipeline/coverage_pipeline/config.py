"""Reader for config/providers.json, the single place providers and MVNOs are declared."""

import json
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from coverage_pipeline import paths


@dataclass(frozen=True)
class Provider:
    slug: str
    display_name: str
    provider_id: int
    hue: int
    data_dir: str


@dataclass(frozen=True)
class Mvno:
    slug: str
    display_name: str
    host: str


@dataclass(frozen=True)
class ProvidersConfig:
    as_of_label: str
    providers: tuple[Provider, ...]
    mvnos: tuple[Mvno, ...]
    palette: tuple[int, ...]

    def by_data_dir(self, data_dir: str) -> Provider:
        for p in self.providers:
            if p.data_dir == data_dir:
                return p
        raise KeyError(
            f"no provider in config/providers.json has dataDir {data_dir!r}. "
            "Add an entry for it before running the pipeline."
        )

    def by_provider_id(self, provider_id: int) -> Provider:
        for p in self.providers:
            if p.provider_id == provider_id:
                return p
        raise KeyError(f"no provider in config/providers.json has providerId {provider_id}")


@lru_cache(maxsize=1)
def load_config(path: Path | None = None) -> ProvidersConfig:
    raw = json.loads((path or paths.PROVIDERS_CONFIG).read_text())
    return ProvidersConfig(
        as_of_label=raw["asOfLabel"],
        providers=tuple(
            Provider(p["slug"], p["displayName"], p["providerId"], p["hue"], p["dataDir"])
            for p in raw["providers"]
        ),
        mvnos=tuple(Mvno(m["slug"], m["displayName"], m["host"]) for m in raw["mvnos"]),
        palette=tuple(raw["palette"]),
    )
