#!/usr/bin/env bash
set -euo pipefail

case "${CANVAS_DESKTOP_MODE:-}" in
  standalone|hosted) ;;
  *) printf '%s\n' 'Choose standalone or hosted desktop qualification.' >&2; exit 2 ;;
esac

if [[ ${CANVAS_INSTALL_PREFLIGHT_ONLY:-0} == 1 || ${CANVAS_DESKTOP_GPU_PREFLIGHT_ONLY:-0} == 1 ]]; then
  printf '%s
' 'Desktop qualification requires all scenarios.' >&2
  exit 2
fi

# The profiles independently install and verify the same freshly signed fixture.
umask 077
package_dir=$(mktemp -d)
trap 'rm -rf -- "$package_dir"' EXIT
node "$(dirname "$0")/package-fixture.cjs" "$package_dir"
export CANVAS_DESKTOP_FIXTURE_PACKAGE="$package_dir"
export CANVAS_DESKTOP_CORE_SAM_SETTLED="$package_dir/core-sam-settled"
export CANVAS_DESKTOP_FILTERS_SETTLED="$package_dir/filters-settled"
export CANVAS_DESKTOP_FILTERS_EXITED="$package_dir/filters-exited"
export CANVAS_DESKTOP_CORE_READY="$package_dir/core-ready"

# Bound native software-renderer threads when multiple real shells are active.
export LP_NUM_THREADS=1
export RAYON_NUM_THREADS=2

# Each section has its own X server, temporary profile and original fixture watchdog.
# The workflow applies the existing 660-second deadline to the complete set.
run_section() {
  if [[ $1 == models || $1 == design-variants ]]; then
    while [[ ! -f "$CANVAS_DESKTOP_CORE_SAM_SETTLED" ]] && kill -0 "$core_pid" 2>/dev/null; do
      sleep 0.5
    done
  fi
  if [[ $1 == design-vector && "$CANVAS_DESKTOP_MODE" == hosted ]]; then
    while [[ ! -f "$CANVAS_DESKTOP_CORE_READY" ]] && kill -0 "$core_pid" 2>/dev/null; do
      sleep 0.5
    done
  fi
  printf 'Starting %s desktop qualification for %s.\n' "$1" "$CANVAS_DESKTOP_MODE"
  local status=0
  CANVAS_DESKTOP_SECTION="$1" xvfb-run -a npm run test:desktop || status=$?
  if [[ $1 == filters ]]; then
    if (( status == 0 )) && [[ ! -f "$CANVAS_DESKTOP_FILTERS_SETTLED" ]]; then
      printf '%s\n' 'The filters process exited without its required completion receipt.' >&2
      status=1
    fi
    if (( status != 0 )); then
      printf 'failed\n' > "$CANVAS_DESKTOP_FILTERS_EXITED"
    fi
  fi
  return "$status"
}

start_section() {
  run_section "$1" &
  section_pid=$!
}

failed=0
finish_section() {
  if wait "$2"; then
    printf '%s desktop qualification passed for %s.\n' "$1" "$CANVAS_DESKTOP_MODE"
  else
    printf '%s desktop qualification failed for %s.\n' "$1" "$CANVAS_DESKTOP_MODE" >&2
    failed=1
  fi
}

start_section core
core_pid=$section_pid
start_section filters
filters_pid=$section_pid
start_section design-effects
design_effects_pid=$section_pid
start_section design
design_pid=$section_pid
# The CPU text proof does not use the filter profile or its renderer resources.
start_section design-text
design_text_pid=$section_pid
start_section design-variants
design_variants_pid=$section_pid
# Both sections wait for the original core SAM operation to release its native model resources.
start_section models
models_pid=$section_pid

# Hosted vector can install and open the independently signed workspace early.
# Vector rendering in either mode still begins after the filters proof settles.
if [[ "$CANVAS_DESKTOP_MODE" == standalone ]]; then
  while [[ ! -f "$CANVAS_DESKTOP_FILTERS_SETTLED" ]] && kill -0 "$filters_pid" 2>/dev/null; do
    sleep 0.5
  done
fi
start_section design-vector
design_vector_pid=$section_pid

finish_section core "$core_pid"
finish_section filters "$filters_pid"
finish_section design-vector "$design_vector_pid"
finish_section design-effects "$design_effects_pid"
finish_section design-text "$design_text_pid"
finish_section design-variants "$design_variants_pid"
finish_section design "$design_pid"
finish_section models "$models_pid"
exit "$failed"
