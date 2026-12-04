---
name: japanese-writing
description: 日本語の文書を作成する手順。設計書・手順書・README・コミットメッセージ・Issue と PR の本文・コメント・SKILL.md を日本語で作成するときに、最初の文を書く前に使う。会話での応答には使わない。
allowed-tools: Bash(bash libs/ja-writing/scripts/setup-resources.sh:*), Bash(pnpm exec textlint:*), Bash(grep -F:*)
---

# 日本語の文書の作成

**規則を確認する→文書を書く→textlint の結果を確認する。**

日本語の文書の作成を始めるときに使い、Step 3 の報告をすべて処理したら終わる。

## 手順

### Step 1: 規則を確認する

リポのルートで `bash libs/ja-writing/scripts/setup-resources.sh` を、Bash の `run_in_background` で起動する。Step 3 で使う KNP と日本語 WordNet と、項目名と比べる一覧を導入する。導入済みなら、KNP の辞書を読み込んで完了する。

[Claude が日本語を書くときの規則](references/rules.md) を、最後まで読む。

### Step 2: 文書を書く

見出しも含めた文書の全体を、[Claude が日本語を書くときの規則](references/rules.md) に従って書く。

### Step 3: textlint の結果を確認する

Step 1 で起動した組み立てが終わるのを待ち、リポのルートで、作成した文書のファイルを `pnpm exec textlint --ignore-path /dev/null <ファイル>` に渡す。
`--ignore-path /dev/null` は、`.textlintignore` に記載した `specs/` などの文書も確かめるために付ける。
コミットメッセージのように拡張子の無い文書は、`pnpm exec textlint --stdin --stdin-filename message.txt` に標準入力で渡す。

報告は、規則ごとに次のように処理する。

| 規則 | 処理 |
|---|---|
| `@pecot/ja-writing/no-omitted-argument` | [連体修飾節の項の省略の確かめ方](references/omitted-argument-check.md) に従って判定し、省略していれば項を追記する |
| `@pecot/ja-writing/no-polysemous-verb` | [多義的な動詞の判定の仕方](references/polysemous-verbs.md) に従って判定し、語義が定まらなければ置き換える |
| `@pecot/ja-writing/heading-terms` | [heading-terms の結果の確認](references/heading-terms-check.md) に従って、報告された項目名を、参照する文書の語に置き換える |

文書を修正したら、textlint をもう一度実行する。`heading-terms` の報告が無くなるまで繰り返す。
最後の応答に、`no-omitted-argument` の候補ごとの行番号・語句・判定と、[多義的な動詞の判定の記録](references/polysemous-verbs.md#判定の記録)と、置き換える前と後の項目名を並べる。
