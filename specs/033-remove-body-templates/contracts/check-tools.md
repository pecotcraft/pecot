# Contract: チェックのツールの入力と結果

3 つのツールの入力から引数を削除し、結果から照合の項目を無くします。ほかの引数と結果の形は変えません。

## 入力から削除する引数

| ツール | 削除する引数 |
|---|---|
| `issue_check` | `template`・`template_text`、`issues` の各項目の `template` |
| `issue_comment_check` | `template`・`template_text` |
| `pr_check` | `template`・`template_text`・`screenshot` |

削除した引数を渡すと、ほかの未知の引数と同じく、入力の検証のエラーになります。

## 結果の `problems` から無くなる `code`

| ツール | 無くなる `code` |
|---|---|
| `issue_check` | `missing-section`・`heading-summary`・`body-style`・`extra-heading`・`guide-comment`・`frontmatter`・`unknown-template`・`freeform-footer`・`freeform-title`、種類とテンプレートの不一致（`kind` の `value`） |
| `issue_comment_check` | `missing-section`・`heading-summary`・`body-style`・`fold`・`extra-heading`・`unknown-template` |
| `pr_check` | `missing-section`・`heading-summary`・`body-style`・`extra-heading`・`guide-comment`・`frontmatter`・`unknown-template`・`screenshot` の `required`・`empty-closes` |

PR 1147 が先にマージされた場合は、`issue_comment_check` の計画の h2 と `<details>` の照合（`validateNoFold`）の `code` も無くなります。

## 変わらないもの

題の接頭辞と順・Issue type・Issue とボードの欄・前提・列・PR が閉じる Issue の有無・base・マージの方法の `problems` は、今までどおり返します。
ツールの `description` から、テンプレートに照らす旨の文を削除します。

## 定義書

`plugins/pecot-workflow/interface/authored.yaml` の 3 つのツールの、削除する引数の説明と、照合と freeform の項目（`statement`）を削除します。項目を確かめるテストも削除し、照合のエラーが返らないことを確かめる項目とテストを追加します。
