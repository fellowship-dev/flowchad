#!/bin/sh
# env_field.sh ENV FIELD [CONFIG]: prints environments.ENV.FIELD from .flowchad/config.yml
# (or CONFIG). Commented and blank lines are ignored, quotes and trailing comments removed.
# Prints nothing when the field is not there. A script, not inline in SKILL.md, because
# Claude Code replaces $0, $1, ... in skill text with the skill's arguments.
[ "$#" -ge 2 ] || { echo "usage: env_field.sh ENV FIELD [config.yml]" >&2; exit 2; }
awk -v want="$1" -v field="$2" '
  /^[[:space:]]*#/ || /^[[:space:]]*$/ { next }
  { sub(/[[:space:]]+#.*$/, "") }
  /^[^[:space:]]/ { inenv = ($0 ~ /^environments:[[:space:]]*$/); cur = ""; next }
  inenv && /^  [A-Za-z0-9_-]+:[[:space:]]*$/ { cur = $1; sub(/:$/, "", cur); next }
  inenv && cur == want && $1 == field ":" { sub(/^[[:space:]]*[A-Za-z_]+:[[:space:]]*/, ""); gsub(/["\047]/, ""); print; exit }
' "${3:-.flowchad/config.yml}" 2>/dev/null
exit 0
