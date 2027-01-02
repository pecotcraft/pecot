# Contract: サイトのページ

## ページの一覧

| ページ | 表示するもの | 表示しないもの |
|---|---|---|
| 製品の共通仕様 | 共通の入力と出力、その製品の要件の「機能要件」と「非機能要件」の表 | 振る舞いの項目とそのリンク |
| MCP ツール・Action | `.feature` の説明文、その後ろに見出しを付けない前提条件の文、使用例・引数（Action は入力）・出力・エラーの節、そのツール・Action の要件の「機能要件」の表 | 振る舞いの項目とそのリンク |
| pecot-actions のワークフロー | `.feature` の説明文、ファイル名、そのワークフローの要件の「機能要件」の表 | 導入の設定（ファイルの先頭のコメントに記載する） |
| スキルの紹介 | `.feature` の説明文、そのスキルの要件の「機能要件」の表、`@eval` のシナリオのある要件の ID に付けた eval の結果へのリンク、eval の無いスキルでは eval が無いことの表示 | `SKILL.md` の description と本文 |

## 要件を載せるページ

要件は、要件の識別子を付与した Rule の、Feature の名前と同じ名前の主題のページに載せます。
ほかの Feature の要件は、`.feature` を配置した project のページに、Feature の名前の見出しの下に載せます。

| 主題 | 名前の出どころ | 載せるページ |
|---|---|---|
| 製品 | `libs/interface-spec/targets.json` のキー | 製品の共通仕様のページ |
| MCP のツール・Action | 各製品の `generated.json` の `name` | そのツール・Action のページ |
| スキル | `plugins/*/skills/<名前>/SKILL.md` のディレクトリの名前 | スキルの紹介ページ |
| pecot-actions のワークフロー | `packages/pecot-actions/workflows/<名前>.yml` のファイル名から `.yml` を除いた名前 | そのワークフローのページ |
| 製品でない project | `project.json` の `name`。Feature の名前とは比較しない | 「開発者向け」の「開発ツール」「開発スキル」「ライブラリ」にある project ごとのページ。「ライブラリ」は、#1944 より前にリリースしたタグのサイトだけに表示する |

- 要件の表の列は、ID と Rule の文にする。ID は、識別子の全体にする。#1944 より前にリリースしたタグの要件だけは、識別子のファイル名を省いた `REQ-<番号>` にする。ID には、テストレポートのある側（開発版・リリース版）でだけ、テストレポートへのリンクを付ける。スキルでは、`@eval` のシナリオのある要件の ID にだけ付ける。結果の無い要件には、結果が無いことを表示する
- 製品の共通仕様のページと project ごとのページでは、要件の表を「機能要件」と「非機能要件」の見出しの下に分けて表示する。Feature の名前が `.claude/rules/test-features.md` の「非機能要件」の項目と同じ要件を、非機能要件にする
- 要件の無い種類の見出しと、要件の無いページの見出しと表は、表示しない
- 識別子を付与していない Rule、Rule の外の Scenario は載せない
- `.feature` を配置した project は、`.feature` のパスに最も近い `project.json` で決める
- 製品でないプラグインに配置した、どの主題の名前でもない Feature の要件と、2 つ以上の主題に当たる要件は、`interface-spec requirements` が `<ファイル>:<行>` と Feature の名前を示して止める

## 説明文

| 項目 | 決まり |
|---|---|
| 場所 | その機能の `.feature` の `Feature:` の下。Feature の名前は、機能の名前と同じにする |
| 内容 | 何をするものかと、いつ使うものか（FR-015・SC-007）。GitHub やファイルを変更する機能では、変更する対象も記載する |
| 記載しないもの | 内部の判定の手順、ほかのツールとの対応など、作りの説明（US6） |
| 形 | `.claude/rules/pages-site.md` の「ページの紹介文」 |
| 言語 | 定義書の `prose` と同じ言語。省いたときは英語。スキルの説明文の言語は確認しない |
| 規則 | japanese-writing スキルに従い、textlint を通す |

- 説明文は、ページの題の直後に表示する。一覧のページの説明の列には、最初の文だけを表示する
- リソースには `.feature` が無いので、一覧のページに、定義書の `resources` の `summary` を表示する

## チェック

| エラー | チェック |
|---|---|
| MCP のツール・Action・pecot-actions のワークフロー・スキルに、`.feature` の説明文が無い | `interface-spec validate` |
| 説明文の言語が、定義書の `prose` と異なる | `interface-spec validate` |
| 定義書の項目に `summary`・`details` の欄がある | `interface-spec validate` |
| 説明文が、SKILL.md の description の文をそのまま含む（FR-016） | `interface-spec validate` |
