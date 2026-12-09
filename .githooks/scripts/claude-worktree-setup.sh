#!/bin/bash
# SessionStart: Claude Code が作る worktree（.claude/worktrees/<name>）で、bash setup.sh を 1 回だけ実行する。
# 公式の作成処理には setup の差し込み口が無いため。成功したら git の管理ディレクトリに印を置き、次からは実行しない。

INPUT=$(cat)
SOURCE=$(printf '%s' "$INPUT" | jq -r '.source // "" | strings' 2>/dev/null) || SOURCE=""
[ "$SOURCE" = "compact" ] && exit 0

# 途中で worktree に入ったセッションでは、CLAUDE_PROJECT_DIR が main の checkout のままで、worktree は入力の cwd に入る
CWD=$(printf '%s' "$INPUT" | jq -r '.cwd // "" | strings' 2>/dev/null) || CWD=""
WORKTREE=""
[ -n "$CWD" ] && WORKTREE=$(git -C "$CWD" rev-parse --show-toplevel 2>/dev/null)
[ -n "$WORKTREE" ] || WORKTREE="${CLAUDE_PROJECT_DIR:-}"
[ -n "$WORKTREE" ] || exit 0

WORKTREE_PARENT="${WORKTREE%/*}"
[ "${WORKTREE_PARENT##*/}" = "worktrees" ] || exit 0
WORKTREE_GRANDPARENT="${WORKTREE_PARENT%/*}"
[ "${WORKTREE_GRANDPARENT##*/}" = ".claude" ] || exit 0

GIT_DIR_PATH=$(git -C "$WORKTREE" rev-parse --path-format=absolute --git-dir 2>/dev/null) || exit 0
COMMON_DIR_PATH=$(git -C "$WORKTREE" rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || exit 0
[ "$GIT_DIR_PATH" != "$COMMON_DIR_PATH" ] || exit 0

MARKER="$GIT_DIR_PATH/pecot-worktree-setup"
LOG="$GIT_DIR_PATH/pecot-worktree-setup.log"
[ -e "$MARKER" ] && exit 0

# settings.json の timeout（600）に達するとフックごと取り消され、文が届かない。その手前で打ち切る（変数はテスト用）
LIMIT="${PECOT_WORKTREE_SETUP_LIMIT:-590}"
RUNNER=(bash setup.sh)
if command -v timeout >/dev/null 2>&1; then
    RUNNER=(timeout "$LIMIT" "${RUNNER[@]}")
fi

(cd "$WORKTREE" && "${RUNNER[@]}") </dev/null >"$LOG" 2>&1
STATUS=$?

if [ "$STATUS" -eq 0 ]; then
    : >"$MARKER"
    echo "note: ran the worktree setup command: bash setup.sh"
elif [ "$STATUS" -eq 124 ] && command -v timeout >/dev/null 2>&1; then
    printf '%s\n' "warning: the worktree setup command timed out after ${LIMIT} seconds: bash setup.sh" \
        "  it runs again at the next session start" "  log: $LOG"
else
    printf '%s\n' "warning: the worktree setup command failed (exit $STATUS): bash setup.sh" \
        "  it runs again at the next session start" "  log: $LOG"
fi
exit 0
