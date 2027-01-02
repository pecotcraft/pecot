# hooks.json の matcher と、PostToolUse が 3 つの MCP のツールを mcp_tool のフックで呼ぶことを確かめる (#795)。

# bats file_tags=feature:PV-MCP-COMMON,component

bats_require_minimum_version 1.5.0

unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY \
    GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_PREFIX GIT_COMMON_DIR GIT_NAMESPACE

PLUGIN_ROOT="$BATS_TEST_DIRNAME/../.."
CLAUDE_HOOKS="$PLUGIN_ROOT/hooks/hooks.json"

setup() {
    bats_load_library pecot-bats
}

setup_file() {
    bats_load_library pecot-bats
    command -v jq >/dev/null 2>&1 || fail "jq が無いため hooks.json を読めない"
}

@test "Claude Code の PostToolUse は、Write と Edit で 3 つのツールを同じ設定の mcp_tool で呼ぶ" {
    explains "Claude Code 用の \`hooks/hooks.json\` を読むテストです。PostToolUse が 1 組の \`Write|Edit\` で、3 つのツールを同じ server・input・timeout の mcp_tool で呼ぶことを確認します。"
    given_step "Claude Code 用の hooks.json がある"
    when_step "PostToolUse の matcher と各フックの設定を jq で読む"
    run jq -c '[.hooks.PostToolUse[].matcher]' "$CLAUDE_HOOKS"
    then_step "matcher が Write|Edit の 1 組で、3 つのツールが同じ設定の mcp_tool になっている"
    assert_output '["Write|Edit"]'
    run jq -c '[.hooks.PostToolUse[0].hooks[].tool]' "$CLAUDE_HOOKS"
    assert_output '["file_lint","file_validate","file_brief"]'
    run jq -c '[.hooks.PostToolUse[0].hooks[] | [.type, .server, .input.file_path, .input.cwd, .timeout]] | unique' "$CLAUDE_HOOKS"
    # shellcheck disable=SC2016
    assert_output '[["mcp_tool","plugin:pecot-v:pecot-visual","${tool_input.file_path}","${cwd}",80]]'
}

@test "UserPromptExpansion の matcher は、pecot-visual のスキルのコマンドだけに一致する" {
    explains "Claude Code 用の \`hooks/hooks.json\` を読むテストです。UserPromptExpansion の matcher が \`pecot-v:\` で始まる名前だけに一致し、ほかのプラグインの名前には一致しないことを確認します。"
    given_step "Claude Code 用の hooks.json がある"
    when_step "3 つのコマンドの名前を、UserPromptExpansion の matcher と比べる"
    run jq -c '.hooks.UserPromptExpansion[0].matcher as $matcher
        | ["pecot-v:v-drawio", "pecot-w:w-pr", "x-pecot-v:v-drawio"] | map(test($matcher))' "$CLAUDE_HOOKS"
    then_step "pecot-v:v-drawio だけが一致する"
    assert_output '[true,false,false]'
}
