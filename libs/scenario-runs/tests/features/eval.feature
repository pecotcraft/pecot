@component
Feature: eval の実行

  @req-005
  Rule: eval は、固定のモデルとプラグイン有りの 1 通りで 3 回流し、閾値 1.0 で合否を決める

    Scenario: eval のコマンドは、固定のモデルと費用の上限を claude plugin eval に渡す
      Given @eval の Scenario が 1 つ選ばれる
      When 開発者が次のコマンドで w-pr の @eval を判定する
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- plugins/pecot-workflow/cli/tests/features/w-pr.feature:4
        """
      Then `claude plugin eval` の引数に `--model claude-sonnet-5-5` と `--judge-model claude-sonnet-5-5` がある
      And `claude plugin eval` の引数に `--ablation none`・`--runs 3`・`--threshold 1` がある
      And `claude plugin eval` の引数に `--max-cost-usd 5` がある

    Scenario: eval の記録に、プラグイン無しの通過率を書かない
      Given `claude plugin eval` が 3 回のうち 2 回の合格を返す
      When 開発者が次のコマンドで w-pr の @eval を判定する
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- plugins/pecot-workflow/cli/tests/features/w-pr.feature:4
        """
      Then 記録の結果が failed になる
      And 記録に `without_plugin_pass_rate` の欄が無い
