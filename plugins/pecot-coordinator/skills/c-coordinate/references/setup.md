# 準備の確かめ

割り振りに要る準備と、欠けていたときの直し方。利用者の発言で起きたときに確かめる。

## 伝え方

- 見出しの投稿にしない。利用者の発言への返事の中で、下の文と直し方を伝える
- チャットの coordinator の返事に同じ文があれば、繰り返さない
- 巡回では伝えない

## 設定の JSON が無いリポ

- 文: `<owner/repo>は pecot のボードにつながっていません`
- 直し方: スレッドで `/pecot-w:w-onboarding` を流す

## pecot-github-ops.yml が無いリポ

- 確かめ方: `get_file_contents` でリポの `.github/workflows/` を読む
- 文: `<owner/repo>に pecot-github-ops.yml がありません`
- 直し方: スレッドで、pecot-workflow の MCP ツール `workflow_install`（`name: "github-ops"`）を使って雛形を置く
  - 雛形の先頭のコメントにある App の variable・secret を登録し、既定のブランチへ取り込むまで、雛形は動かない
- pecot-w のスキルは、ブランチの作成とボードの欄の書き込みを、この雛形の action で行う。無いリポの Issue を割り振ると、スレッドが止まる
- `pecot-board-sync.yml` は任意。無くても割り振る

## pecot-c の版

- 入っている版: `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json` の `version`
- 最新の版: 同じマニフェストの `repository` のリポの既定のブランチを、`get_file_contents` で読む
  - `.claude-plugin/marketplace.json` で `pecot-c` の項目の `source` をたどる
  - その下の `.claude-plugin/plugin.json` の `version` を読む
- 文: `pecot-c <最新の版>が出ています`
- 直し方: claude.ai の **Customize > Plugins** で **Check for updates** を押し、新しい会話で始め直す
  - 続いている会話では、版の変わったプラグインのスキルが動かない
