#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
exec docker compose -f pipeline/docker-compose.pipeline.yml run --rm pipeline \
  python -m coverage_pipeline "$@"
