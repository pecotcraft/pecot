#!/usr/bin/env bash
# release.yml の dry-run が呼ぶ。リリースの単位ごとに、再実行の残ったシナリオを <out>/<単位>.json に、求められなければ理由を <out>/<単位>.error に書く。リリースは止めない
set -u

out="$1"
bin="${SCENARIO_RUNS_BIN:-libs/scenario-runs/bin/scenario-runs.mjs}"
units=(pecot-workflow pecot-visual pecot-tools pecot-coordinator)

mkdir -p "$out"
printf '%s\n' "${units[@]}" > "$out/units"
for unit in "${units[@]}"; do
  if node "$bin" select --project "$unit" > "$out/$unit.json" 2> "$out/$unit.error"; then
    rm -f "$out/$unit.error"
  else
    rm -f "$out/$unit.json"
  fi
done
exit 0
