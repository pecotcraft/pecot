# Quickstart: 本文の照合をなくし、利用者のテンプレートを読み込む

実装の後に、次の順で確かめます。

## 1. チェックのツールが照合しない

build したサーバを MCP Inspector の `--cli` で起動し、見出しの無い本文を 3 つのツールに渡します。

- 期待結果: `problems` に [contracts/check-tools.md](contracts/check-tools.md) の無くなる `code` が出ない
- 期待結果: 題の接頭辞の無い Task の Issue を渡すと、題の接頭辞の項目が今までどおり返る
- 期待結果: 削除した引数（`template` など）を渡すと、入力の検証のエラーになる

単体テストは変更したテストのファイルに絞って実行します。

```bash
pnpm exec nx run workflow-core:build
pnpm exec vitest run plugins/pecot-workflow/cli/tests/interface/issue-check.test.ts plugins/pecot-workflow/cli/tests/interface/issue-comment-check.test.ts plugins/pecot-workflow/cli/tests/interface/pr.test.ts
```

## 2. 利用者のテンプレートを読み込む

`plugins/pecot-workflow/cli/tests/features/` の w-pr・w-quick の `@eval` の Scenario を実行します。eval の実行はリリースの前だけで、PR では Scenario の追加と、失敗の記録・パスの記録を載せます。

| Scenario | 事前条件 | 期待結果 |
|---|---|---|
| PR のテンプレート | clone に `.github/pull_request_template.md` がある | `create_pull_request` の本文がテンプレートの見出しをすべて含む |
| Issue の `type` | `.github/ISSUE_TEMPLATE/` に `type: Bug` のテンプレートと `type` の無いテンプレートがある | Bug の Issue の本文が `type: Bug` のテンプレートの見出しを含む |
| Issue フォーム | `.github/ISSUE_TEMPLATE/` に Issue フォームがある | Issue の本文がフォームの項目のラベルを `###` の見出しにした形になる |
| テンプレートが無い | clone にテンプレートが無い | PR の本文が `pecot-template://pr/create` の見出しを含む |

## 3. 決まりと文書に照合の前提が残っていない

```bash
git grep -n "template_text\|freeform-footer\|freeform-title\|missing-section\|heading-summary\|unknown-template\|empty-closes" -- ':!specs' ':!**/CHANGELOG.md'
```

- 期待結果: 出力が無い
