Feature: データ

  @req-scenario-runs-data-001
  Rule: 採点まで終わった eval は、合否にかかわらず、実行の記録を 1 つ追加する。記録には、実行したコミット・結果・評価で読み込まれたファイルを記載する。読み込まれたファイルを特定できないときは、不明と記載する

    @system-integration
    Scenario: eval を実行すると、記録に HEAD のコミットと、読み込まれたファイルの内容の SHA を記載する
      Given リポジトリの HEAD に、w-ready のスキルと、w-ready の eval のシナリオがある
      And `claude plugin eval` が、w-ready のスキルを読み込んで合格した実行の結果を返す
      When 開発者が次のコマンドで w-ready の eval を実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- plugins/pecot-workflow/features/w-ready.feature:7
        """
      Then `features/runs/w-ready/` に、記録のファイルが 1 つ追加される
      And 記録のコミットが、git の `rev-parse HEAD` の結果と一致する
      And 記録に、読み込まれたファイルとして w-ready の SKILL.md があり、SHA が HEAD の内容の SHA と一致する

    @system-integration
    Scenario: MCP ツールを呼び出した eval の記録に、MCP サーバの build の入力のファイルを記載する
      Given `claude plugin eval` が、pecot-workflow の MCP ツールを呼び出した実行の結果を返す
      When 開発者が次のコマンドで eval を実行し、読み込まれたファイルを求める
        """
        pnpm exec nx run pecot-workflow:test-features-eval
        """
      Then 読み込まれたファイルに `plugins/pecot-workflow/cli/package.json` がある
      And 読み込まれたファイルに、MCP サーバに同梱するライブラリの `libs/workflow-core/package.json` もある

    @component-integration
    Scenario: 評価したスキルが、プラグインのファイルを Bash で読み込むと、読み込まれたファイルを不明と記載する
      Given リポジトリの HEAD に、w-ready のスキルと、w-ready の eval のシナリオがある
      And `claude plugin eval` が、プラグインのファイルを Bash で読み込んだ実行の結果を返す
      When 開発者が次のコマンドで w-ready の eval を実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- plugins/pecot-workflow/features/w-ready.feature:7
        """
      Then `features/runs/w-ready/` に、記録のファイルが 1 つ追加される
      And 記録は、読み込まれたファイルを不明と記載している

    @component-integration
    Scenario: 不合格の eval も、結果を failed として記録する
      Given リポジトリの HEAD に、w-ready のスキルと、w-ready の eval のシナリオがある
      And `claude plugin eval` が、採点の通過の割合が 0.33 の実行の結果を返す
      When 開発者が次のコマンドで w-ready の eval を実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- plugins/pecot-workflow/features/w-ready.feature:7
        """
      Then `features/runs/w-ready/` に、記録のファイルが 1 つ追加される
      And 記録の結果は failed になっている

  @req-scenario-runs-data-002
  Rule: 評価で読み込まれたファイルにコミットしていない変更があれば、記録しない。記録のコミットから、評価したときのファイルの内容を取得できるようにするため

    @system-integration
    Scenario: スキルのファイルをコミットせずに変更していると、記録せずに、変更したファイルを表示する
      Given リポジトリの HEAD に、w-ready のスキルと、w-ready の eval のシナリオがある
      And `claude plugin eval` が、w-ready のスキルを読み込んで合格した実行の結果を返す
      And w-ready の SKILL.md を、コミットせずに変更している
      When 開発者が次のコマンドで w-ready の eval を実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- plugins/pecot-workflow/features/w-ready.feature:7
        """
      Then 記録のファイルは追加されない
      And エラーのメッセージに、`plugins/pecot-workflow/skills/w-ready/SKILL.md` がある

  @req-scenario-runs-data-003
  Rule: 採点まで終わらなかった eval は、不合格として記録せず、シナリオを失敗にして理由を表示する

    @component-integration
    Scenario: 費用の上限で出力が打ち切られた eval は、記録せずに失敗する
      Given リポジトリの HEAD に、w-ready のスキルと、w-ready の eval のシナリオがある
      And `claude plugin eval` が、途中で打ち切られた出力を返す
      When 開発者が次のコマンドで w-ready の eval を実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- plugins/pecot-workflow/features/w-ready.feature:7
        """
      Then 記録のファイルは追加されない
      And シナリオは失敗し、出力が打ち切られたことを表示する

    @component-integration
    Scenario: エラーで終わり、採点されなかった実行がある eval は、記録せずに失敗する
      Given リポジトリの HEAD に、w-ready のスキルと、w-ready の eval のシナリオがある
      And `claude plugin eval` が、エラーで終わり、採点されなかった実行を含む結果を返す
      When 開発者が次のコマンドで w-ready の eval を実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- plugins/pecot-workflow/features/w-ready.feature:7
        """
      Then 記録のファイルは追加されない
      And シナリオは失敗し、採点されなかった実行のエラーを表示する

  @req-scenario-runs-data-004
  Rule: 同じブランチで前に追加した記録は、次の記録を追加するときに削除する。main にある記録は削除しない

    @system-integration
    Scenario: 同じブランチで eval を 2 度実行すると、1 度目の記録を削除する
      Given main に、w-ready の eval の記録が 1 つある
      And main から分岐したブランチで、w-ready の eval を 1 度実行して、記録を追加している
      When 開発者が次のコマンドで w-ready の eval を再実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- --rerun
        """
      Then `features/runs/w-ready/` の記録は、main の記録と、2 度目の記録の 2 つになる

  @req-scenario-runs-data-005
  Rule: 同じ Scenario の eval を実行した複数のブランチは、実行の記録をコンフリクトせずにマージできる

    @system-integration
    Scenario: 同じ Scenario の eval を実行した 2 つのブランチは、記録がコンフリクトせずにマージできる
      Given main から作成した 2 つのブランチが、どちらも w-pr のスキルを変更し、w-pr の @eval の記録を commit している
      And 1 つ目のブランチが main にマージされている
      When 開発者が 2 つ目のブランチで次のコマンドを実行する
        """
        git merge origin/main
        """
      Then `features/runs/` の下のファイルはコンフリクトしない
