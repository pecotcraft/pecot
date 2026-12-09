# Research: 振る舞いをテストだけで記述し、利用者と合意したシナリオを記述したテストから実装する

**Spec**: [spec.md](./spec.md) | **Date**: 2026-12-07

この文書は plan の Technical Context の未決を、調査と利用者の選択で決めた結果を記録する。

## R1. シナリオの書式

- **Decision**: テストの範囲で書式を分ける。2026-12-07 に利用者が「一般的な使い分け」を選んだ（最初のカードの「題と step」を見直した）
  - CUJ のテスト（利用者の操作から観測結果までの受け入れの範囲）は、Gherkin の `.feature` のファイルに記述し、Cucumber.js のステップ定義で実行する。Allure には公式の連携 `allure-cucumberjs` で結果を渡し、Given・When・Then をテストレポートに表示する
  - ほかのテスト（vitest・pytest・bats）は、テストの題を今の規約のまま 1 文で書き、本体を Given・When・Then の 3 つの Allure の step に分ける。step の名前の先頭に `Given:`・`When:`・`Then:` を付ける
  - テストを前提・操作・結果に分ける構造は、Arrange/Act/Assert や Four-Phase Test と同じ一般的な構造で、Spock は `given:`・`when:`・`then:` のブロックを言語の機能として持つ。一方、Allure の step の名前の先頭の目印で 3 つを表す形は、Allure の公式の文書に無いこのリポ独自の決まりにする
  - Spock と違い、1 つのテストに When と Then の組を複数配置せず、テストを分割する
- **Rationale**: 受け入れの範囲を Gherkin で記述し、単体の範囲を Arrange/Act/Assert の形で記述する使い分けが一般的である。CUJ のテストは Allure が公式に Given/When/Then を表示する経路（Gherkin の道具との連携）に揃う。
  単体の範囲の約 9,600 件は、1 件ごとに `.feature` とステップ定義の 2 か所に分けると記述が倍になり、bats（約 320 件）には Gherkin の道具が無いので、3 つの道具に共通の step の形にする
- **Alternatives considered**:
  - すべてのテストを Gherkin にする案。vitest は `@amiceli/vitest-cucumber`（シナリオを `describe`、各ステップを `test` に対応させる）か `quickpickle`（Vite のプラグインで `.feature` を実行する）、pytest は `pytest-bdd` で実行できる。bats には対応する道具が無い。
    `@amiceli/vitest-cucumber` は各ステップを別のテストにするので、1 つのシナリオがテストレポートで複数のテストに分かれる。`quickpickle` のテストレポートでの表示は確かめていない。利用者が選ばなかった
  - すべてのテストを題と step にする案。最初のカードで選ばれたが、CUJ のテストが Allure の公式の表示から外れるので、利用者が見直した
  - CUJ のテストを vitest の `quickpickle` や `@amiceli/vitest-cucumber` で実行する案。CUJ のテストは単体のテストと別のターゲットで実行するので、vitest に載せる利点が無い。Cucumber.js は Cucumber の公式の実装で、Allure の公式の連携がある

## R2. 書式の強制

- **Decision**: commit の前の検証で、テストの本体に Given・When・Then の step が 1 つ以上ずつ、この順序で存在することを確かめる
  - vitest: `libs/interface-spec/src/eslint/` に ESLint の規則を追加する。今の `test-title/table-key` と同じ置き場所で、各 project の `eslint.config.js` が読み込む
  - pytest: `.githooks/pre-commit/check-pytest-titles.py` と同じ形の検査を追加する
  - bats: `.githooks/pre-commit/check-bats-explains.py` と同じ形の検査を追加する
  - CUJ のテストの `.feature`: Cucumber の公式のパーサ `@cucumber/gherkin` で読み、1 つのファイルに Scenario が 1 つで、Given・When・Then の step が 1 つ以上ずつこの順序にあることを確かめる hook を追加する。`And`・`But` は直前の種類として数える
- **Rationale**: 規約（`.claude/rules/test-conventions.md`）の題と説明は、今も lint と hook が抜けを検出し、commit を中止させている。同じ置き場所に揃えると、規約の正と検査が 1 か所ずつになる
- **Alternatives considered**: テストの実行の中で検査する案。テストを実行しないと書式の抜けに気づけず、commit の前に中止させられない

## R3. Given/When/Then の補助

- **Decision**: 今の `step`・`stepSync`（`libs/interface-spec/src/vitest/step.ts`）の隣に、`givenStep`・`whenStep`・`thenStep` と、同期の `givenStepSync`・`whenStepSync`・`thenStepSync` を追加する。
  中身は名前の先頭に `Given:` などの目印を付けて `step` を呼ぶだけにする。
  pytest は `allure.step` を同じ形で包む `given_step`・`when_step`・`then_step` を `.githooks/scripts/test_report/pytest/scenario.py` に置く。
  置き場は、githooks では `run.sh` の `PYTHONPATH`、interface-spec の docs では `pyproject.toml` の pytest の `pythonpath` に加える。
  bats は `pecot-bats` のライブラリに `given_step`・`when_step`・`then_step` を追加し、`.githooks/scripts/test_report/bats/` の formatter が step の目印を読む
  - 名前を `then` にしない。ES のモジュールが `then` を export すると、動的な import の結果が thenable として扱われる。bash では `then` が予約語で、関数の名前にできない
  - pytest の補助の置き場所は bats の `pecot-bats` と同じく、テストレポートの共通の仕組みの下にする。`.githooks/tests` と `libs/interface-spec/docs/tests` の 2 つの project が使う
- **Rationale**: 憲章の原則 VIII（抽象化しない）に従い、Allure の step をそのまま使う。補助は名前の形をそろえるためだけに配置する
- **Alternatives considered**: `allure.step` を直接呼び出し、名前の先頭の目印を規約だけで決める案。lint で目印の打ち間違いを検出できない

## R4. CUJ のテストと eval の置き場所

- **Decision**: 各プラグインの既存の tests の下に配置する。2026-12-07 に利用者がカードで選択した

  | プラグイン | CUJ のテスト | eval のケース |
  |---|---|---|
  | pecot-workflow | `plugins/pecot-workflow/cli/tests/cuj/` | `plugins/pecot-workflow/cli/tests/evals/` |
  | pecot-visual | `plugins/pecot-visual/cli/tests/cuj/` | `plugins/pecot-visual/cli/tests/evals/` |
  | pecot-tools | `plugins/pecot-tools/cli/tests/cuj/` | `plugins/pecot-tools/cli/tests/evals/` |
  | pecot-coordinator | `plugins/pecot-coordinator/tests/cuj/` | `plugins/pecot-coordinator/tests/evals/` |

- **Rationale**: `claude plugin eval` は、eval のケースをプラグインのディレクトリの下に求める（`--eval-dir` はプラグインの下のディレクトリ名）。`--eval-dir tests/evals` のように入れ子のパスを渡せることを、2026-12-07 に `claude plugin eval init --bare` で確認した。
  CUJ のテストも同じ場所にすると、`tests/interface/` と同じ project ごとの形になる
- **Alternatives considered**: 新しい libs の project に CUJ のテストをまとめる案と、`.githooks/tests/cuj/` にまとめる案。利用者が選ばなかった

## R5. CUJ のテストの実行の仕方

- **Decision**: CUJ のテストは `.feature` に記述し、nx の新しいターゲット `test-cuj` で Cucumber.js（`@cucumber/cucumber`）を実行する。ステップ定義は TypeScript で記述し、Cucumber.js の公式の手順どおり `tsx` の ESM の登録を `import` の先頭に置いて読み込む。
  結果は `allure-cucumberjs/reporter` の formatter で Allure に渡す
  - ステップ定義は、作業ツリーのプラグインを pecot のリポの外の `~/.cache/pecot/scenario-runs/<実行の ID>/` に写したディレクトリを `--plugin-dir` に渡して、
    同じディレクトリの下の空の作業ディレクトリで子の `claude -p` を起動し、`--output-format stream-json` の出力と、検証用のリポとボードの状態で Then を確かめる。
    写し方は `plugins/pecot-workflow/skills/w-help/references/cuj-run.md` の手順に従う
  - リポの外で起動するのは、Claude Code が作業ディレクトリの上のディレクトリの `CLAUDE.md` と `.claude/skills/` を読み込むため。子に pecot の開発の決まりを読み込ませない
  - 起点に入力するのは、When の step の doc string に記述した依頼の文かコマンドの行だけにする。実装者の計画や会話は入力しない（FR-018）
  - 子のセッションは数分を要するので、ステップ定義の timeout を `setDefaultTimeout` で既定の 5 秒から延ばす
  - `test-cuj` は CI のレーンにしない。`.githooks/lib/nx-lanes.sh` のレーンの名前の集め方と `.githooks/ci/list-test-lanes.sh` の対象から外し、`test` の全量実行の起点にも含めない
- **Rationale**: 1 本に数分を要し、モデルの利用料が発生する（spec の Assumptions）。R1 のとおり、CUJ のテストは Cucumber の公式の実装と Allure の公式の連携で実行し、独自の表示の仕組みを作らない
- **Alternatives considered**: CUJ の手順を Markdown に記述し、エージェントが読んで実行する案。合否の判定がエージェントの判断になり、FR-018 の独立性を確保できない

## R6. eval の実行の仕方

- **Decision**: `claude plugin eval <プラグインの写し> --eval-dir <tests/evals> --runs 3 --json <出力>` で実行する。
  ケースは `prompt.md` と `graders/*.md`（`claude plugin eval init` の形）で記述し、前提は prompt の frontmatter と scaffold、操作は prompt の本文、結果は graders に対応させる。プラグインを外した実行との差（ablation の `with-without`）は既定のまま出力させる
  - nx の新しいターゲット `test-eval` で実行し、CI のレーンにしない
  - 通過率の閾値は `--threshold` で指定し、値はケースごとに plan の後の実装で決める
- **Rationale**: 憲章の原則 IV と FR-026 に従い、Claude Code の公式の手段と形式をそのまま使う。`--runs` の既定は 3 回で、FR-023 の複数回の実行を満たす
- **Alternatives considered**: CUJ のテストと同じく vitest から子の `claude -p` を複数回起動して採点する案。公式の手段がある部分を独自に作ることになり、原則 IV の「独自の項目を作らない」に反する
- **Decision と仕様の違い**（#1098、Claude Code 2.1.340）
  - `--mocks` というオプションは無い。`<eval-dir>/mocks/<サーバ>/<ツール>.md` とケースの下の `mocks/` に、応答のファイルを配置する。プラグインの `.mcp.json` に無いサーバの mocks も、`standalone` のサーバとして子のセッションに登録される
  - `prompt.md` の frontmatter の未知の鍵はエラーになるので、ケースごとの閾値を frontmatter に記載できない。`--threshold` は 1 回の実行に 1 つなので、閾値は `evals/thresholds.json` に記載し、`--case` で 1 件ずつ実行する
  - `--threshold` は `aggregates.score`（grader の通過の加重平均の、実行の平均）と比べる。記録の `pass_rate` には score を写す
  - プラグインを読み込む実行と読み込まない実行の 2 つを実行するときは、`arm: with-only` の grader・`Skill` の `tool_used`・プラグインのサーバの mocks だけを対象にする grader を採点しない。結果は表示だけに使われる
  - `cases[].runsPerCase` は `--runs` を反映しない。記録の `runs` には、プラグインを読み込む実行の数を記録する
  - 子のセッションの trace は、`--keep-temp` を指定したときだけ `tracePath` に残る
  - Bash を許可するには、OS のサンドボックス（Linux では bubblewrap と socat）が要る

## R7. 実行の記録の保存先と形式

- **Decision**: 実行の記録は JSON のファイルとしてリポに commit する。置き場所は CUJ のテストと eval のケースの隣の `runs/` とし、シナリオ 1 本につき 1 ファイルにする。記録には、合否・実行したコミット・実行した日時・読み込まれたファイルのパスと blob の SHA・eval では通過率を含める
  - 読み込まれたファイルは、子のセッションの stream-json の tool の呼び出し（`Read`・`Skill`・MCP のツール）から求める。MCP のツールを呼んだときは、そのサーバを持つ nx project の build の入力（`nx show target inputs` の `files`）と `cli/templates/` を読み込まれたファイルとして扱う。
    プラグインの manifest・すべての `SKILL.md`・`hooks/`・`agents/`・`.mcp.json` は、起動のときに読み込まれるので常に含める
  - CUJ のテストの `.feature` と、共通と固有のステップ定義も常に含める。シナリオやステップ定義を書き換えたときに、再実行の対象に選ぶため
  - eval では、`--json` の出力の各実行の記録から同じ方法で求める。読み込まれたファイルを求められないときは、読み込まれたファイルを空にして記録し、FR-029 に従い毎回再実行の対象にする
- **Rationale**: 記録の作成は、クラウドのスレッドと開発者の端末で行う。どちらもブランチの push と PR はできるが、テストレポートの履歴の S3（Environment `test-report-history` の AWS のロール）には書き込めない。リポに commit すると、PR で記録をレビューでき、リリース版のテストレポートがタグのコミットから記録を取得できる
- **Alternatives considered**: S3 の `test-report-history` のバケットに保存する案。
  Actions の Environment からしか書き込めず、CUJ の書き込み先の検証用の鍵は `pecotcraft/pecot-sandbox` だけにある（`.claude/rules/github-apps.md`）ので、Actions で CUJ を実行できない

## R8. 再実行の選択

- **Decision**: 記録の各ファイルの blob の SHA と、今のコミットの blob の SHA を比較し、1 つでも違うか、記録が無いテストを選ぶ。eval は、clarify の決定に従い、リリースの前にはファイルの比較に関わらず全件を選ぶ
- **Rationale**: コミットの差分でなく blob の SHA で比較すると、記録の後に変更して元に戻したファイルを再実行の対象にしない
- **Alternatives considered**: 前回の実行のコミットからの `git diff` で選ぶ案。記録の後に入って戻った変更も対象になる

## R9. 発見とテストファーストの手順の配布

- **Decision**: 配布物の変更は次に限る（clarify の決定、FR-034）
  - w-active と w-quick: 計画のドラフトの前に「発見」の Step を追加する。シナリオの案を返信に記載し、合意の決定のカードを表示する。実装の Step で、最初の commit をテストにし、失敗の記録を残す
  - 計画のテンプレート（`plugins/pecot-workflow/cli/templates/comment/plan.md`）: 計画をシナリオから始まる形に変更する。Context の直後に Scenarios の節を置き、E2E の節を Verification の節に変える。
    シナリオごとに Given/When/Then、自動テスト（とその層）か eval か、記述するテストのファイルを記載する。CUJ は e2e の自動テストのシナリオとして記載する
  - PR のテンプレート（`plugins/pecot-workflow/cli/templates/pr/create.md`）: Verified に、テストの失敗の記録とパスの記録を記載する欄を追加する
  - `plan-clarify.md` と `cuj-run.md`: 発見の手順を追加し、CUJ を記述した自動テストを実行する手順に変更する
- **Rationale**: 利用者のリポには CUJ のテストの仕組み（R5）が無い。テンプレートは、CUJ を e2e の自動テストのシナリオとし、記述するテストを利用者のリポのテストのファイルで記載する形にすると、仕組みの有無に関わらず同じ手順で使える
- **Alternatives considered**: テンプレートに、CUJ のテストの仕組みがあるリポと無いリポの 2 通りを記載する案。スキルに環境の差による分岐を記載しない、という利用者の方針（2026-11-30）に反する

## R10. 新しい nx project

- **Decision**: CUJ のテストの実行の補助・実行の記録・再実行の選択・記録の Allure の結果への変換を、新しいライブラリ `libs/scenario-runs` にまとめる。Given/When/Then の補助と lint の規則は、今のテストの補助がある `libs/interface-spec` に追加する
- **Rationale**: 憲章の原則 I に従い、機能はライブラリとして作成する。新しい nx project は 1 つで、原則 VII の上限（3 つ）に収まる。ルート直下のディレクトリは増えない（`.claude/rules/repo-root-layout.md`）
- **Alternatives considered**: すべてを `libs/interface-spec` に追加する案。interface-spec の役割（インタフェース定義書の形式と検証）から外れる
