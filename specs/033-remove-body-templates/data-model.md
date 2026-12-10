# Data Model: 本文の照合をなくし、利用者のテンプレートを読み込む

永続化するデータはありません。エージェントが本文を作成するときに読むものだけを記載します。

## 利用者のテンプレート

| 項目 | 内容 |
|---|---|
| 種類 | PR のテンプレート、Issue の Markdown のテンプレート、Issue フォーム |
| 場所 | research の R1 |
| 選ぶための値 | Markdown のテンプレートは frontmatter の `name`・`about`・`type`。Issue フォームは `name`・`description`・`type` |
| 本文の元 | Markdown のテンプレートは frontmatter を除いた本文。Issue フォームは `body` の項目の `attributes.label`（research の R3） |

## 本文の作り方の選択

| 条件 | 本文の作り方 |
|---|---|
| PR を作成し、`pull_request_template.md` がある | そのテンプレートに記入する |
| PR を作成し、`pull_request_template.md` が無い | `pecot-template://pr/create` に記入する |
| Issue を作成し、`type` が Issue の種類と合うテンプレートがある | そのテンプレートに記入する |
| Issue を作成し、`type` の合うものが無く、`type` の無いテンプレートのうち名前と説明が種類に合うものがある | そのテンプレートに記入する |
| Issue を作成し、合うテンプレートが無い | 各スキルが今まで使っていた形で作成する（雛形のスキルは `pecot-template://issue/<名前>`、w-quick・w-breakdown は雛形を使わない短い本文。research の R4） |
| コメントを投稿する | `pecot-template://comment/<名前>` に記入する |

「`type` が Issue の種類と合う」は、テンプレートの `type` の値が `issue_check` がその Issue の `type` に求める Issue type の名前と一致することです（大文字・小文字を区別しない）。
