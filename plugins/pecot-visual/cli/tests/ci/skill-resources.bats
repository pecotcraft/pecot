# MCP サーバだけを追加したクライアントで、スキルの手順のファイルをすべて読めることを確かめる (#1637・#1676)。
# SKILL.md と DESIGN.md に出る `references/...` は、references-path-existence.bats が確かめる。

# bats file_tags=feature:PV-MCP-SKILL_RESOURCES,component

SKILLS_ROOT="$BATS_TEST_DIRNAME/../../../skills"

setup() {
    bats_load_library pecot-bats
}

# スキルの文書から、Markdown のリンクの相対パスを "<文書>\t<パス>" の形で出力する。URL と見出しだけのリンクは除く。
extract_links() {
    local root="$1" file link
    while IFS= read -r file; do
        while IFS= read -r link; do
            printf '%s\t%s\n' "$file" "${link%%#*}"
        done < <(grep -oE '\]\([^)]+\)' "$file" | sed -E 's/^\]\(//; s/\)$//' | grep -vE '^(https?:|#)')
    done < <(find "$root" -name '*.md' | LC_ALL=C sort)
}

# リンク先がスキルのディレクトリの外か、実在しないリンクを出力する。
collect_unreadable_links() {
    local root file link target
    root="$(realpath "$1")"
    while IFS=$'\t' read -r file link; do
        target="$(realpath -m "$(dirname "$file")/$link")"
        case "$target" in
            "$root"/*) [ -f "$target" ] || echo "$(basename "$file"): $link" ;;
            *) echo "$(basename "$file"): $link" ;;
        esac
    done < <(extract_links "$root")
}

# SKILL.md のあるスキルのディレクトリを出力する。1 件も無ければ失敗する。
list_skill_roots() {
    local file
    for file in "$SKILLS_ROOT"/*/SKILL.md; do
        [ -f "$file" ] || return 1
        dirname "$file"
    done
}

@test "スキルのファイルに、プラグインのディレクトリの環境変数が無い" {
    explains "すべてのスキルのファイルを調べるテストです。プラグインを導入していないクライアントでは値が決まらない \`CLAUDE_PLUGIN_ROOT\` が、1 つも無いことを確認します。"
    local -a roots
    given_step "スキルのファイルがある"
    list_skill_roots > "$BATS_TEST_TMPDIR/roots" || fail "スキルを 1 件も抽出できない"
    mapfile -t roots < "$BATS_TEST_TMPDIR/roots"
    when_step "CLAUDE_PLUGIN_ROOT を検索する"
    run grep -rlF 'CLAUDE_PLUGIN_ROOT' "${roots[@]}"
    then_step "1 件も一致しない"
    assert_failure 1
    assert_output ""
}

@test "スキルの文書のリンク先は、すべて同じスキルのディレクトリの中にある" {
    explains "すべてのスキルの文書の、相対パスのリンクを調べるテストです。MCP サーバが配信するのはスキルのディレクトリの中のファイルだけなので、外を指すリンクと、実在しないリンクが無いことを確認します。"
    local -a roots
    given_step "どのスキルの文書にも、相対パスのリンクがある"
    list_skill_roots > "$BATS_TEST_TMPDIR/roots" || fail "スキルを 1 件も抽出できない"
    mapfile -t roots < "$BATS_TEST_TMPDIR/roots"
    for root in "${roots[@]}"; do
        [ -n "$(extract_links "$root")" ] || fail "$root からリンクを 1 件も抽出できない"
    done
    when_step "リンク先を、文書のディレクトリを基準に解決する"
    for root in "${roots[@]}"; do
        collect_unreadable_links "$root" | sed "s|^|$(basename "$root")/|"
    done > "$BATS_TEST_TMPDIR/unreadable"
    run cat "$BATS_TEST_TMPDIR/unreadable"
    then_step "外を指すリンクと、実在しないリンクが無い"
    assert_output ""
}

@test "スキルのディレクトリの外を指すリンクと、実在しないリンクを混ぜた文書では、その 2 件を検出する" {
    explains "リンクを調べる関数のテストです。スキルのディレクトリの外を指すリンクと、実在しないリンクだけが報告されることを確認します。"
    given_step "読めるリンクと、読めない 2 つのリンクを文書に記載している"
    mkdir -p "$BATS_TEST_TMPDIR/skill"
    touch "$BATS_TEST_TMPDIR/skill/good.md" "$BATS_TEST_TMPDIR/outside.md"
    printf '%s\n' '[a](good.md#x) [b](../outside.md) [c](none.md) [d](https://example.com/x.md) [e](#y)' > "$BATS_TEST_TMPDIR/skill/SKILL.md"
    when_step "関数を動かす"
    run collect_unreadable_links "$BATS_TEST_TMPDIR/skill"
    then_step "読めない 2 件だけを報告する"
    assert_output $'SKILL.md: ../outside.md\nSKILL.md: none.md'
}
