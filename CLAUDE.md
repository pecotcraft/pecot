敬語を使ってください。

日本語の文書（設計書・手順書・README・コミットメッセージ・Issue と PR の本文とコメント・SKILL.md）を作成する前に、`japanese-writing` スキルを読んでください。

## リポジトリ構成

Claude Code 向けプラグインの monorepo（nx workspace）。1 ディレクトリ = 1 nx project。

| ディレクトリ | 役割 | nx project | テストスイート（target） |
|---|---|---|---|
| `plugins/pecot-workflow` | Issue/PR/リリース運用のワークフロー管理 | `pecot-workflow` | `test-mcp` / `test-hooks` / `test-skills` / `test-release` / `test-features` / `test-features-github` / `test-features-eval` / `eval-records` |
| `plugins/pecot-visual` | ビジュアル系スキル（Slidev / draw.io） | `pecot-visual` | `test-mcp` / `test-assets` / `test-hooks` / `test-release` / `test-skills` / `test-features` / `test-features-eval` / `eval-records` |
| `plugins/pecot-tools` | 許可リストで限定した awscli コマンドの MCP サーバ | `pecot-tools` | `test-mcp` / `test-release` / `test-features` / `test-features-aws` |
| `plugins/pecot-coordinator` | claude.ai のプロジェクトの coordinator が Issue を割り振るスキル | `pecot-coordinator` | `test-skills` / `test-features-eval` / `eval-records` |
| `libs/text-rules` | テキスト規則ライブラリ（pecot-visual への同梱と root フックが使う） | `text-rules` | `test-lib` / `test-features` |
| `libs/workflow-core` | pecot-workflow と Actions の処理が共有するコード（pecot-workflow への同梱が使う） | `workflow-core` | `test-lib` / `test-features` |
| `libs/actions` | 利用者のリポのワークフローが `uses:` で呼ぶ GitHub Actions の action のソース。AI と無関係に動く。build した `dist` と `action.yml`、pecot-actions のワークフローは、ルートの `actions/` に置く。action と pecot-actions のワークフローの `.feature` は `features/` に配置する | `pecot-actions` | `test-lib` / `test-features` / `test-features-github` |
| `libs/repo` | 開発ツール（`libs/repo/` の下の project と、`.githooks`・`.claude/skills`）の `.feature`（`features/`）。シナリオは、処理のある project の `test-features` が実行する。処理のコードは配置しない。配布しない | `repo` | なし |
| `libs/repo/ci` | CI・リリース・テストレポート・ドキュメントサイトの処理と、そのテスト。配布しない | `ci` | `test-nx-cache` / `test-nx-affected` / `test-lib` / `test-features` / `test-features-github` / `test-repo` |
| `libs/repo/docs-site` | ドキュメントサイト（Sphinx）と、サイトに掲載するインタフェース定義書の形式・検証、`.feature` の要件の収集（`interface-spec` コマンド）。配布しない | `docs-site` | `test-lib` / `test-features` |
| `libs/repo/ja-writing` | japanese-writing スキルの規則の textlint のプリセット。リポのルートの `.textlintrc.json` が有効にする。配布しない | `ja-writing` | `test-lib` / `test-features` |
| `libs/repo/living-docs` | テストの書式の ESLint の規則と、テストの結果を Allure に記録する vitest のレポーター・ヘルパー。配布しない | `living-docs` | `test-lib` / `test-features` |
| `libs/repo/nx-release` | nx release で project ごとに版を更新する処理（`VersionActions`）と、dependabot の PR の commit から version plan を生成する処理。配布しない | `nx-release` | `test-lib` / `test-features` |
| `libs/repo/scenario-runs` | シナリオ（.feature）の一覧と、`@eval` の Scenario の実行の記録・再実行の選択（`scenario-runs` コマンド）と、シナリオの共通の step 定義と、`@eval` の Scenario を claude plugin eval で判定する step 定義。配布しない | `scenario-runs` | `test-lib` / `test-features` |
| `.githooks` | commit と push のときに動く hook と、そのテスト | `githooks` | `test-hooks` / `test-features` |
| `.claude/skills` | このリポの開発だけで使用するスキル。要件の `.feature` は `libs/repo/features/` に配置する | なし | なし |

- テストの target の名前は `test-<分類>` にする。`test` だけの名前の target は作成しない
  - 分類は、次の 7 つにする。分類を増やすには、ユーザーの明示の同意が要る

    | 分類 | テストの対象 |
    |---|---|
    | `mcp` | プラグインの MCP サーバ |
    | `skills` | スキルの文書 |
    | `hooks` | hook |
    | `release` | npm に公開するスクリプト |
    | `features` | `.feature` のシナリオ。外の環境につなぐ target は、末尾につなぐ先の名前を追加する（`test-features-github`・`test-features-aws`・`test-features-eval`） |
    | `assets` | プラグインの `assets/` |
    | `lib` | `libs/` と `libs/repo/` の project の処理 |

  - 7 つの分類に入らない target は、ci の `test-nx-cache`・`test-nx-affected`・`test-repo` の 3 つだけにする。この 3 つは増やさない
    - `test-repo` の対象は、どの project にも属さない設定（ワークフロー・devcontainer・ルートの設定ファイル）
  - 名前は、`libs/repo/ci/tests/test_report_lanes.py` が project.json と比べる。分類を増やすときは、この表とテストの一覧を同じ変更で修正する
  - 名前に、テストレベル・テストの種類・テスト技法の言葉（`unit`・`system`・`e2e` など）を使わない
  - `eval-records` は、`@eval` の Scenario の実行の記録を Allure の結果にする target で、テストを実行しない
- CI と hook は、テストスイートの名前を列挙して `nx affected` で要求する。名前は、`.githooks/src/nx-lanes.sh` が project.json から集める
- lint は pecot-visual・pecot-workflow・nx-release が `lint-*` の target に分かれる。docs-site は `lint`・`lint-defs`、ほかは `lint` 1 つ
  - pecot-actions は `lint` に加えて `lint-dist`・`lint-workflows`・`lint-interface` を持つ
    - `lint-dist` は、commit した `actions/<処理>/dist` が、build し直したものと同じかを確かめる
    - `lint-workflows` は、pecot-workflow が利用者に配布する写しが、`actions/workflows/` のワークフローと同じかを確かめる
    - `lint-interface` は、`libs/actions/interface/generated.json` が、`action.yml` から作成し直したものと同じかを確かめる
- `docs-site` の `docs` は、定義書の HTML を作る target で、ci でも `nx affected` でも動かない。ドキュメントサイトを作る `pages-build.yml` だけが動かす

## プラグイン製品としての前提

- 成果物は配布物（各 `SKILL.md`・`plugins/pecot-workflow/cli/templates/`・CLI 検証）。利用環境のエージェントの挙動はこれだけで決まる
- Issue / PR 本文・コメントの品質問題は製品欠陥として配布成果物で直す。エージェントメモリ・心がけ・ローカル設定で直さない
- Issue / PR / コメント本文には、GitHub が UI で出す情報（Files changed・sub-issue・Development 欄）を書かず、読者の判断に使う情報だけ残す

## 標準に従う

- 仕組みに標準や公式の仕様（MCP・Claude Code のプラグイン・GitHub Actions など）があるなら、その形に従う。設計の前に、仕様の文と公式の参照実装を読む
- 標準とのズレは不適合として扱う。見つけたら、その場でユーザーに伝え、Issue にして直す。直す手間は、残す理由にならない
- 不適合を残せるのは、ユーザーが明示して承認したときだけ。計画に、残す項目と理由を書く
- テストの通過を、標準に合っていることの根拠にしない
- 決まりの正は `.specify/memory/constitution.md` の原則 IV

## テスト・lint

- 検証は PR ごとの CI（`ci.yml`）が担う。システム統合テストだけは、main へのマージの後に `system-integration.yml` が実行する。必須チェックは `ci-result`・`version-plan` と、`codeql.yml` の言語ごとの `analyze (<言語>)`
- ローカルのテスト環境では、変更箇所に絞ったテストと CI の失敗の再現だけを動かす。push 前にテストスイートの全量を動かさない
  - 絞り方は、vitest・pytest はファイル・ケース、bats は 1 ファイル
- CI の失敗の再現は ci-repro スキルに従う
- テスト環境のリポは `pecotcraft/pecot-sandbox`、ボードは `pecot sandbox`
  - GitHub に書き込むシステム統合テストは、CI の run が作成して終了後に削除する一時的なリポ（`pecotcraft/pecot-ci-tmp-*`）だけを使う。作成と削除は `libs/repo/ci/bin/sandbox-repo.sh`
  - 外へ書き込むシナリオは、テスト環境のリポとボードで実行する。このリポをテスト環境にしない
  - テスト環境へ書き込むときは、PR を 1 本作るだけのときも、`sandbox-check` スキルに従う
- 手元の検証は pre-commit と commit-msg が行い、変更したファイルだけを確かめる。project ごとの lint（`nx-affected-lint`）は CI の lint の job だけが実行する。hook の一覧は `.pre-commit-config.yaml`

## 作業ファイルの置き場所

- シナリオの evidence は、PR の Verified とコメントに中身を載せる。手元のパスを evidence として示さない。残し方は `plugins/pecot-workflow/skills/w-pr/SKILL.md` の Step 3
- 一時ファイル・スクラッチは `.pecot/work/<Issue番号>/` に置く。直下のディレクトリ名は Issue 番号の数字だけ。Issue の無い作業は先に起票する
  - エージェントが子の Claude Code を起動するために作成するディレクトリ（テスト環境の clone など）は、リポの外の `~/.cache/pecot/<用途>/` に作成する。リポの中に作成すると、子がこのリポの `CLAUDE.md` と `.claude/rules/` を読み込む
    - エージェントが作業中の worktree のルートで子を起動する確かめ（`agent-cli-check`）は対象外
    - worktree と一緒には削除されないので、ディレクトリを作成したスキルの片付けの手順で削除する
- `/tmp/` 直下は使わない（ユーザーの指定と、`find /tmp` などの調査は除く）。`.pecot/tmp/` は CLI / hooks 専用。ただし、`pecot-template://` の resource を写す作業ファイルは `.pecot/tmp/output/` に置く
- Claude Code が作る worktree（`.claude/worktrees/<name>`）の `.pecot/work` は、worktree と一緒に消える。消えるのはスクラッチだけで、evidence は PR にある

## リリース

- `main` の trunk-based。dry-run は、公式の MCP の `actions_run_trigger` で `release.yml` を起動する。案を確かめてから、dry-run の run の `head_sha` を `sha` に指定して本番を起動する。手元で `nx release` を打たない
- 手順とやり直しは `release` スキル（`.claude/skills/release/SKILL.md`）。エージェントが自分の判断で始めないよう `disable-model-invocation: true` にしているので、利用者が `/release` を打って始める

## 環境の既知事項

- `base/pecot` だけに `.pnpm-store/`（約 1.6 GB）ができるのは正常（bind mount で filesystem が分かれるため。gitignore 済み）
- 起動されたディレクトリの外の worktree を操作しない。base で起動されたら base でブランチ作業し、終わったら main に戻す
- リポで共有する開発環境の設定は、`settings.local.json`・`~/.claude` などのローカルの設定に頼らず、リポで管理するファイルに書く。`CLAUDE.local.md` は、開発者の端末の事情だけに使う
