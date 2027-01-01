#!/usr/bin/env bash
# release.yml の dry-run が呼ぶ。リリースの単位ごとに、再実行の残ったシナリオを <out>/<単位>.json に、求められなければ理由を <out>/<単位>.error に書く。リリースは止めない
set -u

out="$1"
bin="${SCENARIO_RUNS_BIN:-libs/repo/scenario-runs/bin/scenario-runs.mjs}"
units=(pecot-workflow pecot-visual pecot-tools pecot-coordinator)

mkdir -p "$out"
printf '%s\n' "${units[@]}" > "$out/units"
for unit in "${units[@]}"; do
  if node "$bin" select --project "$unit" > "$out/$unit.json" 2> "$out/$unit.stderr"; then
    rm -f "$out/$unit.stderr"
  else
    rm -f "$out/$unit.json"
    grep '^scenario-runs: ' "$out/$unit.stderr" > "$out/$unit.error" || cp "$out/$unit.stderr" "$out/$unit.error"
    rm -f "$out/$unit.stderr"
  fi
done
exit 0
