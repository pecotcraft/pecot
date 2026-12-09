# libs/scenario-runs のコマンドと nx のターゲット

`libs/scenario-runs` は、CUJ のテストの実行の補助・実行の記録・再実行の選択・記録の Allure の結果への変換を受け持つ。機能はライブラリ自身のコマンドラインで公開し、結果を JSON で標準出力に返す。配布しない。

## コマンド

起動は `pnpm exec scenario-runs <コマンド>` とする。どのコマンドもリポのルートで実行し、失敗のときは終了コード 1 と、標準エラー出力の 1 行の理由を返す。

| コマンド | 入力 | 出力 | 書き込み |
|---|---|---|---|
| `list` | `--kind cuj\|eval`、`--project <nx project>`（複数可） | シナリオの配列。各要素は `scenario`・`title`・最後の記録の `result`・`commit`・`executed_at`（記録が無ければ `null`）（FR-020） | なし |
| `select` | `--kind cuj\|eval`、`--project <nx project>`（複数可）、`--release`（eval のときだけ。全件を選ぶ） | 再実行するシナリオの配列。各要素は `scenario`・`reason`（`no-record`・`changed`・`unknown-files`・`release`） | なし |
| `record cuj` | `--scenario <CUJ のテストの .feature のパス>`、`--result passed\|failed`、`--stream <stream-json のファイル>`（依頼の文を入力したとき）、`--command <実行したコマンドの行>`（複数可） | 書き込んだ記録の JSON | `tests/cuj/runs/<名前>.json` |
| `record eval` | `--case <ケースのディレクトリ>`、`--json <claude plugin eval --json の出力>`、`--threshold <0〜1>` | 書き込んだ記録の JSON | `tests/evals/runs/<ケース>.json` |
| `allure` | `--out <Allure の結果のディレクトリ>`、`--project <nx project>` と `--version <版>` の組（単位ごと） | 書き出したファイルの数 | `--out` の下の `*-result.json` と添付 |

- 記録の形は [data-model.md](../data-model.md) の「実行の記録」
- 記録の blob の SHA を実行したコミットの内容と一致させるため、`record` は、記録する `read_files.files` のどれかが作業ツリーで `HEAD` と違うときに中止する。
  `*/cuj/runs/`・`*/evals/runs/` の記録のファイルは比べないので、1 回の `test-cuj` で複数の CUJ のテストを続けて記録できる
- `allure` は、CUJ のテストと eval の記録を、Allure の結果のファイルに変換する。eval の結果には、通過率・プラグインを読み込まない実行の通過率・前回の通過率を、結果の欄（`parameters`）に記載する
- `select` の `changed` は、記録の `read_files.files` のどれかで、作業ツリーのファイルの blob の SHA（`git hash-object`）が記録と違う（ファイルが消えた場合を含む）ことを示す。作業ツリーに変更の無いファイルでは、今のコミットの blob と一致する

## CUJ のテストの共通のステップ定義（`libs/scenario-runs/src/cucumber/`）

複数のプラグインの CUJ のテストが使うステップ定義と、ステップ定義が呼び出す次の関数を置く。各プラグインの `cuj/cucumber.mjs` が `import` で読み込む。

| 補助 | 役割 |
|---|---|
| `copyPlugin({ repoRoot, name, runDirectory })` | 作業ツリーの `plugins/<name>` を、pecot のリポの外の実行のディレクトリ（`~/.cache/pecot/scenario-runs/<実行の ID>/`）の下に写し、写しのパスを返す。写し方は `plugins/pecot-workflow/skills/w-help/references/cuj-run.md` の手順に従う |
| `runClaude({ pluginDirs, prompt, cwd, streamFile, timeoutMs })` | 子の `claude -p --input-format stream-json --replay-user-messages --plugin-dir <写し> --output-format stream-json --verbose` を、実行のディレクトリの下の空の作業ディレクトリで起動する。`prompt` は標準入力の `stream-json` で入力し、`stream-json` の出力を行ごとの配列で返す。出力はファイルにも保存し、`record cuj` に渡す。`timeoutMs`（既定は 25 分）までに終了しない子は停止し、それまでの出力を保存して失敗にする |
| `runClaude` の `followUps`・`onTurnEnd`・`mcpConfigFile`・`permissionMode`・`allowedServers` | `followUps` は、前の依頼の `result` の後に順に送る依頼の文。`onTurnEnd` は、`result` の行ごとに次の依頼の前に呼ぶ。`allowedServers` を渡すと、`system/init` にプラグインのものでも許したものでもないサーバがあるときに子を止めて失敗にする |
| `sandboxTarget({ branch, environment })` | 検証用のリポ（`pecotcraft/pecot-sandbox`）とボード（`pecotcraft` の 3 番）と、名前の接頭辞（`[cuj <Issue番号>-<乱数 4 文字>]`・`cuj/<Issue番号>-<乱数 4 文字>`）を返す。Issue の番号は、環境変数 `PECOT_CUJ_ISSUE`、作業ブランチの末尾の `/<数字>` の順に読む。どちらでも決められないときは例外を送出し、書き込みの前にテストを中止する（FR-019） |
| `readSandbox`・`closeCreated` | 公式の GitHub MCP で、検証用のリポの `main` の先頭・作った Issue の番号で終わるブランチ・作った Issue と PR の状態とボードの欄を読む。After の hook が、子が作った Issue と PR を閉じる |
| `runCopilot({ pluginDirs, prompt, cwd, outputFile, agent, useOfficialMcp, environment })` | 子の Copilot CLI を `cuj-run.md` の形（`COPILOT_PLUGIN_DIR_ONLY=true`・`--plugin-dir`・`--trust-folder`・`--allow-all-tools`・`--output-format json`）で起動し、JSON の行を返す |
| 代役（`src/stub/`） | 決定のカードと coordinator のツールの代役の MCP サーバ（`hearthbot`・`claude-code-remote`）と、Copilot CLI の BYOK の応答役。代役のツールの定義は、本物の定義を写した fixture から作る |

- 子のセッションの `prompt` と、実行するコマンドの行には、When の step の doc string だけを使う。実装者の計画や会話を入力しない（FR-018）
- Cucumber.js の `After` の hook が、Scenario の合否と `stream-json` のファイルから `record cuj` を呼び出す
- 子のセッションは数分を要するので、`setDefaultTimeout` で step の timeout を延ばす
- 子を起動できず `stream-json` のファイルが無いときは、`After` の hook は記録を書き込まない
- 子が検証用に作った Issue・PR の題に接頭辞が無いときは、`After` の hook がテストを失敗にする。ブランチと使い捨てのボードは sandbox-ops の sweep が片付ける
- コマンドの行は、実行のディレクトリの下のファイルに 1 行ずつ書き、`bash <ファイル>` で実行する。失敗した行で中止し、その終了コードを残す

## nx のターゲット

| ターゲット | 持つ project | 実行するもの | CI |
|---|---|---|---|
| `test-cuj` | 各プラグイン | `libs/scenario-runs/bin/test-cuj.mjs` が、`select --kind cuj` で選んだ `.feature` を `cucumber-js --config <プラグインの tests>/cuj/cucumber.mjs` で実行し、記録する。`--all` で全件を実行する。選んだ件数が 0 なら Cucumber.js を起動しない | 動かさない |
| `test-eval` | 各プラグイン | `select --kind eval` で選んだケースを `claude plugin eval <写し> --eval-dir <tests/evals> --runs 3 --json <出力>` で実行し、`record eval` で記録する | 動かさない |

- 2 つのターゲットは、`.githooks/ci/list-test-lanes.sh` の対象と、`test` の全量実行の起点に含めない
- 2 つのターゲットは、nx のキャッシュを使わない（`cache: false`）。モデルの出力は同じ入力でも変わるため

## リリースの手順への組み込み

| 時点 | 動作 |
|---|---|
| release.yml の dry-run | 単位ごとに、`select --kind cuj`・`select --kind eval --release` の結果を、job summary とログに表示する（FR-028・FR-030） |
| リリースの前 | リリースを進める Claude のセッションが、表示された CUJ のテストと eval を `test-cuj`・`test-eval` で実行し、記録を PR で main にマージする |
| リリース版のテストレポートの作成 | `test-report.yml` が、タグのコミットの記録から `allure` を呼び出し、自動のテストの結果と並べる（FR-025） |

- dry-run は表示だけを行い、記録の欠けでリリースを中止させない。中止するかどうかは、表示を読んだ担当者が決める
