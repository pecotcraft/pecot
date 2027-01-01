#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."   # repo root

# .githooks/gitlint/ の Python を pyright --strict で確認する。libs/repo/ci/src/ の Python は ci:lint（libs/repo/ci/bin/run-lint.sh）が確認する。

if ! command -v uv &>/dev/null; then
    echo "ERROR: githooks-lint 実行に uv が必要です (pre-commit フック githooks-lint)。" >&2
    echo "  インストール: https://docs.astral.sh/uv/getting-started/installation/" >&2
    exit 1
fi

if ! command -v npx &>/dev/null; then
    echo "ERROR: githooks-lint の pyright 実行に Node/npx が必要です (pre-commit フック githooks-lint)。" >&2
    echo "  インストール: https://nodejs.org/ または nvm 等で Node.js を導入してください。" >&2
    exit 1
fi

VENV_DIR=".githooks/gitlint/.venv"

# gitlint の版は、.pre-commit-config.yaml の gitlint の rev から読む。
GITLINT_VERSION=$(awk '
    /^[[:space:]]*-[[:space:]]*repo:[[:space:]]*https:\/\/github\.com\/jorisroovers\/gitlint[[:space:]]*$/ { found = 1; next }
    found && /^[[:space:]]*rev:/ { sub(/^[[:space:]]*rev:[[:space:]]*"?v?/, ""); sub(/"?[[:space:]]*$/, ""); print; exit }
' .pre-commit-config.yaml)
if [[ -z "$GITLINT_VERSION" ]]; then
    echo "ERROR: .pre-commit-config.yaml から gitlint の rev を読めません (pre-commit フック githooks-lint)。" >&2
    exit 1
fi

uv venv "$VENV_DIR" --quiet --allow-existing
uv pip install --quiet --python "$VENV_DIR/bin/python" "gitlint==$GITLINT_VERSION"

# npm 11 は、cwd から上の package.json が pnpm を宣言していると npx を止めるので、cwd を / にして絶対パスを渡す。
REPO_ROOT="$PWD"
( cd / && npx --yes pyright@1.1.410 --pythonpath "$REPO_ROOT/$VENV_DIR/bin/python" --project "$REPO_ROOT/.githooks/gitlint" )
