#!/usr/bin/env bash
# Files FCC Broadband Data Collection downloads into carrier-trak-data/ so
# the pipeline can find them.  The user downloads zips through a browser;
# this script sorts them into the directory tree that manifest.py expects.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# Override with CARRIER_DATA_DIR for testing against a throwaway tree.
CARRIER_DATA_DIR="${CARRIER_DATA_DIR:-"$REPO_ROOT/carrier-trak-data"}"
PROVIDERS_JSON="$REPO_ROOT/config/providers.json"

# ── FIPS-to-state table (50 states, DC, 5 inhabited territories) ───────────
declare -A FIPS_STATE=(
  [01]=alabama       [02]=alaska        [04]=arizona       [05]=arkansas
  [06]=california    [08]=colorado      [09]=connecticut   [10]=delaware
  [11]=dc            [12]=florida       [13]=georgia       [15]=hawaii
  [16]=idaho         [17]=illinois      [18]=indiana       [19]=iowa
  [20]=kansas        [21]=kentucky      [22]=louisiana     [23]=maine
  [24]=maryland      [25]=massachusetts [26]=michigan      [27]=minnesota
  [28]=mississippi   [29]=missouri      [30]=montana       [31]=nebraska
  [32]=nevada        [33]=new-hampshire [34]=new-jersey    [35]=new-mexico
  [36]=new-york      [37]=north-carolina [38]=north-dakota [39]=ohio
  [40]=oklahoma      [41]=oregon        [42]=pennsylvania  [44]=rhode-island
  [45]=south-carolina [46]=south-dakota [47]=tennessee     [48]=texas
  [49]=utah          [50]=vermont       [51]=virginia      [53]=washington
  [54]=west-virginia [55]=wisconsin     [56]=wyoming
  [60]=american-samoa [66]=guam         [69]=northern-mariana-islands
  [72]=puerto-rico   [78]=us-virgin-islands
)

EXPECTED_TECHS=(4GLTE 5GNR_7_1 5GNR_35_3 MobileVoice)

# ── Regex matching FILENAME_RE from manifest.py ───────────────────────────
# bdc_<fips>_<pid>_<tech>_mobile_(broadband|voice)_h3_<vintage>_<gen>.zip
COVERAGE_RE='^bdc_([0-9]{2})_([0-9]+)_(4GLTE|5GNR_7_1|5GNR_35_3|3G|MobileVoice)_mobile_(broadband|voice)_h3_[A-Z][0-9]{2}_[0-9]{2}[a-z]{3}[0-9]{4}\.zip$'

PROVIDER_LIST_RE='^bdc_us_provider_list_[A-Z][0-9]{2}_.*\.zip$'

CENSUS_RE='^cb_[0-9]{4}_us_.*\.zip$'

# ── Usage ──────────────────────────────────────────────────────────────────
usage() {
  cat <<'EOF'
Usage: ./scripts/import-bdc.sh [SOURCE_DIR] [--move] [--run] [--dry-run] [--help]

Files FCC Broadband Data Collection downloads into carrier-trak-data/.

Arguments:
  SOURCE_DIR   Folder containing downloaded zips (default: ./downloads).

Options:
  --move       Move files instead of copying (default is copy).
  --run        Run the pipeline after filing (./pipeline/run.sh all).
  --dry-run    Print what would happen without changing anything.
  --help       Show this message and exit.

Environment:
  CARRIER_DATA_DIR  Override the destination tree (default: carrier-trak-data/).
                    Useful for testing against a throwaway directory.

The script places coverage zips into carrier-trak-data/<carrier>/<state>/,
provider list zips at carrier-trak-data/, and Census boundary zips at
carrier-trak-data/. Provider IDs are resolved via config/providers.json.
Re-running is safe; files already present with the same size are skipped.
EOF
}

# ── Parse args ─────────────────────────────────────────────────────────────
SOURCE_DIR=""
OPT_MOVE=false
OPT_RUN=false
OPT_DRY=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --move)    OPT_MOVE=true; shift ;;
    --run)     OPT_RUN=true;  shift ;;
    --dry-run) OPT_DRY=true;  shift ;;
    --help|-h) usage; exit 0 ;;
    -*)        echo "Unknown option: $1" >&2; usage >&2; exit 1 ;;
    *)
      if [[ -n "$SOURCE_DIR" ]]; then
        echo "Too many positional arguments." >&2; usage >&2; exit 1
      fi
      SOURCE_DIR="$1"; shift ;;
  esac
done

SOURCE_DIR="${SOURCE_DIR:-./downloads}"

if [[ ! -d "$SOURCE_DIR" ]]; then
  echo "Source directory does not exist: $SOURCE_DIR" >&2
  exit 1
fi

# ── Load provider ID -> dataDir map from providers.json ────────────────────
if [[ ! -f "$PROVIDERS_JSON" ]]; then
  echo "providers.json not found at $PROVIDERS_JSON" >&2
  exit 1
fi

declare -A PID_TO_DIR=()
TAKEN_HUES=""

eval "$(python3 -c "
import json, sys
with open(sys.argv[1]) as f:
    data = json.load(f)
hues = []
for p in data['providers']:
    pid = p['providerId']
    print(f'PID_TO_DIR[{pid}]={p[\"dataDir\"]}')
    hues.append(str(p['hue']))
print(f'TAKEN_HUES=\"{\" \".join(hues)}\"')
" "$PROVIDERS_JSON")"

# ── Discover zips in SOURCE_DIR ────────────────────────────────────────────
zip_files=()

# Non-recursive first
while IFS= read -r -d '' f; do
  zip_files+=("$f")
done < <(find "$SOURCE_DIR" -maxdepth 1 -name '*.zip' -print0 2>/dev/null | sort -z)

# If nothing found, try recursive
if [[ ${#zip_files[@]} -eq 0 ]]; then
  while IFS= read -r -d '' f; do
    zip_files+=("$f")
  done < <(find "$SOURCE_DIR" -name '*.zip' -print0 2>/dev/null | sort -z)
fi

if [[ ${#zip_files[@]} -eq 0 ]]; then
  echo "No .zip files found in $SOURCE_DIR" >&2
  exit 1
fi

# ── Classify and file each zip ─────────────────────────────────────────────
declare -A PLACED_CARRIERS=()    # carrier|state -> count
declare -A PLACED_TECHS=()      # carrier|state|tech -> 1
PLACED_ROOT=()
SKIPPED=0
UNKNOWN_PIDS=()
UNRECOGNIZED=()
ERRORS=false

place_file() {
  local src="$1" dest="$2"

  if [[ -f "$dest" ]]; then
    local src_size dest_size
    src_size="$(stat --format='%s' "$src" 2>/dev/null || stat -f '%z' "$src")"
    dest_size="$(stat --format='%s' "$dest" 2>/dev/null || stat -f '%z' "$dest")"
    if [[ "$src_size" == "$dest_size" ]]; then
      echo "  skip (already present): $(basename "$dest")"
      SKIPPED=$((SKIPPED + 1))
      return 0
    fi
  fi

  if $OPT_DRY; then
    local verb="copy"
    $OPT_MOVE && verb="move"
    echo "  $verb: $(basename "$src") -> $dest"
    return 0
  fi

  mkdir -p "$(dirname "$dest")"
  if $OPT_MOVE; then
    mv "$src" "$dest"
  else
    cp "$src" "$dest"
  fi
  echo "  placed: $(basename "$dest")"
}

for zip in "${zip_files[@]}"; do
  name="$(basename "$zip")"

  # Coverage file
  if [[ "$name" =~ $COVERAGE_RE ]]; then
    fips="${BASH_REMATCH[1]}"
    pid="${BASH_REMATCH[2]}"
    tech="${BASH_REMATCH[3]}"

    state_name="${FIPS_STATE[$fips]:-}"
    if [[ -z "$state_name" ]]; then
      echo "  warning: unknown FIPS code $fips in $name" >&2
      UNRECOGNIZED+=("$name")
      continue
    fi

    data_dir="${PID_TO_DIR[$pid]:-}"
    if [[ -z "$data_dir" ]]; then
      UNKNOWN_PIDS+=("$pid|$name")
      continue
    fi

    dest="$CARRIER_DATA_DIR/$data_dir/$state_name/$name"
    place_file "$zip" "$dest"

    key="$data_dir|$state_name"
    PLACED_CARRIERS[$key]=$(( ${PLACED_CARRIERS[$key]:-0} + 1 ))
    PLACED_TECHS["$data_dir|$state_name|$tech"]=1
    continue
  fi

  # Provider list
  if [[ "$name" =~ $PROVIDER_LIST_RE ]]; then
    dest="$CARRIER_DATA_DIR/$name"
    place_file "$zip" "$dest"
    PLACED_ROOT+=("$name")
    continue
  fi

  # Census boundary file
  if [[ "$name" =~ $CENSUS_RE ]]; then
    dest="$CARRIER_DATA_DIR/$name"
    place_file "$zip" "$dest"
    PLACED_ROOT+=("$name")
    continue
  fi

  # Unrecognized
  UNRECOGNIZED+=("$name")
done

# ── Unknown provider IDs ──────────────────────────────────────────────────
if [[ ${#UNKNOWN_PIDS[@]} -gt 0 ]]; then
  ERRORS=true
  # Deduplicate by provider ID
  declare -A SEEN_PIDS=()
  echo ""
  echo "ERROR: coverage files reference provider IDs not in config/providers.json:"
  for entry in "${UNKNOWN_PIDS[@]}"; do
    pid="${entry%%|*}"
    fname="${entry#*|}"
    echo "  provider_id=$pid  file=$fname"
    SEEN_PIDS[$pid]=1
  done
  echo ""
  echo "Add an entry for each to config/providers.json under \"providers\":"
  echo ""
  for pid in "${!SEEN_PIDS[@]}"; do
    cat <<EOF
  { "slug": "<short-name>", "displayName": "<Display Name>", "providerId": $pid, "hue": <OKLCH_HUE>, "dataDir": "<dir-name>" }
EOF
  done
  echo ""
  echo "  hue is an OKLCH hue angle in degrees (0-360). Already taken: $TAKEN_HUES"
  echo "  Choose a value that is visually distinct from those."
  echo ""
fi

# ── Unrecognized files ────────────────────────────────────────────────────
if [[ ${#UNRECOGNIZED[@]} -gt 0 ]]; then
  echo ""
  echo "warning: these files did not match any known pattern and were ignored:"
  for f in "${UNRECOGNIZED[@]}"; do
    echo "  $f"
  done
fi

# ── Summary ───────────────────────────────────────────────────────────────
echo ""
total_placed=0
if [[ ${#PLACED_CARRIERS[@]} -gt 0 ]]; then
  echo "Coverage files by carrier/state:"
  for key in $(echo "${!PLACED_CARRIERS[@]}" | tr ' ' '\n' | sort); do
    carrier="${key%%|*}"
    state="${key#*|}"
    count="${PLACED_CARRIERS[$key]}"
    total_placed=$((total_placed + count))
    echo "  $carrier/$state: $count files"
  done
fi

if [[ $SKIPPED -gt 0 ]]; then
  echo "Skipped (already present): $SKIPPED"
fi

if [[ ${#PLACED_ROOT[@]} -gt 0 ]]; then
  echo "Root files:"
  for f in "${PLACED_ROOT[@]}"; do
    echo "  $f"
  done
fi

# ── Completeness check ───────────────────────────────────────────────────
if [[ ${#PLACED_CARRIERS[@]} -gt 0 ]]; then
  echo ""
  missing_any=false
  for key in $(echo "${!PLACED_CARRIERS[@]}" | tr ' ' '\n' | sort); do
    carrier="${key%%|*}"
    state="${key#*|}"
    missing=()
    for tech in "${EXPECTED_TECHS[@]}"; do
      if [[ -z "${PLACED_TECHS["$carrier|$state|$tech"]:-}" ]]; then
        missing+=("$tech")
      fi
    done
    if [[ ${#missing[@]} -gt 0 ]]; then
      missing_any=true
      echo "warning: $carrier/$state is missing: ${missing[*]}"
    fi
  done
  if ! $missing_any; then
    echo "All carrier/state pairs have complete technology sets."
  fi
fi

echo ""

if $ERRORS; then
  echo "Some files could not be placed. See errors above."
  exit 1
fi

# ── Pipeline ──────────────────────────────────────────────────────────────
if $OPT_RUN && ! $OPT_DRY; then
  echo "Running pipeline..."
  exec "$REPO_ROOT/pipeline/run.sh" all
else
  if ! $OPT_DRY; then
    echo "Next step:"
    echo "  ./pipeline/run.sh all"
  fi
fi
