#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGIN_SRC="$(cd "${SCRIPT_DIR}/.." && pwd)"
TARGET_DIR="${HOME}/.gemini/config/plugins"
TARGET_LINK="${TARGET_DIR}/agy-bark"

mkdir -p "${TARGET_DIR}"

if [ -L "${TARGET_LINK}" ]; then
  rm "${TARGET_LINK}"
elif [ -e "${TARGET_LINK}" ]; then
  echo "Error: ${TARGET_LINK} already exists and is not a symlink. Please remove or back it up first." >&2
  exit 1
fi

ln -s "${PLUGIN_SRC}" "${TARGET_LINK}"
echo "Installed agy-bark symlink: ${TARGET_LINK} -> ${PLUGIN_SRC}"
