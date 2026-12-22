#!/usr/bin/env bash
set -euo pipefail

# pytest のランナー。引数のテストのファイルを動かす。結果は、先頭のファイルの project の test-results/ に残す。
# 固定した版は dependabot が追わない。上げるときは uvx の版をここで直し、tests を全量で通す。

if [ "$#" -eq 0 ]; then
    echo "usage: $(basename "$0") <テストのファイル>..." >&2
    exit 2
fi

SUPPORT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../src/test_report" && pwd)"

# 外の nx の色指定は、出力を比べるテストを落とすので外す。
unset FORCE_COLOR

targets=("$@")
PROJECT_DIR="$(cd "${targets[0]%%/tests/*}" && pwd)"

# nx のテストスイートから動いたときだけ、Allure の結果を残す。--clean-alluredir は xdist の worker も消すので使わない。
report=()
if [ -n "${NX_TASK_TARGET_TARGET:-}" ]; then
    results="$PROJECT_DIR/test-results/$NX_TASK_TARGET_TARGET/allure-results"
    rm -rf "$results"
    report=(--alluredir "$results" -o "pecot_report_project=${NX_TASK_TARGET_PROJECT:-}" -o "pecot_report_lane=$NX_TASK_TARGET_TARGET")
fi

# PECOT_TEST_LEVEL（`,` 区切り）があれば、そのテストレベルのファイルだけを動かす（.claude/rules/test-levels.md）。テストが起動する子には渡さない。
level="${PECOT_TEST_LEVEL:-}"
unset PECOT_TEST_LEVEL
if [ -n "$level" ]; then
    ROOT="$(cd -P "$SUPPORT_DIR/../../../.." && pwd -P)"
    # shellcheck source=../src/test_report/allure-result.sh
    . "$SUPPORT_DIR/allure-result.sh"
    selected=()
    for target in "${targets[@]}"; do
        case ",$level," in
            *",$(allure_result_layer "$(allure_result_relpath "$target" "$ROOT")" "$ROOT"),"*) selected+=("$target") ;;
        esac
    done
    if [ "${#selected[@]}" -eq 0 ]; then
        echo "==> pytest: $level のテストのファイルはありません"
        exit 0
    fi
    targets=("${selected[@]}")
fi

# fixture（pecot_fixtures.py）とシナリオの補助（scenario.py）を読めるようにする。-o は nx のテストスイートの報告の値だけに使うので、PYTHONPATH で渡す。
PYTHONPATH="$SUPPORT_DIR/pytest${PYTHONPATH:+:$PYTHONPATH}"
export PYTHONPATH

echo "==> pytest ${targets[*]}"
uvx --python 3.12 --with pytest-xdist==3.8.0 --with packaging==26.3 --with pyyaml==6.0.3 --with allure-pytest==2.16.2 \
    pytest==9.2.0 "${targets[@]}" "${report[@]}" -q --import-mode=importlib -n auto -p no:cacheprovider -p pecot_fixtures

if [ "${#report[@]}" -gt 0 ]; then
    bash "$SUPPORT_DIR/step-gate.sh" "$results"
fi
