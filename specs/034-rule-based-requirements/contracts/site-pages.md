# Contract: サイトのページ

## ページの一覧

| ページ | 表示するもの | 表示しないもの |
|---|---|---|
| 製品の共通仕様 | 共通の入力と出力、その製品の要件の「機能要件」と「非機能要件」の表 | 振る舞いの項目とそのリンク |
| MCP ツール・Action | サイト用の文章、入力と出力の表（名前・型・必須・既定値）、そのツール・Action の要件の「機能要件」の表 | 振る舞いの項目とそのリンク、定義書の summary・details、コードの `describe()` の文 |
| pecot-actions のワークフロー | ファイル名、そのワークフローの要件の「機能要件」の表 | ワークフローの説明（ファイルの先頭のコメントに記載する） |
| スキルの紹介 | サイト用の文章、そのスキルの要件へのリンク、eval の結果へのリンクか eval が無いことの表示 | `SKILL.md` の description と本文 |

## 要件を載せるページ

要件は、要件の識別子を付与した Rule の、Feature の名前と同じ名前の主題のページに載せます。
ほかの Feature の要件は、`.feature` を配置した project のページに、Feature の名前の見出しの下に載せます。

| 主題 | 名前の出どころ | 載せるページ |
|---|---|---|
| 製品 | `libs/interface-spec/targets.json` のキー | 製品の共通仕様のページ |
| MCP のツール・Action | 各製品の `generated.json` の `name` | そのツール・Action のページ |
| スキル | `plugins/*/skills/<名前>/SKILL.md` のディレクトリの名前 | スキルの紹介ページ |
| pecot-actions のワークフロー | `actions/workflows/<名前>.yml` のファイル名から `.yml` を除いた名前 | そのワークフローのページ |
| 製品でない project | `project.json` の `name`。Feature の名前とは比較しない | 「開発ツール」にある project ごとのページ |

- 要件の表の列は、`REQ-<番号>` の ID・Rule の文にする。ID は、要件の識別子のファイル名を省いたものにする。ID には、テストレポートのある側（開発版・リリース版）でだけ、テストレポートへのリンクを付ける。結果の無い要件には、結果が無いことを表示する
- 製品の共通仕様のページと project ごとのページでは、要件の表を「機能要件」と「非機能要件」の見出しの下に分けて表示する。Feature の名前が `.claude/rules/test-features.md` の「非機能要件」の項目と同じ要件を、非機能要件にする
- 要件の無い種類の見出しと、要件の無いページの見出しと表は、表示しない
- 識別子を付与していない Rule、Rule の外の Scenario は載せない
- `.feature` を配置した project は、`.feature` のパスに最も近い `project.json` で決める
- 製品でないプラグインに配置した、どの主題の名前でもない Feature の要件と、2 つ以上の主題に当たる要件は、`interface-spec requirements` が `<ファイル>:<行>` と Feature の名前を示して止める

## サイト用の文章

| 項目 | 決まり |
|---|---|
| 場所 | `libs/interface-spec/docs/text/<plugin>/<名前>.rst` |
| 概要 | 何をするものかと、いつ使うものかを 2 文までで記載する（FR-015・SC-007） |
| 内容 | 利用者がそのページで判断と操作に使う情報だけ。内部の判定の手順、ほかのツールとの対応など、作りの説明（US6）は記載しない |
| 規則 | japanese-writing スキルに従い、textlint を通す |

## チェック

| エラー | チェック |
|---|---|
| ツール・Action・スキル・resource に、サイト用の文章のファイルが無い | `libs/interface-spec/docs/tests` の pytest |
| 文章のファイルに対応するツール・Action・スキル・resource が無い | 同じ pytest |
| 定義書に `summary`・`details` の欄がある | `interface-spec validate` |
| 文章の冒頭の段落が 3 文以上ある | `libs/interface-spec/docs/tests` の pytest |
| 文章が、SKILL.md の description の文か、MCP ツールの description の文を、そのまま含む（FR-016） | 同じ pytest |
