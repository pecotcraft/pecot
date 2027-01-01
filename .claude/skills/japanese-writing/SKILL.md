---
name: japanese-writing
description: |
  日本語の文書を、日本語スタイルガイドに従って作成し、textlint と yomiyasu で確認します。
  Use when writing a Japanese document that stays in a file or on GitHub — a design document, a procedure, a README, a commit message, the body or a comment of an Issue or pull request, or a SKILL.md — before writing its first sentence.
  Do NOT use for replies in conversation, or for deciding the structure of a pecot skill (use skill-writing).
when_to_use: "日本語の文書を書きたい、README を書きたい、コミットメッセージを書きたい、Issue や PR の本文・コメントを書きたい、SKILL.md の文を書きたい"
allowed-tools: Bash(bash libs/repo/ja-writing/bin/setup-resources.sh:*), Bash(pnpm exec textlint:*), Bash(grep -F:*), Bash(pnpm exec skills add nanaism/yomiyasu:*)
---

# 日本語の文書の作成

**規則を確認する→文書を書く→textlint の結果を確認する→yomiyasu で推敲する。**

日本語の文書の作成を始めるときに使い、Step 4 の手順をすべて実行したら終わる。

## 手順

引数が `resume` なら、決定のカードの答えの後の呼び直しなので、答えを受けた Step から続ける。
カードの答えで始まるターンでは、Skill ツールでこのスキルを引数 `resume` で呼び直す。

### Step 1: 規則を確認する

リポのルートで `bash libs/repo/ja-writing/bin/setup-resources.sh` を、Bash の `run_in_background` で起動する。Step 2 と Step 3 で使う資源（KNP・日本語 WordNet・項目名と比べる一覧）を導入する。導入済みなら、KNP の辞書を読み込んで完了する。

次のコマンドも `run_in_background` で起動し、上流の既定のブランチの最新の yomiyasu を `.claude/skills/yomiyasu/` に取得する。

```bash
pnpm exec skills add nanaism/yomiyasu --skill yomiyasu -a claude-code --copy -y
```

[日本語スタイルガイド](references/rules.md) を、最後まで読む。

### Step 2: 文書を書く

見出しも含めた文書の全体を、[日本語スタイルガイド](references/rules.md) に従って書く。

要件を記述するときは、Step 1 の組み立てが完了してから、使用する用語を IPA の「機能要件の合意形成ガイド」の本文から `grep -F` で探す。本文に無い語は、要件の用語として使用しない。
探した語の前後の行を `grep -F -C 3` で読み、合意する項目の名前か、項目の説明の文にある語だけを使用する。図と表記例にだけある、例の業務の語は使用しない。
ガイドに用語が無いときは、語を作成せず、用語が無いことを返信に記載する。

```bash
grep -F '方式' "${XDG_CACHE_HOME:-$HOME/.cache}/pecot/ja-writing/heading-terms/ipa-requirements-guide.txt"
```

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

### Step 4: yomiyasu で推敲する

Step 1 の `pnpm exec skills add` が完了するのを待つ。
Skill ツールで yomiyasu スキルを読み込み、Step 3 の処理を完了した文書のファイルを指定して推敲する。
最終稿を作成するときに、[日本語スタイルガイド](references/rules.md) と yomiyasu の書き換えの案が食い違う箇所では、規則に従う。
yomiyasu は原文のファイルを書き換えず、最終稿を同じディレクトリに別の名前で保存する。最終稿のファイルで原文のファイルを上書きし、抜き書きのファイル（`<最終稿の名前>.material.txt`）も削除する。

yomiyasu の取得か読み込みに失敗したときと、ファイルに保存しない文書を推敲するときは、[yomiyasu を既定の方法で実行できないとき](references/yomiyasu-fallback.md) に従う。

yomiyasu の verify が完了したら、最終稿を完成した文書とし、最後の応答の作成に進む。verify の後に実行する作業は、最後の応答の作成だけにする。

最後の応答に、Step 3 で処理した textlint の報告から次の 3 つを並べる。行番号と列には、文書を yomiyasu で推敲する前の位置を記載する。

- `no-omitted-argument` の候補ごとの行番号・語句・判定
- [多義的な動詞の判定の仕方](references/polysemous-verbs.md) の「判定の記録」の形で書いた、動詞ごとの判定
- 置き換える前と後の項目名
