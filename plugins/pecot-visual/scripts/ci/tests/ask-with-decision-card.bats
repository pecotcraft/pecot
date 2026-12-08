# v-evidence・v-slidev・v-drawio が利用者に聞く手を、決定のカードだけにしていることを確かめる (#1011)。
# 確かめるのは目印の文字列と、3 つの SKILL.md の「利用者に聞く」の節が同じ文であることだけにする。

PECOTV_ROOT="$BATS_TEST_DIRNAME/../../.."

SKILLS=(v-evidence v-slidev v-drawio)
SECTION_TITLE='## 利用者に聞く'

# 節にあるべき文。w-help の参照「利用者に聞く」（pecot-workflow の ask-user.md）と同じ決まりを表す。
SECTION_MARKERS=(
    '返事を待つときは、決定のカードだけで聞く'
    '1 回に聞くのは 1 問にする'
    '推奨の案を先頭に置き'
    'ほかを言葉で答える'
    '選択肢の名前は短くする'
    '答えを受けるまで、答えに依る手順へ進まない'
    '答えは利用者自身の答えだけにする'
    '答えが曖昧なら、同じ問いのまま聞き直す'
)

# 地の文で聞く手順と、プランモードの承認の目印。3 つのスキルの *.md に残してはならない。
PROSE_ASK_MARKERS=(
    '質問する'
    '回答を待つ'
    'ユーザーに確認する'
    '再確認する'
    '確認してもらい'
    '動作確認を依頼する'
    'テーマを確認する'
    '聞き取れなければ'
    '提出を求める'
    '先に聞きます'
    'プランモード'
    '選んでもらう'
)

setup() {
    bats_load_library pecot-bats
}

# $1=スキル名。SKILL.md の「利用者に聞く」の節を、見出しから次の `## ` の直前まで出す。
section_of() {
    awk -v title="$SECTION_TITLE" '
        $0 == title { inside = 1; print; next }
        inside && /^## / { exit }
        inside { print }
    ' "$PECOTV_ROOT/skills/$1/SKILL.md"
}

@test "3 つの SKILL.md は、「利用者に聞く」の節を持つ" {
    explains "v-evidence・v-slidev・v-drawio の SKILL.md を調べるテストです。どれも「利用者に聞く」の見出しを 1 つ持つことを確認します。"
    given_step "3 つのスキルの SKILL.md がある"
    local skill count
    when_step "各 SKILL.md の「利用者に聞く」の見出しの数を数える"
    then_step "どの SKILL.md も、見出しを 1 つだけ持つ"
    for skill in "${SKILLS[@]}"; do
        count=$(grep -cxF -- "$SECTION_TITLE" "$PECOTV_ROOT/skills/$skill/SKILL.md" || true)
        [ "$count" -eq 1 ] || fail "skills/$skill/SKILL.md の「$SECTION_TITLE」が $count 個"
    done
}

@test "3 つの「利用者に聞く」の節は、一字一句同じ文になっている" {
    explains "3 つのスキルの「利用者に聞く」の節を切り出して比べるテストです。v-slidev と v-drawio の節が、v-evidence の節と一字一句同じことを確認します。"
    given_step "v-evidence の「利用者に聞く」の節を切り出してある"
    local base skill
    base=$(section_of v-evidence)
    [ -n "$base" ] || fail "v-evidence の節を切り出せない"
    when_step "v-slidev と v-drawio の節を切り出して v-evidence の節と比べる"
    then_step "v-slidev と v-drawio の節が、v-evidence の節と一字一句同じになる"
    for skill in v-slidev v-drawio; do
        [ "$(section_of "$skill")" = "$base" ] || fail "skills/$skill/SKILL.md の節が v-evidence と違う"
    done
}

@test "「利用者に聞く」の節は、カードの出し方・待ち方・答えの受け方を持つ" {
    explains "v-evidence の「利用者に聞く」の節の目印を探すテストです。カードだけで聞くこと、1 問ずつ聞くこと、推奨の置き方、候補が多いときの聞き方、答えを待つこと、答えの受け方と聞き直し方が書かれていることを確認します。"
    given_step "v-evidence の「利用者に聞く」の節を切り出してある"
    local body marker
    body=$(section_of v-evidence)
    when_step "節の中で、あるべき目印の文を探す"
    then_step "あるべき目印の文がすべて節にある"
    for marker in "${SECTION_MARKERS[@]}"; do
        grep -qF -- "$marker" <<<"$body" || fail "節に「$marker」が見つからない"
    done
}

@test "3 つのスキルの文書に、地の文で聞く手順とプランモードが残らない" {
    explains "v-evidence・v-slidev・v-drawio の SKILL.md と参照の Markdown を調べるテストです。地の文で聞く手順と、プランモードの承認の目印が、どれにも残っていないことを確認します。"
    given_step "3 つのスキルの Markdown 文書がある"
    local skill file marker
    when_step "各文書で、地の文で聞く手順とプランモードの目印を探す"
    then_step "どの文書にも、その目印が残っていない"
    for skill in "${SKILLS[@]}"; do
        while IFS= read -r file; do
            for marker in "${PROSE_ASK_MARKERS[@]}"; do
                ! grep -qF -- "$marker" "$file" || fail "${file#"$PECOTV_ROOT"/} に「$marker」が残っている"
            done
        done < <(find "$PECOTV_ROOT/skills/$skill" -name '*.md' | LC_ALL=C sort)
    done
}

@test "v-diagram-creator は、利用者に聞かず問いを main に返す" {
    explains "agents の v-diagram-creator.md の目印を探すテストです。利用者に聞かず、問いを main に返すと書かれていることを確認します。Copilot 向けの同名の文書は、本文が同じことを plugin-manifests.test.ts が確かめます。"
    given_step "agents の v-diagram-creator.md がある"
    when_step "文書の中で「問いを main に返す」を探す"
    then_step "その目印が文書にある"
    grep -qF -- '問いを main に返す' "$PECOTV_ROOT/agents/v-diagram-creator.md" || fail "agents/v-diagram-creator.md に「問いを main に返す」が見つからない"
}
