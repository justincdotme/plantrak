export const env = {
  routerUrl: import.meta.env.VITE_ROUTER_URL ?? 'https://router.project-osrm.org',
  geocoderUrl: import.meta.env.VITE_GEOCODER_URL ?? 'https://photon.komoot.io',
  basemapStyle:
    import.meta.env.VITE_BASEMAP_STYLE ?? 'https://tiles.openfreemap.org/styles/positron',
  pmtilesUrl: import.meta.env.VITE_PMTILES_URL ?? '/data/coverage.pmtiles',
  metaUrl: import.meta.env.VITE_META_URL ?? '/data/coverage.meta.json',
  footprintUrl: import.meta.env.VITE_FOOTPRINT_URL ?? '/data/footprint.geojson',
} as const;
