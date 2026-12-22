# 準備の確認

Issue を割り振るのに必要な準備と、その準備が欠けていたときの直し方を示す。利用者がチャットに書き込んだとき、c-start の Step 1 で読む。

準備を確認し、返事の中で下の文と直し方を伝える。伝える文はチャットの coordinator の返事にまだ無い文だけにする。

## 設定ファイルのないリポジトリ

- 文: `<owner/repo>は pecot のボードにつながっていません`
- 直し方: 返事には文だけを含める

## pecot-github-ops.yml のないリポジトリ

- 確認のしかた: 設定ファイルのあるリポジトリだけで、`get_file_contents` でリポの `.github/workflows/` を読む
- 文: `<owner/repo>に pecot-github-ops.yml がありません`
- 直し方: スレッドで、pecot-workflow の MCP ツール `workflow_install`（`name: "github-ops"`）で `pecot-github-ops.yml` を置く
  - `pecot-github-ops.yml` の先頭のコメントにある App の variable・secret を登録し、既定のブランチに取り込む

## pecot-c の版

- インストール済みの版: `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json` の `version`
- 最新の版: 同じマニフェストの `repository` のリポの既定のブランチを、`get_file_contents` で読む
  - `.claude-plugin/marketplace.json` で `pecot-c` の項目の `source` をたどる
  - その下の `.claude-plugin/plugin.json` の `version` を読む
- 文: `pecot-c <最新の版>が出ています`
- 直し方: claude.ai の **Customize > Plugins** で **Check for updates** を押し、新しい会話でやり直す
