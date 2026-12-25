Feature: eval の実行

  @req-eval-001
  Rule: eval は、固定のモデルとプラグイン有りの 1 通りで 3 回流し、閾値 1.0 で合否を決める

    @component
    Scenario: eval のコマンドは、固定のモデルと費用の上限を claude plugin eval に渡す
      Given @eval の Scenario が 1 つ選ばれる
      When 開発者が次のコマンドで w-pr の @eval を判定する
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- plugins/pecot-workflow/features/w-pr.feature:4
        """
      Then `claude plugin eval` の引数に `--model claude-sonnet-5-5` と `--judge-model claude-sonnet-5-5` がある
      And `claude plugin eval` の引数に `--ablation none`・`--runs 3`・`--threshold 1` がある
      And `claude plugin eval` の引数に `--max-cost-usd 5` がある

    @component
    Scenario: eval の記録に、プラグイン無しの通過率を書かない
      Given `claude plugin eval` が 3 回のうち 2 回の合格を返す
      When 開発者が次のコマンドで w-pr の @eval を判定する
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- plugins/pecot-workflow/features/w-pr.feature:4
        """
      Then 記録の結果が failed になる
      And 記録に `without_plugin_pass_rate` の欄が無い

  Rule: eval の一時ディレクトリは、`claude plugin eval` が書き込みを禁止するディレクトリの外に作成する

    @component
    Scenario: 子の TMPDIR をキャッシュのディレクトリの下に作成する
      Given 親の TMPDIR が `/tmp` で、`XDG_CACHE_HOME` が設定されていない
      When 開発者が次のコマンドで eval を実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- plugins/pecot-workflow/features/w-pr.feature:4
        """
      Then 子の環境変数の TMPDIR が `~/.cache/pecot/eval/` の下のディレクトリになる
      And 実行の後に、そのディレクトリが削除されている

    @component
    Scenario: `XDG_CACHE_HOME` が絶対パスなら、その下に子の TMPDIR を作成する
      Given `XDG_CACHE_HOME` に絶対パスの `/var/cache/dev` を設定している
      When 開発者が次のコマンドで eval を実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- plugins/pecot-workflow/features/w-pr.feature:4
        """
      Then 子の環境変数の TMPDIR が `/var/cache/dev/pecot/eval/` の下のディレクトリになる

    @component
    Scenario: キャッシュのディレクトリの下に `pecot/eval/` が無ければ、`pecot/eval/` を作成する
      Given キャッシュのディレクトリの下に `pecot/eval/` が無い
      When 開発者が次のコマンドで eval を実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- plugins/pecot-workflow/features/w-pr.feature:4
        """
      Then `pecot/eval/` が作成されている
      And `claude plugin eval` が起動される

    @component
    Scenario: `pecot/eval/` の下で、更新から 24 時間が経過した一時ディレクトリを削除する
      Given `pecot/eval/` の下に、24 時間より前に更新したディレクトリと、1 時間前に更新したディレクトリがある
      When 開発者が次のコマンドで eval を実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- plugins/pecot-workflow/features/w-pr.feature:4
        """
      Then 24 時間より前に更新したディレクトリが削除されている
      And 1 時間前に更新したディレクトリが残っている

  @req-eval-002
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
