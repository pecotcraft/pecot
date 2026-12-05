# 作成先のリポジトリの判定

w-breakdown の Step 2 で、speckit の成果物（`specs/` 配下のファイル）を作るリポジトリを決めるときに読む。

プロジェクトの集約リポ（`aggregation_repo`）にロードマップリポが設定されているときは、そのロードマップリポだけで実行できる。ロードマップリポの設定があるのに別のリポで w-breakdown が起動されたときは、中止して、ロードマップリポでの再実行を案内する。

## 現在のリポジトリの読み方

CWD のリポは pecot-workflow の MCP ツール `session_show` の `repository` で読む。`repository` は、git の remote から求めた `owner/repo` を指す。

`repository` が無いとき（GitHub remote 未設定など）は、CWD のリポを自動で判定できない旨を利用者に伝え、現在地が想定のリポかを決定のカードで聞く。

## 判定

Step 1 で確かめた `project.aggregation_repo` と、CWD のリポを比べる。

| `project.aggregation_repo` | CWD のリポ | 次の手順 |
|---|---|---|
| null | どれでも | CWD のリポで成果物を作る前提で進む |
| `<owner/repo>` | `<owner/repo>` と同じ | そのまま進む |
| `<owner/repo>` | `<owner/repo>` と異なる | 中止し、次の文を利用者に案内する |

> このプロジェクトではロードマップリポ `<owner/repo>` が設定されている。
> w-breakdown はロードマップリポでのみ実行できる。`<owner/repo>` のワークツリーで w-breakdown を再実行すること。
