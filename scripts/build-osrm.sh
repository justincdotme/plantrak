#!/usr/bin/env bash
# Prepares a self-hosted OSRM instance from a Geofabrik extract.
#
# Geofabrik is a third-party data provider, so this script never downloads anything without an
# explicit --confirm. Run it yourself; the app does not.
set -euo pipefail

EXTRACT="${OSRM_EXTRACT:-us-west-latest}"
URL="https://download.geofabrik.de/north-america/us-west-latest.osm.pbf"
DEST_DIR="$(cd "$(dirname "$0")/.." && pwd)/osrm-data"
PBF="${DEST_DIR}/${EXTRACT}.osm.pbf"

if [[ "${1:-}" != "--confirm" ]]; then
  cat <<MSG
This will download an OpenStreetMap extract from Geofabrik and run the OSRM MLD pipeline.

  source:      ${URL}
  destination: ${PBF}
  disk needed: roughly 40 GB
  ram needed:  roughly 8 GB during preprocessing

Geofabrik asks that you download deliberately rather than automatically. Re-run with --confirm
to proceed, or download the file yourself and place it at the destination above.
MSG
  exit 1
fi

mkdir -p "${DEST_DIR}"
if [[ -f "${PBF}" ]]; then
  echo "using existing ${PBF}"
else
  echo "downloading ${URL}"
  curl -fL --progress-bar -o "${PBF}" "${URL}"
fi

cd "$(dirname "$0")/.."
OSRM_EXTRACT="${EXTRACT}" docker compose -f docker-compose.osrm.yml --profile prepare \
  run --rm osrm-prepare

cat <<MSG

Done. Start the router with:
  OSRM_EXTRACT=${EXTRACT} docker compose -f docker-compose.osrm.yml up osrm

Then point the app at it:
  echo 'VITE_ROUTER_URL=http://localhost:5000' >> web/.env.local
MSG
