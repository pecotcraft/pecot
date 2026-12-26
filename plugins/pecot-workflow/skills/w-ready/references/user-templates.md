# 利用者の Issue のテンプレート

利用者が GitHub のテンプレートの使用を指定したときだけ、Step 4 で本文を作成する前に読む。

1. Issue の作成先のリポの既定のブランチから、`.github/ISSUE_TEMPLATE/` の `.md`・`.yml`・`.yaml` を、公式の MCP の `get_file_contents` で読む。`config.yml` は除く。リポに無ければ、`<owner>/.github` のリポの同じ場所を読む
2. 次の順に探し、最初に見つかったテンプレートを使う
   1. `type` が、作成する Issue の Issue type の名前と一致するもの。大文字と小文字は区別しない
   2. `type` の無いもののうち、`name` と `about`（フォームでは `description`）が Issue の内容に合うもの
3. 見つからなければ、pecot のテンプレートで本文を作成し、利用者のテンプレートを使わなかったことを返信に記載する

本文は、テンプレートの見出しだけで作成する。

- フォーム（`.yml`・`.yaml`）では、`markdown` 以外の項目ごとに `attributes.label` を `###` の見出しにし、その下に回答を書く
- 記入する内容の無い欄は「なし」と書き、欄の無い内容は書かない
- マージを待つ前提があるときだけ、本文の末尾に `## Waits for merge` の節を足す
- `title` などの値は、`pecot-template://issue/task` か `pecot-template://issue/bug` の「フィールド:」のとおりに記載する
