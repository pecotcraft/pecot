# 準備の確認

Issue を割り振るのに必要な準備と、欠けていたときの直し方。利用者が書き込んだときに確認し、返事の中で下の文と直し方を伝える。チャットの coordinator の返事にまだ無い文だけを伝える。

## 設定の JSON が無いリポ

- 文: `<owner/repo>は pecot のボードにつながっていません`
- 直し方: スレッドで `/pecot-w:w-onboarding` を実行する

## pecot-github-ops.yml が無いリポ

- 確認のしかた: `get_file_contents` でリポの `.github/workflows/` を読む
- 文: `<owner/repo>に pecot-github-ops.yml がありません`
- 直し方: スレッドで、pecot-workflow の MCP ツール `workflow_install`（`name: "github-ops"`）を使って雛形を置く
  - 雛形の先頭のコメントにある App の variable・secret を登録し、既定のブランチに取り込む

## pecot-c の版

- 入っている版: `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json` の `version`
- 最新の版: 同じマニフェストの `repository` のリポの既定のブランチを、`get_file_contents` で読む
  - `.claude-plugin/marketplace.json` で `pecot-c` の項目の `source` をたどる
  - その下の `.claude-plugin/plugin.json` の `version` を読む
- 文: `pecot-c <最新の版>が出ています`
- 直し方: claude.ai の **Customize > Plugins** で **Check for updates** を押し、新しい会話でやり直す
