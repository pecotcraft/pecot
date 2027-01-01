#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../../../.."

# libs/repo/ci/src/ の pages_site・test_report の Python を pyright --strict で確認する（ci:lint）。

if ! command -v uv &>/dev/null; then
    echo "ERROR: ci:lint の実行に uv が必要です。" >&2
    echo "  インストール: https://docs.astral.sh/uv/getting-started/installation/" >&2
    exit 1
fi

if ! command -v npx &>/dev/null; then
    echo "ERROR: ci:lint の pyright の実行に Node/npx が必要です。" >&2
    echo "  インストール: https://nodejs.org/ または nvm 等で Node.js を導入してください。" >&2
    exit 1
fi

# npm 11 は、cwd から上の package.json が pnpm を宣言していると npx を止めるので、cwd を / にして絶対パスを渡す。
REPO_ROOT="$PWD"
# pages_site は標準ライブラリだけを使うので、venv を渡さない。
( cd / && npx --yes pyright@1.1.410 --project "$REPO_ROOT/libs/repo/ci/src/pages_site" )
# test_report/pytest/scenario.py は allure を読むので、run-pytest.sh と同じ版の allure-pytest の venv を渡す。
REPORT_VENV_DIR="libs/repo/ci/.venv"
uv venv "$REPORT_VENV_DIR" --quiet --allow-existing --python 3.12
uv pip install --quiet --python "$REPORT_VENV_DIR/bin/python" "allure-pytest==2.16.2"
( cd / && npx --yes pyright@1.1.410 --pythonpath "$REPO_ROOT/$REPORT_VENV_DIR/bin/python" --project "$REPO_ROOT/libs/repo/ci/src/test_report" )
