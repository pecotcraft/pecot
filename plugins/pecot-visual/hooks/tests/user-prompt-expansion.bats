# user-prompt-expansion.sh が対象にするリポジトリのコンポーネント統合テスト。git はテストダブルに替える。

# bats file_tags=feature:PV-HOOK-USER_PROMPT_EXPANSION,component-integration

bats_require_minimum_version 1.5.0

unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY \
    GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_PREFIX GIT_COMMON_DIR GIT_NAMESPACE

HOOK="$BATS_TEST_DIRNAME/../user-prompt-expansion.sh"

setup_file() {
    bats_load_library pecot-bats
    command -v jq >/dev/null 2>&1 || fail "jq が無いためフックの JSON を読めない"
}

setup() {
    bats_load_library pecot-bats
    SESSION="$BATS_TEST_TMPDIR/session"
    DOUBLES="$BATS_TEST_TMPDIR/doubles"
    mkdir -p "$SESSION" "$DOUBLES"
    cat > "$DOUBLES/git" << 'GIT_EOF'
#!/bin/sh
# `.git` のあるディレクトリだけをリポジトリのルートとして返し、追跡しているファイルは無いと答える
[ "$1" = "-C" ] || exit 99
directory="$2"
shift 2
case "$*" in
    "rev-parse --show-toplevel") [ -d "$directory/.git" ] || exit 128; printf '%s\n' "$directory" ;;
    "ls-files --error-unmatch -- .pecotv/.gitignore") exit 1 ;;
    *) exit 99 ;;
esac
GIT_EOF
    chmod +x "$DOUBLES/git"
}

# セッションのディレクトリで /pecot-v:v-drawio を実行したときの入力を、フックに渡す。
_expand() {
    jq -n --arg cwd "$SESSION" \
        '{hook_event_name: "UserPromptExpansion", expansion_type: "slash_command", command_name: "pecot-v:v-drawio", command_source: "plugin", prompt: "/pecot-v:v-drawio", cwd: $cwd}' \
        | env CLAUDE_PROJECT_DIR="$SESSION" PATH="$DOUBLES:$PATH" bash "$HOOK"
}

@test "直下に 2 つのリポジトリがあるディレクトリでスキルを実行すると、両方に .pecotv/.gitignore を作成する" {
    explains 'スキルの実行の前に動くフックの対象のテストです。Git リポジトリでないディレクトリの直下に 2 つのリポジトリがある場合に、両方に `.pecotv/.gitignore` を作成し、親のディレクトリには作成しないことを確認します。'
    given_step "Git リポジトリでないディレクトリの直下に、リポジトリ app と docs がある"
    mkdir -p "$SESSION/app/.git" "$SESSION/docs/.git"
    when_step "セッションのディレクトリで v-drawio を実行する"
    run_attached --separate-stderr _expand
    then_step "両方のリポジトリだけに作成し、何も出力しない"
    assert_success
    refute_output
    assert [ -f "$SESSION/app/.pecotv/.gitignore" ]
    assert [ -f "$SESSION/docs/.pecotv/.gitignore" ]
    assert [ ! -e "$SESSION/.pecotv" ]
}

@test "直下にも Git リポジトリが無いディレクトリでスキルを実行すると、.pecotv を作成しない" {
    explains 'スキルの実行の前に動くフックの対象のテストです。セッションのディレクトリと直下のどちらも Git リポジトリでない場合に、終了コード 0 で終わり、`.pecotv` を作成しないことを確認します。'
    given_step "直下に Git リポジトリの無いディレクトリがある"
    mkdir -p "$SESSION/notes"
    when_step "セッションのディレクトリで v-drawio を実行する"
    run_attached --separate-stderr _expand
    then_step "終了コード 0 で、.pecotv を作成しない"
    assert_success
    assert_equal "$(find "$SESSION" -name .pecotv | wc -l)" 0
}
