# Contract: サイトのページ

## ページの一覧

| ページ | 表示するもの | 表示しないもの |
|---|---|---|
| 要件（プラグインと Action ごと） | 要件の識別子、Rule の文、Rule の下のシナリオの名前とテストレベル、テストレポートへのリンク、結果が無いことの表示 | 振る舞いの項目、識別子を付与していない Rule、Rule の外の Scenario、開発の道具（`libs/` など）の要件 |
| MCP ツール・Action | サイト用の文章、入力と出力の表（名前・型・必須・既定値） | 振る舞いの項目とそのリンク、定義書の summary・details、コードの `describe()` の文 |
| スキルの紹介 | サイト用の文章、そのスキルの要件へのリンク、eval の結果へのリンクか eval が無いことの表示 | `SKILL.md` の description と本文 |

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
