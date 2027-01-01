---
name: skill-writing
description: |
  pecot のスキルの SKILL.md と references を、決まりの形で作成・修正します。
  Use when creating, rewriting or fixing a pecot skill — a plugin skill under plugins/*/skills/ or a repo skill under .claude/skills/ — including moving a rule document into a skill, deciding the headings, wording, description and how to split references, and fixing a skill that does not behave as expected.
  Do NOT use for other Japanese documents (use japanese-writing) or for only checking how a skill fires in a child CLI (use agent-cli-check).
when_to_use: "スキルを作りたい、SKILL.md を書き直したい、rule の文書をスキルに移したい、スキルが期待どおりに動作しない"
---

# pecot のスキルの作成

**評価の作成→書き方の根拠と既存のスキルの確認→SKILL.md の作成→references の作成→文の推敲→子の Claude による評価と修正→テストの実行。**

配布するプラグインのスキル（`plugins/*/skills/`）と、このリポの開発で使うスキル（`.claude/skills/`）を作成・修正するときに使い、Step 7 のテストがパスしたら終わる。上流の写し（`speckit-*`・`yomiyasu`）は対象から外す。

## 手順

### Step 1: 評価の作成

利用者がこのスキルを使うときに Claude へ書きそうな依頼文を、2〜3 個決める。例: 「ボードの列ごとに Issue が何件あるか教えて」。
既存のスキルを修正するときは、子の Claude が修正箇所の Step まで進む依頼文を、1 個決める。

新しく作成するときと、Step を追加・並べ替えるときは、その依頼文を今のプラグインのまま子の Claude に渡し、どの Step で手順と違う動作をするかを確認する。子の Claude の起動方法は Step 6 と同じにする。
SKILL.md に書く決まりは、思い込みでなく、子の Claude が手順と違う動作をした Step から決める。1 つの Step の中の文を修正するときは、今のプラグインでの確認を省き、Step 6 で依頼文を渡す。

### Step 2: 書き方の根拠と既存のスキルの確認

[スキルの書き方の根拠](references/principles.md) を読む。決まりの多くは、Claude がスキルを読む仕組みから導かれる。どの決まりにも当たらない場面では、この仕組みに照らして書き方を決める。

続けて、作成・修正するスキルと、そのスキルがリンクする references を読む。新しく作成するときと、Step を追加・並べ替えるときは、同じプラグインの SKILL.md を 3 つと、それぞれがリンクする references も読む。このリポのスキルでは、`.claude/skills/` の SKILL.md を 3 つ読む。
3 つに満たなければ、すべてを読む。どのプラグインのスキルでも、pecot-w の次の 3 つを読む。

- `plugins/pecot-workflow/skills/w-active/SKILL.md`
- `plugins/pecot-workflow/skills/w-ready/SKILL.md`
- `plugins/pecot-workflow/skills/w-active/references/plan-writing.md`

見出し・Step・リンクの形は、同じプラグインのスキルにそろえ、どのスキルでも同じ位置に同じ情報を記載する。文は Step 5 の決まりに従う。

### Step 3: SKILL.md の作成

スキルが起動されてから終わるまでの作業を、ひとまとまりの作業ごとに分けて並べ、1 つのまとまりを 1 つの Step にする。
Step の名前を `→` でつないだ太字の 1 行を、題の直後に記載する。Claude は、この 1 行で全体の順番を把握してから Step を読む。

frontmatter・題・太字の 1 行・Step は、[SKILL.md と references の形](references/skill-md.md) のとおりに書く。
Claude がスキルを使うかは、ほぼ description だけで決まる。description には、Step 1 の依頼文に出てくる語を含める。

### Step 4: references の作成

Step の本文に収まらない決まり・ツールの手順・表・例を、references のページに書く。SKILL.md の本文はスキルの使用中ずっと文脈に残るので、特定の場面でだけ要る決まりは、その場面でだけ読ませる。
配置するディレクトリとリンクの形は、[SKILL.md と references の形](references/skill-md.md) の「references」のとおりにする。

### Step 5: 文の推敲

[日本語スタイルガイド](../japanese-writing/references/rules.md) を、最後まで読む。
作成・修正した SKILL.md と references を、[文の決まり](references/wording.md) の節ごとと、その規則に照らして読み直し、修正する。

### Step 6: 子の Claude による評価と修正

作成・修正したスキルを作業ツリーのプラグインのディレクトリか `.claude/skills/` に配置し、Step 1 の依頼文を子の Claude Code に渡す。SKILL.md の文が読まれ、そのとおりに動作するかを、子の Claude に使わせて確認する。1 行だけ修正したときも渡す。
リポジトリのルートで次のコマンドを実行する。

```bash
claude -p "<依頼文>" --plugin-dir "$PWD/plugins/<プラグインのディレクトリ>" --output-format stream-json --verbose > .pecot/work/<Issue番号>/<名前>.jsonl
```

このリポのスキルは、子が作業ディレクトリの `.claude/skills/` から読むので、`--plugin-dir` を外して同じコマンドを実行する。

権限の渡し方と出力の読み方は、agent-cli-check スキルの [Claude Code の挙動の確認](../agent-cli-check/SKILL.md) のとおりにする。
GitHub やボードに書き込むスキルは、依頼文にテスト環境のリポジトリ `pecotcraft/pecot-sandbox` を書き、そこに書き込ませる。テスト環境のリポジトリに作成された Issue・PR・ブランチは、sandbox-check スキルの [テスト環境のリポでの確認](../sandbox-check/SKILL.md) のとおりに片付ける。

出力の `tool_use` を順に読み、手順と違う動作があれば、次の表の右の列の箇所を修正する。修正したら、同じ依頼文をもう一度渡す。

| 確認すること | 手順と違ったときの修正箇所 |
|:---|:---|
| スキルが呼ばれたか | `description`・`when_to_use` |
| Step の順にツールを呼んだか | 太字の 1 行と Step の本文 |
| その場面で読むべき references を開いたか | Step の本文のリンクと、リンク先を開く場面を書いた文 |
| 開いた references を使ったか、同じファイルを読み直していないか | references の分け方 |
| 結果が決まりに合うか | 決まりの文と、添えた目的 |

スキルは Step 1 の依頼文のほかの依頼でも使われる。そのため、子の Claude が手順と違う動作をした理由を、依頼文の語でなく、決まりの目的として書く。
渡した依頼文と結果は、PR の Verified に記載する。

### Step 7: テストの実行

作成・修正したスキルのプラグインで、スキルの本文を読むテストを実行する。このリポのスキルには本文を読むテストが無いので、この Step を省く。スキルの名前・見出し・変更箇所の文で検索し、検索で見つかったテストのファイルだけを実行する。

| プラグイン | テストのディレクトリ | 実行方法 |
|:---|:---|:---|
| pecot-w | `plugins/pecot-workflow/cli/tests/skills/` | ルートで `pnpm exec nx run workflow-core:build` を実行してから、`plugins/pecot-workflow/cli` で `pnpm exec vitest run --project skills tests/skills/<ファイル>` を実行する |
| pecot-c | `plugins/pecot-coordinator/tests/skills/` | `plugins/pecot-coordinator` で `pnpm exec vitest run tests/skills/<ファイル>` を実行する |
| pecot-v | `plugins/pecot-visual/cli/tests/ci/` | ルートで `BATS_LIB_PATH="$PWD/libs/repo/ci/src/test_report/bats:$PWD/node_modules" node_modules/.bin/bats plugins/pecot-visual/cli/tests/ci/<ファイル>` を実行する |

commit すると、pre-commit の文の規則（`check-text`）が SKILL.md と references を確認する。`check-text` が指摘した文は、Step 5 の決まりに従って修正する。
