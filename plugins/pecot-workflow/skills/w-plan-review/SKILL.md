---
name: w-plan-review
description: |
  Issueの計画をBDDの標準と公式の最新の方法に照らしてレビューし、修正案を返します。
  Use when w-active has drafted a plan and is about to post it on the Issue, or when the user asks to review a plan file — compares the Story, Rules and Questions with the BDD definitions and the Issue's Goal, checks the implementation against official documentation, and returns the findings.
  Do NOT use for writing, fixing or posting a plan (use w-active) or for reviewing a pull request (use w-pr-review).
when_to_use: "計画をレビューしたい、計画の誤りや抜けを投稿の前に見つけたい、計画が BDD の標準に合うかを確認したい"
argument-hint: "[計画のファイル]"
context: fork
agent: pecot-w:w-plan-reviewer
background: false
---

# 計画のレビュー

**計画と Issue を読む→振る舞いのレビュー→実装方法のレビュー→指摘の報告。**

計画を承認する利用者が計画を読む前に、計画の誤りと抜けを見つける。利用者は Story・Rules・Questions だけを読んで計画に合意し、コードと公式文書は確認しない。
振る舞いのレビューは BDD の標準を基準にする。w-active が計画を投稿する前と、利用者が Claude に計画のファイルのレビューを依頼したときに使い、指摘を返して終わる。

レビューする計画のファイル: $ARGUMENTS

## 手順

計画・Issue・コード・公式文書を読み、結果は指摘だけで返す。計画の修正・Issue の起票・利用者への質問は、このスキルを起動した main が担当する。

### Step 1: 計画と Issue を読む

計画のファイルを読み、frontmatter の `owner`・`repo`・`issue_number` の Issue を、公式の MCP の `issue_read`（`get`）で読む。
計画の Rule を記載する `.feature` と、リポジトリの決まり（`CLAUDE.md`・`.claude/rules/`）も読む。

### Step 2: 振る舞いのレビュー

[振る舞いのレビュー](references/behavior-review.md) を読み、計画の Story・Rules・Questions を、次の順に確認する。

1. 「BDD の標準」の節のとおりに、Cucumber の公式文書の定義と比べる
2. 「Issue の Goal」の節のとおりに、Goal に記載された製品の動作が計画にあるかを確認する
3. Issue が不具合のときは、「同じ問題がある箇所」の節のとおりに、計画に無い箇所をリポジトリ全体で検索する
4. 「計画の書式」の節のとおりに、次の 3 つを開いて、計画の Rules と比べる
   - [計画のテンプレート](../../cli/templates/comment/plan.md)
   - [`.feature` の書き方](../w-active/references/feature-files.md)
   - [計画の書き方](../w-active/references/plan-writing.md)

### Step 3: 実装方法のレビュー

[実装方法のレビュー](references/implementation-review.md) に従って、計画の Implementation と、Rules を実現する実装方法を確認する。

### Step 4: 指摘の報告

指摘ごとに、次の 4 つを記載する。

- 視点の印。Step 2 の指摘は `[scenario]`、Step 3 の指摘は `[tech]` にする
- main が指摘の記載先と、利用者に聞くかを決めるための分類

  | 分類 | 対象 |
  |---|---|
  | 振る舞いの変更 | 利用者が観測する振る舞いを変更する指摘と、利用者への質問。同じ問題がある箇所の追加は「計画の記載」にする |
  | 計画の記載 | 振る舞いを変更せずに、Story・Rules・Questions の記載を修正する指摘。項目の削除・Implementation への移動と、同じ問題がある箇所の Rule とシナリオの追加を含む |
  | 実装方法 | ほかの指摘 |

- 修正案。main が計画にそのまま写せるように、Rule・シナリオ・実装方法の文を記載する。利用者への質問の指摘には、質問と選択肢を記載する
- 根拠の出典。公式文書・ソース・型定義の URL か、ファイルのパスを記載する

`[tech]` の指摘は、標準との不適合を最初に並べ、推奨とは別に並べる。指摘の無い視点には「指摘なし」と記載する。
別の Issue が必要な事項には「main 側で起票要」と記載する。計画に含めるかを決められない作業には、選択肢と推奨案を記載する。
