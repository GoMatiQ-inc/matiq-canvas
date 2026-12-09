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

# Bound native software-renderer threads when multiple real shells are active.
export LP_NUM_THREADS=1
export RAYON_NUM_THREADS=2

# Each section has its own X server, temporary profile and original fixture watchdog.
# The workflow applies the existing 660-second deadline to the complete set.
start_section() {
  printf 'Starting %s desktop qualification for %s.\n' "$1" "$CANVAS_DESKTOP_MODE"
  CANVAS_DESKTOP_SECTION="$1" xvfb-run -a npm run test:desktop &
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

# The filter profile frees a slot for text editing, clips and independent print proof.
finish_section filters "$filters_pid"
start_section design-vector
design_vector_pid=$section_pid
start_section design-text
design_text_pid=$section_pid
start_section design-variants
design_variants_pid=$section_pid

# Avoid overlapping SAM in core with the other model installs and inferences.
finish_section core "$core_pid"
start_section models
models_pid=$section_pid
finish_section design-vector "$design_vector_pid"
finish_section design-effects "$design_effects_pid"
finish_section design-text "$design_text_pid"
finish_section design-variants "$design_variants_pid"
finish_section design "$design_pid"
finish_section models "$models_pid"
exit "$failed"
