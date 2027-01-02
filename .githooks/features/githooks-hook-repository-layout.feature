Feature: リポジトリの構成の検査

  @GITHOOKS-HOOK-REPOSITORY_LAYOUT-001
  Rule: check-root-entries は、もしルートに `libs`・`packages`・`plugins`・`specs`・`tools` と `.` で始まるもの以外のディレクトリがあるなら、commit を中止する

    @system-integration @GITHOOKS-HOOK-REPOSITORY_LAYOUT-001-001
    Scenario: ルート直下に `.tools/` のディレクトリを追加すると、commit を中止しない
      Given 開発者が、ルート直下に `.tools/` のディレクトリを追加している
      When 開発者が commit する
      Then commit が作成される

    @system-integration @GITHOOKS-HOOK-REPOSITORY_LAYOUT-001-002
    Scenario: ルート直下に `packages/` のディレクトリを追加すると、commit を作成する
      Given 開発者が、ルート直下に `packages/` のディレクトリを追加している
      When 開発者が commit する
      Then commit が作成される

    @system-integration @GITHOOKS-HOOK-REPOSITORY_LAYOUT-001-003
    Scenario: ルート直下に `actions/` のディレクトリを追加すると、commit を中止する
      Given 開発者が、ルート直下に `actions/` のディレクトリを追加している
      When 開発者が commit する
      Then commit が中止される
      And 追加したディレクトリのパスが表示される

  @GITHOOKS-HOOK-REPOSITORY_LAYOUT-002
  Rule: check-project-layout は、もし project の中のディレクトリの規約に違反するファイルがあるなら、commit を中止する

    @system-integration @GITHOOKS-HOOK-REPOSITORY_LAYOUT-002-001
    Scenario: ci の project に `scripts` という名前のディレクトリを追加すると、commit を中止する
      Given 開発者が、ci の project に `scripts` という名前のディレクトリを追加している
      When 開発者が commit する
      Then commit が中止される
      And 「scripts・lib という名前のディレクトリは作れません」が表示される
      And 追加したディレクトリのパスが表示される

    @system-integration @GITHOOKS-HOOK-REPOSITORY_LAYOUT-002-002
    Scenario: Spec Kit の `.specify/` に `scripts` という名前のディレクトリを追加すると、commit を中止しない
      Given 開発者が、Spec Kit の `.specify/` に `scripts` という名前のディレクトリを追加している
      When 開発者が commit する
      Then commit が作成される

    @system-integration @GITHOOKS-HOOK-REPOSITORY_LAYOUT-002-003
    Scenario: `tools/link-check/` に `project.json` を追加すると、commit を作成する
      Given `tools/link-check/` に、`project.json` が追加されている
      When 開発者が、`project.json` を commit する
      Then commit が作成される

    @system-integration @GITHOOKS-HOOK-REPOSITORY_LAYOUT-002-004
    Scenario: `packages/link-check/` に `project.json` を追加すると、commit を作成する
      Given `packages/link-check/` に、`project.json` が追加されている
      When 開発者が、`project.json` を commit する
      Then commit が作成される

  @GITHOOKS-HOOK-REPOSITORY_LAYOUT-003
  Rule: check-forbidden-dirs は、ルート直下の `work/` と `tmp/` のファイルを含む commit を中止する。`git add -f` で追加したファイルも中止する

    @system-integration @GITHOOKS-HOOK-REPOSITORY_LAYOUT-003-001
    Scenario: `tmp/` のファイルを `git add -f` で追加すると、commit を中止する
      Given 開発者が、ルート直下の `tmp/` のファイルを `git add -f` で追加している
      When 開発者が commit する
      Then commit が中止される
      And 追加したファイルのパスが表示される

  @GITHOOKS-HOOK-REPOSITORY_LAYOUT-004
  Rule: check-misplaced-pecot は、リポジトリのルート以外に `.pecot/` のディレクトリがあると、commit を中止する。Git が追跡していないディレクトリも対象にする。Claude Code が作成した worktree のルートの `.pecot/` は中止しない。`.git`・`node_modules`・`.pnpm-store`・`.venv` の中は確認しない

    @system-integration @GITHOOKS-HOOK-REPOSITORY_LAYOUT-004-001
    Scenario: pecot-tools のディレクトリに、Git が追跡していない `.pecot/` があると、commit を中止する
      Given pecot-tools のディレクトリに、`.pecot/` がある
      And Git が、その `.pecot/` を追跡していない
      When 開発者が commit する
      Then commit が中止される
      And 「リポジトリルート以外に .pecot/ ディレクトリが残存しています」が表示される
      And その `.pecot/` のパスが表示される

    @system-integration @GITHOOKS-HOOK-REPOSITORY_LAYOUT-004-002
    Scenario: Claude Code が作成した worktree のルートに `.pecot/` があると、commit を中止しない
      Given Claude Code が作成した worktree のルートに、`.pecot/` がある
      When 開発者が、リポジトリのルートで commit する
      Then commit が作成される

  @GITHOOKS-HOOK-REPOSITORY_LAYOUT-005
  Rule: check-engines-node-drift は、リポジトリのすべての `package.json` の `engines.node` を、hook に定義した 1 つの値にする。脆弱性のある Node.js のバージョンで実行させないために確認する

    @system-integration @GITHOOKS-HOOK-REPOSITORY_LAYOUT-005-001
    Scenario: pecot-tools の `engines.node` が、hook に定義した値と異なる `>=24` だと、commit を中止する
      Given pecot-tools の `package.json` の `engines.node` が、`>=24` になっている
      When 開発者が commit する
      Then commit が中止される
      And すべての `package.json` で一致させる値が表示される
      And pecot-tools の値の `>=24` が表示される

    @system-integration @GITHOOKS-HOOK-REPOSITORY_LAYOUT-005-002
    Scenario: `engines.node` の無い `package.json` を追加すると、commit を中止する
      Given 開発者が、`engines.node` の無い `package.json` を追加している
      When 開発者が commit する
      Then commit が中止される
      And `engines.node` の無い `package.json` のパスが表示される

  @GITHOOKS-HOOK-REPOSITORY_LAYOUT-006
  Rule: check-entry-point-logic は、pecot-workflow の `hooks/` の直下のスクリプトに、次の 5 つ以外の記述があると、commit を中止する。5 つは、ライブラリの読み込み・変数の定義・スクリプトの呼び出し・終了コードの確認・終了

    @system @GITHOOKS-HOOK-REPOSITORY_LAYOUT-006-001
    Scenario: `hooks/` の直下のスクリプトに繰り返しの処理を追加すると、commit を中止する
      Given 開発者が、pecot-workflow の `hooks/` の直下のスクリプトに、繰り返しの処理を追加している
      When 開発者が commit する
      Then commit が中止される
      And 違反したスクリプトのパスが表示される
      And 追加した行が表示される

  @GITHOOKS-HOOK-REPOSITORY_LAYOUT-007
  Rule: check-tool-files は、もし 1 つのファイルに 2 つ以上のツールの定義があるなら、commit を中止する

    @system-integration @GITHOOKS-HOOK-REPOSITORY_LAYOUT-007-001
    Scenario: `slide_lint` を定義するファイルに `slide_fix` の定義を追加すると、commit を中止する
      Given pecot-visual に、`slide_lint` を定義するファイルがある
      And 開発者が、同じファイルに `slide_fix` の定義を追加している
      When 開発者が commit する
      Then commit が中止される
      And 「1 つのファイルに定義できるツールは 1 つです」が表示される
      And 違反したファイルのパスが表示される
      And そのファイルのツールの `slide_lint` と `slide_fix` が表示される

  @GITHOOKS-HOOK-REPOSITORY_LAYOUT-008
  Rule: check-tool-files は、もしテストにツールの件数と 1 以上の数値の比較があるなら、commit を中止する

    @system-integration @GITHOOKS-HOOK-REPOSITORY_LAYOUT-008-001
    Scenario: テストでツールの件数を 2 と比較すると、commit を中止する
      Given プラグインに、ツールの定義が 3 つある
      And 開発者が、ツールの件数を 2 と比較するテストを、プラグインに追加している
      When 開発者が commit する
      Then commit が中止される
      And 「ツールの件数は、定義から計算してください」が表示される
      And 違反した行の位置が表示される
      And 件数を比較する式が表示される

  @GITHOOKS-HOOK-REPOSITORY_LAYOUT-009
  Rule: check-tool-files は、もしテストの名前・説明・step・コメントにプラグインのツールの総数があるなら、commit を中止する

    @system-integration @GITHOOKS-HOOK-REPOSITORY_LAYOUT-009-001
    Scenario: ツールが 3 つあるプラグインのテストの名前に「3 個のツール」を記載すると、commit を中止する
      Given プラグインに、ツールの定義が 3 つある
      And 開発者が、「3 個のツールを返す」という名前のテストを、プラグインに追加している
      When 開発者が commit する
      Then commit が中止される
      And 「ツールの件数は、定義から計算してください」が表示される
      And 違反した行の位置が表示される
      And 「3 個のツール」が表示される

  @GITHOOKS-HOOK-REPOSITORY_LAYOUT-010
  Rule: nx-env-inputs は、もし nx の project が使用する環境変数が nx の `inputs` に宣言されていないなら、push を中止する

    @system-integration @GITHOOKS-HOOK-REPOSITORY_LAYOUT-010-001
    Scenario: `inputs` に宣言していない環境変数を使用する処理を追加すると、push を中止する
      Given ブランチで、環境変数 `PECOT_SAMPLE_FLAG` を使用する処理を pecot-tools に追加している
      And nx の `inputs` に、`PECOT_SAMPLE_FLAG` の宣言が無い
      And 免除の一覧に、`PECOT_SAMPLE_FLAG` が無い
      When 開発者が、ブランチを push する
      Then push が中止される
      And `PECOT_SAMPLE_FLAG` が表示される

    @system-integration @GITHOOKS-HOOK-REPOSITORY_LAYOUT-010-002
    Scenario: `inputs` に宣言していない環境変数を使用する処理を `packages/pecot-actions/` に追加すると、push を中止する
      Given ブランチで、環境変数 `PECOT_SAMPLE_FLAG` を使用する処理を `packages/pecot-actions/` に追加している
      And nx の `inputs` に、`PECOT_SAMPLE_FLAG` の宣言が無い
      And 免除の一覧に、`PECOT_SAMPLE_FLAG` が無い
      When 開発者が、ブランチを push する
      Then push が中止される
      And `PECOT_SAMPLE_FLAG` が表示される

  @GITHOOKS-HOOK-REPOSITORY_LAYOUT-012
  Rule: nx-env-inputs は、もし宣言されていない環境変数が理由とともに免除の一覧にあるなら、push を中止しない

    @system-integration @GITHOOKS-HOOK-REPOSITORY_LAYOUT-012-001
    Scenario: 免除の一覧に理由とともにある環境変数を使用する処理を追加すると、push を中止しない
      Given ブランチで、環境変数 `PECOT_SAMPLE_FLAG` を使用する処理を pecot-tools に追加している
      And nx の `inputs` に、`PECOT_SAMPLE_FLAG` の宣言が無い
      And 免除の一覧に、`PECOT_SAMPLE_FLAG` と、免除の理由がある
      When 開発者が、ブランチを push する
      Then push が完了する

  @GITHOOKS-HOOK-REPOSITORY_LAYOUT-011
  Rule: plugin-validate は、プラグインかマーケットプレイスの定義を変更する commit で定義を検証し、誤りを含む commit を中止する

    @system-integration @GITHOOKS-HOOK-REPOSITORY_LAYOUT-011-001
    Scenario: すべてのプラグインとマーケットプレイスの定義が正しいと、commit を作成する
      Given すべてのプラグインとマーケットプレイスの定義が正しい
      When 開発者が、プラグインのスキルを変更して commit する
      Then commit が作成される
      And 検証の失敗が 1 件も表示されない

    @system-integration @GITHOOKS-HOOK-REPOSITORY_LAYOUT-011-002
    Scenario: pecot-visual の SKILL.md の frontmatter が閉じていないと、pecot-visual の検証の結果だけを表示して commit を中止する
      Given pecot-visual の SKILL.md の frontmatter が閉じていない
      And ほかのプラグインとマーケットプレイスの定義は正しい
      When 開発者が、その SKILL.md を commit する
      Then commit が中止される
      And pecot-visual の検証の結果が表示される
      And pecot-workflow の検証の結果が表示されない

    @component-integration @GITHOOKS-HOOK-REPOSITORY_LAYOUT-011-003
    Scenario: 開発者の環境に Claude Code が無いと、検証を省略せずに commit を中止する
      Given 開発者の環境に、定義の検証に使用する Claude Code が無い
      When 開発者が、プラグインのスキルを変更して commit する
      Then commit が中止される
      And Claude Code の不足が表示される

    @system @GITHOOKS-HOOK-REPOSITORY_LAYOUT-011-004
    Scenario: pecot-workflow とマーケットプレイスの定義に誤りがあると、残りの対象も検証し、誤りのある 2 つの検証の結果だけを表示して commit を中止する
      Given pecot-workflow とマーケットプレイスの定義に、誤りがある
      And ほかの 3 つのプラグインの定義は正しい
      When 開発者が、プラグインのスキルを変更して commit する
      Then commit が中止される
      And 誤りのある 2 つの検証の結果だけが表示される
