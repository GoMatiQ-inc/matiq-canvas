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
start_section design-vector
design_vector_pid=$section_pid
start_section design-text
design_text_pid=$section_pid

# The filter profile frees a slot for the remaining design and output proofs.
finish_section filters "$filters_pid"
start_section design
design_pid=$section_pid

# Avoid overlapping SAM in core with the other model installs and inferences.
finish_section core "$core_pid"
start_section models
models_pid=$section_pid
finish_section design-vector "$design_vector_pid"
finish_section design-text "$design_text_pid"
finish_section design "$design_pid"
finish_section models "$models_pid"
exit "$failed"
