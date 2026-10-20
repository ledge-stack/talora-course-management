#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"

# Pin the tool version so the skill, detector, and generated project hooks agree.
npm_config_cache="${NPM_CONFIG_CACHE:-${TMPDIR:-/tmp}/talora-npm-cache}" \
  npx --yes impeccable@4.6.0 install --yes --providers=codex --scope=project

.agents/skills/impeccable/scripts/impeccable hooks on
