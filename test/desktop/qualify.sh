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
sections=(core filters models design)
pids=()
for section in "${sections[@]}"; do
  printf 'Starting %s desktop qualification for %s.\n' "$section" "$CANVAS_DESKTOP_MODE"
  CANVAS_DESKTOP_SECTION="$section" xvfb-run -a npm run test:desktop &
  pids+=("$!")
done

failed=0
for index in "${!pids[@]}"; do
  section="${sections[index]}"
  if wait "${pids[index]}"; then
    printf '%s desktop qualification passed for %s.\n' "$section" "$CANVAS_DESKTOP_MODE"
  else
    printf '%s desktop qualification failed for %s.\n' "$section" "$CANVAS_DESKTOP_MODE" >&2
    failed=1
  fi
done
exit "$failed"
