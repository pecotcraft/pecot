# Research: 振る舞いをテストだけで記述し、利用者と合意したシナリオのテストから実装する

**Spec**: [spec.md](./spec.md) | **Date**: 2026-12-07

この文書は plan の Technical Context の未決を、調査と利用者の選択で決めた結果を記録する。

## R1. シナリオの書式

- **Decision**: テストの題と step の書式にする。テストの題（`it`・`def test_`・`@test`）は今の規約のまま 1 文で書き、本体を「前提」「操作」「結果」の 3 つの Allure の step に分ける。step の名前の先頭に `Given:`・`When:`・`Then:` を付け、テストレポートでも 3 つを区別して表示する。2026-12-07 に利用者がカードで選択した
  - テストを前提・操作・結果に分けること自体は、Arrange/Act/Assert や Four-Phase Test と同じ一般的な構造で、Spock は `given:`・`when:`・`then:` のブロックを言語の機能として持つ。一方、Allure の step の名前の先頭の目印で 3 つを表す形は、Allure の公式の文書に無いこのリポ独自の決まりにする。Allure が公式に Given/When/Then を表示するのは、Cucumber.js や Behave などの Gherkin の道具とつないだときだけになる
  - Spock と違い、1 つのテストに When と Then の組を複数配置せず、テストを分割する
- **Rationale**: 既存のテストは vitest が約 8,000 件、pytest が約 1,200 件、bats が約 320 件あり、すべてを書き直す（clarify の決定）。3 つのテストの道具に同じ形で適用でき、依存を追加しない。テストレポート（Allure Report）は step を入れ子で表示するので、表示の仕組みを新しく作らずに済む
- **Alternatives considered**:
  - Gherkin のファイルとステップ定義。vitest は `@amiceli/vitest-cucumber`（シナリオを `describe`、各ステップを `test` に対応させる）か `quickpickle`（Vite のプラグインで `.feature` を実行する）、pytest は `pytest-bdd` で実行できる。bats には対応する道具が無い。各ステップが別のテストになる道具では、1 つのシナリオがテストレポートで複数のテストに分かれる。利用者が選ばなかった
  - CUJ のテストと eval だけ Gherkin にする案。書式が 2 つになり、規約と lint も 2 つ要る。利用者が選ばなかった

## R2. 書式の強制

- **Decision**: commit の前の検証で、シナリオのテストの本体に Given・When・Then の step が 1 つ以上ずつ、この順序で存在することを確かめる
  - vitest: `libs/interface-spec/src/eslint/` に ESLint の規則を追加する。今の `test-title/table-key` と同じ置き場所で、各 project の `eslint.config.js` が読み込む
  - pytest: `.githooks/pre-commit/check-pytest-titles.py` と同じ形の検査を追加する
  - bats: `.githooks/pre-commit/check-bats-explains.py` と同じ形の検査を追加する
- **Rationale**: 規約（`.claude/rules/test-conventions.md`）の題と説明は、今も lint と hook が抜けを検出し、commit を中止させている。同じ置き場所に揃えると、規約の正と検査が 1 か所ずつになる
- **Alternatives considered**: テストの実行の中で検査する案。テストを実行しないと書式の抜けに気づけず、commit の前に中止させられない

## R3. Given/When/Then の補助

- **Decision**: 今の `step`・`stepSync`（`libs/interface-spec/src/vitest/step.ts`）の隣に、`givenStep`・`whenStep`・`thenStep` と、同期の `givenStepSync`・`whenStepSync`・`thenStepSync` を追加する。中身は名前の先頭に `Given: ` などを付けて `step` を呼ぶだけにする。pytest は `allure.step` を同じ形で包む `given_step`・`when_step`・`then_step` を `.githooks/scripts/test_report/pytest/scenario.py` に置き、2 つの conftest が読み込む。bats は `pecot-bats` のライブラリに `given_step`・`when_step`・`then_step` を追加し、`.githooks/scripts/test_report/bats/` の formatter が step の目印を読む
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

- **Rationale**: `claude plugin eval` は、eval のケースをプラグインのディレクトリの下に求める（`--eval-dir` はプラグインの下のディレクトリ名）。`--eval-dir tests/evals` のように入れ子のパスを渡せることを、2026-12-07 に `claude plugin eval init --bare` で確認した。CUJ のテストも同じ場所にすると、`tests/interface/` と同じ project ごとの形になる
- **Alternatives considered**: 新しい libs の project に CUJ のテストをまとめる案と、`.githooks/tests/cuj/` にまとめる案。利用者が選ばなかった

## R5. CUJ のテストの実行の仕方

- **Decision**: CUJ のテストは vitest のテストとして記述し、nx の新しいターゲット `test-cuj` で実行する。テストは、作業ツリーのプラグインを `.pecot/work/` に写したディレクトリを `--plugin-dir` に渡して子の `claude -p` を起動し、`--output-format stream-json` の出力と、検証用のリポとボードの状態で Then を確かめる。写し方は `plugins/pecot-workflow/skills/w-help/references/cuj-run.md` の手順に従う
  - 子のセッションに入力するのは、CUJ のテストの When に記述した依頼の文だけにする。実装者の計画や会話は入力しない（FR-018）
  - `test-cuj` は CI のレーンにしない。`.githooks/ci/list-test-lanes.sh` の対象から外し、`test` の全量実行の起点にも含めない
- **Rationale**: 1 本に数分を要し、モデルの利用料が発生する（spec の Assumptions）。vitest で記述すると、R1 の書式と R2 の lint がそのまま CUJ のテストにも適用される
- **Alternatives considered**: CUJ の手順を Markdown に記述し、エージェントが読んで実行する案。合否の判定がエージェントの判断になり、FR-018 の独立性を確保できない

## R6. eval の実行の仕方

- **Decision**: `claude plugin eval <プラグインの写し> --eval-dir <tests/evals> --runs 3 --json <出力>` で実行する。ケースは `prompt.md` と `graders/*.md`（`claude plugin eval init` の形）で記述し、前提は prompt の frontmatter と scaffold、操作は prompt の本文、結果は graders に対応させる。プラグインを外した実行との差（ablation の `with-without`）は既定のまま出力させる
  - nx の新しいターゲット `test-eval` で実行し、CI のレーンにしない
  - 通過率の閾値は `--threshold` で指定し、値はケースごとに plan の後の実装で決める
- **Rationale**: 憲章の原則 IV と FR-026 に従い、Claude Code の公式の手段と形式をそのまま使う。`--runs` の既定は 3 回で、FR-023 の複数回の実行を満たす
- **Alternatives considered**: CUJ のテストと同じく vitest から子の `claude -p` を複数回起動して採点する案。公式の手段がある部分を独自に作ることになり、原則 IV の「独自の項目を作らない」に反する

## R7. 実行の記録の保存先と形式

- **Decision**: 実行の記録は JSON のファイルとしてリポに commit する。置き場所は CUJ のテストと eval のケースの隣の `runs/` とし、シナリオ 1 本につき 1 ファイルにする。記録には、合否・実行したコミット・実行した日時・読み込まれたファイルのパスと blob の SHA・eval では通過率を含める
  - 読み込まれたファイルは、子のセッションの stream-json の tool の呼び出し（`Read`・`Skill`・MCP のツール）から求める。MCP のツールを呼んだときは、そのサーバの `cli/src/` 全体を読み込まれたファイルとして扱う。プラグインの manifest とすべての `SKILL.md` は、起動のときに読み込まれるので常に含める
  - eval では、`--json` の出力の各実行の記録から同じ方法で求める。読み込まれたファイルを求められないときは、読み込まれたファイルを空にして記録し、FR-029 に従い毎回再実行の対象にする
- **Rationale**: 記録の作成は、クラウドのスレッドと開発者の端末で行う。どちらもブランチの push と PR はできるが、テストレポートの履歴の S3（Environment `test-report-history` の AWS のロール）には書き込めない。リポに commit すると、PR で記録をレビューでき、リリース版のテストレポートがタグのコミットから記録を取得できる
- **Alternatives considered**: S3 の `test-report-history` のバケットに保存する案。Actions の Environment からしか書き込めず、CUJ の書き込み先の検証用の鍵は `pecotcraft/pecot-sandbox` だけにある（`.claude/rules/github-apps.md`）ので、Actions で CUJ を実行できない

## R8. 再実行の選択

- **Decision**: 記録の各ファイルの blob の SHA と、今のコミットの blob の SHA を比較し、1 つでも違うか、記録が無いシナリオのテストを選ぶ。eval は、clarify の決定に従い、リリースの前にはファイルの比較に関わらず全件を選ぶ
- **Rationale**: コミットの差分でなく blob の SHA で比較すると、記録の後に変更して元に戻したファイルを再実行の対象にしない
- **Alternatives considered**: 前回の実行のコミットからの `git diff` で選ぶ案。記録の後に入って戻った変更も対象になる

## R9. 手動テストの記録とテストレポートへの表示

- **Decision**: 手動の試験項目は、各プラグインの tests の下の `manual/` に、Given・When・Then と合格の基準を記述した Markdown で記述する。合否・確認した人・エビデンスは、同じ置き場所の `runs/` に、リリースの前の commit として記録する。リリース版のテストレポートを作成するとき、`runs/` の記録を Allure の結果のファイル（`*-result.json` と添付）に変換し、自動のテストと並べて表示する
  - エビデンスはスクリーンショットの画像にする。v-evidence の xlsx は、テストレポートで画像として表示できないので使わない
  - リリースの開始の前に、前回のリリースのタグの後の記録が無い手動の試験項目を、release.yml の dry-run の出力に表示する（FR-033）
- **Rationale**: clarify で、記録先を公開サイトのリリース版のテストレポートに決めた。リリース版のテストレポートはタグのコミットから作成されるので（specs/030-allure-test-report）、記録をリポに commit すると、作成の仕組みを変えずに記録を取得できる
- **Alternatives considered**: v-evidence の xlsx を添付する案。テストレポートでは添付のファイルとしてしか表示されず、合否の画面で画像を読めない

## R10. 発見とテストファーストの手順の配布

- **Decision**: 配布物の変更は次に限る（clarify の決定、FR-034）
  - w-active と w-quick: 計画のドラフトの前に「発見」の Step を追加する。シナリオの案を返信に記載し、合意の決定のカードを表示する。実装の Step で、最初の commit をシナリオのテストにし、失敗の記録を残す
  - 計画のテンプレート（`plugins/pecot-workflow/cli/templates/comment/plan.md`）: CUJ の節を「シナリオ」の節に変更する。シナリオごとに Given/When/Then、テストの種類、記述するテストのファイルを記載する。CUJ は種類の 1 つになる
  - PR のテンプレート（`plugins/pecot-workflow/cli/templates/pr/create.md`）: Verified に、シナリオのテストの失敗の記録とパスの記録を記載する欄を追加する
  - `plan-clarify.md` と `cuj-run.md`: 発見の手順を追加し、CUJ の種類のシナリオを実行する手順に変更する
- **Rationale**: 利用者のリポには CUJ のテストの仕組み（R5）が無い。テンプレートは、CUJ を「シナリオの種類」とし、記述するテストを利用者のリポのテストのファイルで記載する形にすると、仕組みの有無に関わらず同じ手順で使える
- **Alternatives considered**: テンプレートに、CUJ のテストの仕組みがあるリポと無いリポの 2 通りを記載する案。スキルに環境の差による分岐を記載しない、という利用者の方針（2026-11-30）に反する

## R11. 新しい nx project

- **Decision**: CUJ のテストの実行の補助・実行の記録・再実行の選択・手動テストの記録の変換を、新しいライブラリ `libs/scenario-runs` にまとめる。Given/When/Then の補助と lint の規則は、今のテストの補助がある `libs/interface-spec` に追加する
- **Rationale**: 憲章の原則 I に従い、機能はライブラリとして作成する。新しい nx project は 1 つで、原則 VII の上限（3 つ）に収まる。ルート直下のディレクトリは増えない（`.claude/rules/repo-root-layout.md`）
- **Alternatives considered**: すべてを `libs/interface-spec` に追加する案。interface-spec の役割（インタフェース定義書の形式と検証）から外れる
