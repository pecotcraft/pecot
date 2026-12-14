@component
Feature: 再実行の選択

  Rule: 再実行の選択は、記録の無い・読み込んだファイルの変わった @system のシナリオを、@eval のものも含めて選ぶ

    Scenario: スキルを書き換えると、そのスキルを読む @eval のシナリオだけが選ばれる
      Given @eval のシナリオ B の記録の後で、B が読み込んだ SKILL.md が変わった
      And @eval のシナリオ D の記録の後で、D が読み込んだファイルは変わっていない
      When 利用者が次のコマンドで再実行するシナリオを選ぶ
        """
        scenario-runs select --project pecot-workflow
        """
      Then B だけが、理由 `changed` で選ばれる

    Scenario: 記録の無い @eval のシナリオは、理由 no-record で選ぶ
      Given @eval のシナリオ E に、実行の記録が無い
      When 利用者が次のコマンドで再実行するシナリオを選ぶ
        """
        scenario-runs select --project pecot-workflow
        """
      Then E が、理由 `no-record` で選ばれる

  Rule: 全件の実行は、手で --all を指定したときだけ行う

    Scenario: --all を指定すると、ファイルの変わっていない @eval のシナリオも実行する
      Given pecot-workflow に、ファイルの変わっていない @eval のシナリオと、@eval の無いシナリオがある
      When 利用者が次のコマンドでシナリオを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-system -- --all
        """
      Then 2 つのシナリオが、それぞれ eval と 1 回の実行で判定される
