# libs/scenario-runs のコマンドと nx のターゲット

`libs/scenario-runs` は、CUJ のテストの実行の補助・実行の記録・再実行の選択・手動テストの記録の変換を受け持つ。機能はライブラリ自身のコマンドラインで公開し、結果を JSON で標準出力に返す。配布しない。

## コマンド

起動は `pnpm exec scenario-runs <コマンド>` とする。どのコマンドもリポのルートで実行し、失敗のときは終了コード 1 と、標準エラー出力の 1 行の理由を返す。

| コマンド | 入力 | 出力 | 書き込み |
|---|---|---|---|
| `list` | `--kind cuj\|eval\|manual`、`--project <nx project>`（複数可） | シナリオの配列。各要素は `scenario`・`title`・最後の記録の `result`・`commit`・`executed_at`（記録が無ければ `null`）（FR-020） | なし |
| `select` | `--kind cuj\|eval`、`--project <nx project>`（複数可）、`--release`（eval のときだけ。全件を選ぶ） | 再実行するシナリオの配列。各要素は `scenario`・`reason`（`no-record`・`changed`・`unknown-files`・`release`） | なし |
| `record cuj` | `--scenario <CUJ のテストのパス>`、`--result passed\|failed`、`--stream <stream-json のファイル>` | 書き込んだ記録の JSON | `tests/cuj/runs/<名前>.json` |
| `record eval` | `--case <ケースのディレクトリ>`、`--json <claude plugin eval --json の出力>`、`--threshold <0〜1>` | 書き込んだ記録の JSON | `tests/evals/runs/<ケース>.json` |
| `manual pending` | `--project <nx project>`（複数可）、`--since <前回のリリースのタグ>` | 記録の無い手動の試験項目の配列 | なし |
| `manual record` | `--item <試験項目のパス>`、`--version <版>`、`--result passed\|failed`、`--checked-by <ログイン名>`、`--evidence <画像のパス>`（複数可）、`--note <文>` | 書き込んだ記録の JSON | `tests/manual/runs/<項目>/<版>.json` と、写したスクリーンショット |
| `allure` | `--out <Allure の結果のディレクトリ>`、`--project <nx project>` と `--version <版>` の組（単位ごと） | 書き出したファイルの数 | `--out` の下の `*-result.json` と添付 |

- 記録の形は [data-model.md](../data-model.md) の「実行の記録」と「手動テストの記録」
- `record` は、作業ツリーに commit していない変更があると中止する。記録の blob の SHA が実行したコミットの内容と一致しなくなるため
- `allure` は、CUJ のテストと eval の記録と、指定した版の手動テストの記録を、Allure の結果のファイルに変換する。eval の結果には、通過率・プラグインを読み込まない実行の通過率・前回の通過率を、結果の欄（`parameters`）に記載する
- `select` の `changed` は、記録の `read_files.files` のどれかで、今のコミットの blob の SHA が記録と違う（ファイルが消えた場合を含む）ことを示す

## CUJ のテストの補助（`libs/scenario-runs/src/vitest/cuj.ts`）

CUJ のテストは Given・When・Then の step の中で次の補助を呼び出す。

| 補助 | 役割 |
|---|---|
| `copyPlugin(name)` | 作業ツリーの `plugins/<name>` を `.pecot/work/` の下に写し、写しのパスを返す。写し方は `plugins/pecot-workflow/skills/w-help/references/cuj-run.md` の手順に従う |
| `runClaude({ pluginDirs, prompt, cwd })` | 子の `claude -p <prompt> --plugin-dir <写し> --output-format stream-json --verbose` を起動し、`stream-json` の出力を行ごとの配列で返す。出力はファイルにも保存し、`record cuj` に渡す |
| `sandboxTarget()` | 検証用のリポとボードの名前を返す。検証用のリポとボードを決められないときは例外を送出し、書き込みの前にテストを中止する（FR-019） |

- `prompt` には When の step に記述した依頼の文だけを入力する。実装者の計画や会話を入力しない（FR-018）
- テストの後処理（`afterAll`）がテストの合否と `stream-json` のファイルから `record cuj` を呼び出す

## nx のターゲット

| ターゲット | 持つ project | 実行するもの | CI |
|---|---|---|---|
| `test-cuj` | 各プラグイン | `select --kind cuj` で選んだ CUJ のテストを vitest で実行し、記録する。`--all` で全件を実行する | 動かさない |
| `test-eval` | 各プラグイン | `select --kind eval` で選んだケースを `claude plugin eval <写し> --eval-dir <tests/evals> --runs 3 --json <出力>` で実行し、`record eval` で記録する | 動かさない |

- 2 つのターゲットは、`.githooks/ci/list-test-lanes.sh` の対象と、`test` の全量実行の起点に含めない
- 2 つのターゲットは、nx のキャッシュを使わない（`cache: false`）。モデルの出力は同じ入力でも変わるため

## リリースの手順への組み込み

| 時点 | 動作 |
|---|---|
| release.yml の dry-run | 単位ごとに、`select --kind cuj`・`select --kind eval --release`・`manual pending` の結果を、job summary とログに表示する（FR-028・FR-030・FR-033） |
| リリースの前 | 担当者が、表示された CUJ のテストと eval を `test-cuj`・`test-eval` で実行し、手動の試験項目を確認して `manual record` で記録し、記録を PR で main にマージする |
| リリース版のテストレポートの作成 | `test-report.yml` が、タグのコミットの記録から `allure` を呼び出し、自動のテストの結果と並べる（FR-025・FR-032） |

- dry-run は表示だけを行い、記録の欠けでリリースを中止させない。中止するかどうかは、表示を読んだ担当者が決める
