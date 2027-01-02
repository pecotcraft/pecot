# pre-tool-use-skill.sh が、Skill ツールのスキル名から pecot-visual のスキルを判定することを確かめる。

# bats file_tags=feature:PV-HOOK-PRE_TOOL_USE,component-integration

bats_require_minimum_version 1.5.0

# 親リポの GIT_DIR などが漏れると、一時リポの操作が親リポへ向き、フックの git ls-files も誤判定する。
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY \
    GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_PREFIX GIT_COMMON_DIR GIT_NAMESPACE

HOOKS_DIR="$BATS_TEST_DIRNAME/.."
PTUS_SCRIPT="$HOOKS_DIR/pre-tool-use-skill.sh"
PLUGIN_ROOT="$(cd "$HOOKS_DIR/.." && pwd)"

# 親リポの GIT_* が漏れても、git の操作とフックの起動を一時リポに向けるため外して行う。
_GIT_ISOLATE=(env -u GIT_DIR -u GIT_WORK_TREE -u GIT_INDEX_FILE \
    -u GIT_OBJECT_DIRECTORY -u GIT_ALTERNATE_OBJECT_DIRECTORIES)
_git() {
    "${_GIT_ISOLATE[@]}" git "$@"
}

setup_file() {
    bats_load_library pecot-bats
    command -v jq >/dev/null 2>&1 || fail "jq が無いため、スキルの名前を読めない"
}

setup() {
    bats_load_library pecot-bats
    PROJ="$BATS_TEST_TMPDIR/proj"
    mkdir -p "$PROJ"
    _git -C "$PROJ" init -q
}

# $1=標準入力の JSON
_ptus() {
    printf '%s\n' "$1" | "${_GIT_ISOLATE[@]}" CLAUDE_PROJECT_DIR="$PROJ" CLAUDE_PLUGIN_ROOT="$PLUGIN_ROOT" bash "$PTUS_SCRIPT"
}

@test "pecot-w: のスキルを呼んでも、pecotv 側では .pecotv/ を作らない" {
    explains '`pecot-w:w-pr` のスキル呼び出しを pre-tool-use-skill.sh に渡すテストです。pecotv 側の hook はスルーし、`.pecotv` が作られないことを確認します。'
    given_step "空の Git リポジトリがある"
    when_step "pecot-w:w-pr のスキル呼び出しを pre-tool-use-skill.sh に渡す"
    run_attached --separate-stderr _ptus '{"tool_input": {"skill": "pecot-w:w-pr"}}'
    then_step ".pecotv を作らない"
    assert [ ! -d "$PROJ/.pecotv" ]
}

@test "pecotv 以外のスキルを呼ぶと、stdout に何も出さない" {
    explains '`claude-code-guide` のスキル呼び出しを pre-tool-use-skill.sh に渡すテストです。stdout が空であることを確認します。'
    given_step "空の Git リポジトリがある"
    when_step "claude-code-guide のスキル呼び出しを pre-tool-use-skill.sh に渡す"
    run_attached --separate-stderr _ptus '{"tool_input": {"skill": "claude-code-guide"}}'
    then_step "stdout に何も出さない"
    assert_output ""
}

@test "pecot-v: のスキルを呼ぶと、stdout は空で .pecotv/.gitignore を作る" {
    explains '`pecot-v:v-drawio` のスキル呼び出しを pre-tool-use-skill.sh に渡すテストです。stdout は空のまま `.pecotv/.gitignore` が作られることを確認します。'
    given_step "空の Git リポジトリがある"
    when_step "pecot-v:v-drawio のスキル呼び出しを pre-tool-use-skill.sh に渡す"
    run_attached --separate-stderr _ptus '{"tool_input": {"skill": "pecot-v:v-drawio"}}'
    then_step "stdout は空で、.pecotv/.gitignore を作る"
    assert_output ""
    assert [ -f "$PROJ/.pecotv/.gitignore" ]
}

# Claude Code は名前が衝突しなければ、名前空間の無い名前でもプラグインのスキルを起動する。
@test "名前空間なしで自プラグインのスキルを呼ぶと、stdout は空で .pecotv/.gitignore を作る" {
    explains '名前空間なしの `v-drawio` を pre-tool-use-skill.sh に渡すテストです。自プラグインのスキルとして `.pecotv/.gitignore` を作成し、stdout は空であることを確認します。'
    given_step "空の Git リポジトリがある"
    when_step "名前空間なしの v-drawio のスキル呼び出しを pre-tool-use-skill.sh に渡す"
    run_attached --separate-stderr _ptus '{"tool_name": "Skill", "tool_input": {"skill": "v-drawio"}}'
    then_step "stdout は空で、.pecotv/.gitignore を作る"
    assert_output ""
    assert [ -f "$PROJ/.pecotv/.gitignore" ]
}

# 名前を printf で JSON に埋めるため、題ごとの関数にして渡す。
assert_foreign_skill_ignored() {
    explains '名前空間なしで自プラグインに無い名前のスキル呼び出しを pre-tool-use-skill.sh に渡すテストです。pecot-workflow のスキル名・遡上・空の名前でも `.pecotv` が作られないことを確認します。'
    given_step "空の Git リポジトリがある"
    when_step "自プラグインに無い名前のスキル呼び出しを pre-tool-use-skill.sh に渡す"
    run_attached --separate-stderr _ptus "$(printf '{"tool_name": "Skill", "tool_input": {"skill": "%s"}}' "$1")"
    then_step ".pecotv を作らない"
    assert [ ! -d "$PROJ/.pecotv" ]
}

bats_test_function --tags component-integration --description "自プラグインのスキルでない名前 w-pr を渡すと、スルーする" -- assert_foreign_skill_ignored "w-pr"
bats_test_function --tags component-integration --description "自プラグインのスキルでない名前 v-no-such-skill を渡すと、スルーする" -- assert_foreign_skill_ignored "v-no-such-skill"
bats_test_function --tags component-integration --description "自プラグインのスキルでない名前 ../hooks を渡すと、スルーする" -- assert_foreign_skill_ignored "../hooks"
bats_test_function --tags component-integration --description "自プラグインのスキルでない空の名前を渡すと、スルーする" -- assert_foreign_skill_ignored ""
