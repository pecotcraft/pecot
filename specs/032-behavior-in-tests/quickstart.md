# Quickstart: テストと実行の記録の確かめ方

各フェーズの終わりに実行する確認の手順を記載する。外へ書き込む確かめは `pecotcraft/pecot-sandbox` とボード「pecot sandbox」にだけ書き込み、書き込む前に `sandbox-check` スキルを読む。

## 1. シナリオの書式（フェーズ 1）

| 確かめ | 手順 | 期待 |
|---|---|---|
| 補助と表示 | vitest・pytest・bats で、[contracts/scenario-format.md](contracts/scenario-format.md) の例の形のテストを 1 件ずつ作成し、`python3 .githooks/scripts/test_report/generate.py --local --output <作業ディレクトリ>` でレポートを作成する | 3 つの道具のテストで、`Given:`・`When:`・`Then:` の step が入れ子で表示される。Then の step で assert を失敗させたテストは、その step が失敗として表示される |
| 書式の検査 | 3 つの道具で、結果の step を欠いたテストと、順序を入れ替えたテストを commit する | pre-commit が commit を中止させ、欠けた部分と規約の節を表示する |
| 規約との両立 | 今の `test-title` の規則と `check-pytest-titles.py`・`check-bats-explains.py` を、書式のテストに通す | 今の規則で止まらない |

## 2. 既存のテストの書き直し（フェーズ 2〜7）

1. 書き直しの前に、project のレーンを実行し、JUnit の結果を保存する
2. テストを書き直した後に、同じレーンを実行し、JUnit の結果を比較する
3. 期待: テストの数・題・合否が一致する。カバレッジの閾値を下回らない
4. 期待: その project で書式の検査を有効にし、lint が 0 件で通る

## 3. 発見とテストファースト（フェーズ 8）

sandbox の Issue を 2 件使い、クラウドのスレッドで w-quick を実行する。

| Issue | 期待 |
|---|---|
| 利用者が観測する振る舞いを変更する Issue | 計画の投稿の前に、Given/When/Then のシナリオの案と合意のカードが表示される。合意の前に計画が投稿されない。最初の commit がテストで、PR の Verified に失敗とパスの記録がある |
| 振る舞いを変更しない Issue | 発見のカードが表示されず、計画の Scenarios の節に省いた理由が記載される |

## 4. CUJ のテストと、再実行の選択（フェーズ 9〜10）

1. pecot-workflow の CUJ のテストを 1 本、`pnpm exec nx run pecot-workflow:test-cuj --all` で実行する
2. 期待: 子の `claude` への入力が When の step の doc string だけで、`tests/cuj/runs/` に記録が書き込まれる。手元のテストレポートで、Scenario の Given・When・Then の step が `allure-cucumberjs` の表示で並ぶ。
   記録の `read_files.files` に、manifest・すべての `SKILL.md`・呼ばれたスキルのファイルがある
3. 記録を commit した後、記録に無いファイル（別のプラグインの README など）だけを変更して `pnpm exec scenario-runs select --kind cuj --project pecot-workflow` を実行する
4. 期待: 選ばれたシナリオが 0 件になる
5. 記録の `read_files.files` にある `SKILL.md` を 1 行変更して、同じコマンドを実行する
6. 期待: そのシナリオが `changed` で選ばれる。変更を戻すと、0 件に戻る
7. `pnpm exec scenario-runs list --kind cuj` を実行する
8. 期待: 今有効な CUJ のテストが題・置き場所・最後の実行の合否とコミットと一緒に一覧になる（FR-020）
9. Scenario を 2 つ持つ `.feature` と、When の step に doc string の無い `.feature` を commit する
10. 期待: pre-commit が commit を中止させ、欠けた部分を表示する

## 5. eval（フェーズ 11）

1. `pnpm exec nx run pecot-workflow:test-eval` を実行する
2. 期待: ケースごとに 3 回の実行の通過率と、プラグインを読み込まない実行の通過率が記録される
3. もう一度実行する
4. 期待: 記録の `previous_pass_rate` に、1 回目の通過率が入る

## 6. リリース（フェーズ 12）

1. フェーズの PR を main にマージした後、`gh workflow run release.yml --ref main` で dry-run を起動する
2. 期待: job summary に、再実行する CUJ のテストと全件の eval が単位ごとに表示される。リリースは中止されない
3. `scenario-runs allure` の出力を、手元のテストレポートの作成に加える
4. 期待: CUJ のテストが Given・When・Then の step を持つテストとして、eval が通過率を結果の欄に持つテストとして、自動テストと並んで表示される
5. 期待: 各プラグインの tests に `manual/` が無く、`.claude/rules/release.md` に人が目視で確認する手順が無い
