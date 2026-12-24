# 利用者の Issue のテンプレート

利用者が GitHub のテンプレートの使用を指定したときだけ、Step 5 で本文を作成する前に読む。

## テンプレートの場所

Issue の作成先のリポの既定のブランチから、公式の MCP の `get_file_contents` で読む。

1. `.github/ISSUE_TEMPLATE/` の `.md`・`.yml`・`.yaml` を読む。`config.yml` は対象外にする
2. リポに `.github/ISSUE_TEMPLATE/` が無ければ、`<owner>/.github` のリポの `.github/ISSUE_TEMPLATE/` を読む

## テンプレートの選び方

次の順に探し、最初に見つかったテンプレートを使う。

1. `type` が、作成する Issue の Issue type の名前と一致するテンプレート。大文字と小文字は区別しない
2. `type` の無いテンプレートのうち、`name` と `about`（フォームでは `description`）が、Issue の内容に合うもの
3. 1 と 2 のテンプレートが無ければ、このスキルの今までの形で本文を作成し、テンプレートを使わなかったことを返信に記載する

## 本文の書き方

| テンプレート | 本文 |
|:---|:---|
| Markdown（`.md`） | frontmatter を除いた本文を写し、見出しごとに記入する。記入の案内のコメントは削除する |
| フォーム（`.yml`・`.yaml`） | `body` の `markdown` 以外の項目ごとに、`attributes.label` を `###` の見出しにし、その下に回答を記載する |

- 本文の見出しは、テンプレートの見出しだけにする。テンプレートに欄の無い内容は記載しない
- 記入する内容の無い欄は、見出しの下に「なし」と記載する
- マージを待つ前提があるときは、本文の末尾に `## Waits for merge` の節を足す。`issue_check` がこの節を確かめる
- `title`・`owner`・`repo`・`blocked_by` などの値は、テンプレートを使わないときと同じに決める。題は、テンプレートの `title` でなく pecot の題の決まりで作成する
