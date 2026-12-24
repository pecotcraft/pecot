# SKILL.md と references の形

Step 3 と Step 4 で読む。プラグインのスキルとこのリポのスキルの SKILL.md と references を、このページの形で書く。例は pecot-w のスキルから取った。このリポのスキルでは、「プラグイン」を `.claude/skills/` と読み替える。

## frontmatter

| キー | 書くもの | 例（w-active） |
|:---|:---|:---|
| `name` | ディレクトリの名前。プラグインのスキルは、プラグインの頭文字（`w-`・`v-`・`c-`）で始める。このリポのスキルは頭文字を付けない | `w-active` |
| `description` | 3 行。1 行目は日本語で何をするか。2 行目は英語の `Use when ...`。3 行目は英語で、ほかのスキルを使う場面と、そのスキルの名前 | `Readyタスクを選択しブランチ作成・実装開始します。` |
| `when_to_use` | 利用者が言いそうな依頼を、日本語で「、」でつなぐ | `"Ready のタスクに着手したい、次のタスクを始めたい、Issue の実装を開始したい"` |
| `argument-hint` | 引数を取るスキルだけ。引数の形 | `"[Issue]"` |
| `allowed-tools` | 承認なしで呼ぶツールがあるスキルだけ | `mcp__plugin_pecot-w_pecot-workflow__session_finish` |

- キーは、Claude Code の Frontmatter reference にあるものから選ぶ。pecot-c では `plugins/pecot-coordinator/tests/skills/skill-format.test.ts` が確かめる
- `description` と `when_to_use` は、つないで 1536 文字に収める。Claude Code は、超えた分を切ってスキルの一覧に載せる
- `description` の 1 行目は、スキルが仕上げるものを、利用者が使う語で書く。2 行目は、スキルを使う場面を具体的に並べる
- 隣のスキルとの取り違えを防ぐため、3 行目には、似た依頼で使う隣のスキルを書く
- カードの答えや待ちの後に、`allowed-tools` のツールを使うスキル（w-pr）は、`## 手順` の直後に次の 2 行を記載する。許可は、スキルを呼び出したターンの間だけ続くため

  ```markdown
  引数が `resume` なら、決定のカードの答えの後の呼び直しなので、答えを受けた Step から続ける。
  カードの答えで始まるターンでは、[利用者に聞く](references/ask-user.md) のとおり、Skill ツールでこのスキルを引数 `resume` で呼び直す。
  ```

## 長さ

- SKILL.md の本文は 500 行に収める。近づいたら、場面ごとの決まりを references に移す
- Claude が先頭だけを読んでもページの全体が分かるよう、100 行を超える references には、H1 の直後に節の目次を記載する

## 題と太字の 1 行

- H1 は、スキルが仕上げるものの名前にする。例: `# Ready のタスクの実装`・`# マージの引き継ぎ`
- H1 の直後に、Step の名前を `→` でつないだ太字の 1 行を記載する
  - 例（w-review）: `**PR 情報を取得→前回のレビューの確認（2 巡目以降）→diff をレビュー→指摘の番号付けと投稿。**`
- その下に、スキルが起こされる場面と、終わる場面を 1〜2 文で書く

## 手順

- `## 手順` の下に、ひとまとまりの作業ごとに `### Step N: <Step の名前>` を記載する。番号は 1 から続ける
- Step の名前は、何をする節かが読んで分かる名前にする。目的語と動詞か、名詞句にする
  - 例: `### Step 5: ブランチ切り替え`・`### Step 9: 計画の投稿`・`### Step 10: 承認を待つ`
- Step の中の小見出しは `####` にする
- 本文には、Claude がスキルを使うたびに使う文と、references を開く条件を書く
- Claude が条件に該当したときだけ使う文・表・例は、references に移し、Step からリンクする
- ツールは名前をコードで書き、出どころを添える
  - 例: 公式の MCP の `issue_write`・pecot-workflow の MCP ツール `issue_check`
- 利用者に聞く Step は、決定のカードで聞く文と、同じプラグインの中の「利用者に聞く」へのリンクにする
  - pecot-w: そのスキルの `references/ask-user.md`。例: `決定のカードで聞く。出し方は [利用者に聞く](references/ask-user.md) のとおりにする。`
  - pecot-v: 各 SKILL.md の `## 利用者に聞く` の節

## references

- references は、SKILL.md から直接リンクする。references から別の references へのリンクをたどらせると、Claude が先の方を一部しか読まないことがある
- 1 つのスキルだけが使う決まりは、`plugins/<プラグイン>/skills/<スキル>/references/<名前>.md` に配置する。このリポのスキルは `.claude/skills/<スキル>/references/<名前>.md` に配置する
  - 名前は英小文字とハイフンで、中身を表す語にする。Claude はファイル名から、開くかどうかを決める。例: `after-merge.md`・`review-viewpoints.md`
- 複数のスキルが使う決まりは、使うスキルごとに、そのスキルの references に、そのスキルが使う節だけを写す。決まりを直すときは、写したスキルをすべて直す
  - 例: pecot-w の `ask-user.md`（利用者に聞く）・`github-write.md`（GitHub に書く）
  - 写した節がほかの節を読ませているときは、読ませている節も同じファイルに写す
- Issue・PR・コメントの本文のテンプレートは、`plugins/pecot-workflow/cli/templates/` に配置する。スキルは resource（`pecot-template://...`）で読む
- スキルのディレクトリに `scripts/` は作成しない。配布するプラグインのスキルが実行する処理は、プラグインの MCP サーバのツールとして実装する。このリポのスキルが実行するスクリプトは、nx の project の `bin/` に配置する。置き場所の決まりは `.claude/rules/repo-root-layout.md` にある

ページの形は次のとおりにする。

- H1 は、ページの中身の名前にする。例: `# 利用者に聞く`・`# GitHub に公式の MCP と github-ops で書く`
- H1 の下の 1〜2 文で、どの Step で読むページかを書く
- 節は `## <中身の名前>` にする。手順は番号付きのリスト、条件と値の組は表にする

v-drawio の `DESIGN.md` の 6 ファイルは、[Google DESIGN.md 仕様](https://github.com/google-labs-code/design.md) の形式で書く。「長さ」の目次と、H1 の下の「どの Step で読むページか」の文は、この 6 ファイルを対象外にする。SKILL.md からは、ほかの references と同じくリンクで指す。

## リンク

- リンクの文字は、リンク先のページの H1 と同じにする
  - 例: `[GitHub に公式の MCP と github-ops で書く](references/github-write.md)`
- 節を指すときは、リンクの後に「の「<節の見出し>」」を添える
  - 例: `[GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「作業を始める」`
- パスは、SKILL.md か references のファイルからの相対パスにする
- リンクの先は、同じプラグインの中のファイルにする。導入した環境には、プラグインのディレクトリの中だけが写る（[Find plugins on disk](https://code.claude.com/docs/en/plugins/loading)）
