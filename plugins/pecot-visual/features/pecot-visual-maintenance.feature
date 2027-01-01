Feature: 保守

  @req-pecot-visual-maintenance-001
  Rule: Slidev 用の ESLint plugin のビルドと lint は、開発者に実行されると、text-rules もビルドする

    @component-integration @scenario-pecot-visual-maintenance-001
    Scenario: text-rules のビルドの前に ESLint plugin をビルドすると、text-rules と ESLint plugin の両方をビルドする
        Given 開発者のリポジトリに、text-rules のビルドの結果が無い
        When 開発者が、Slidev 用の ESLint plugin をビルドする
        Then text-rules のビルドの結果が作成される
        And ESLint plugin のビルドの結果が作成される
        And ビルドが正常に終了する

    @component-integration @scenario-pecot-visual-maintenance-002
    Scenario: text-rules のビルドの前に lint を実行すると、text-rules をビルドしてから lint の結果を表示する
        Given 開発者のリポジトリに、text-rules のビルドの結果が無い
        When 開発者が、Slidev 用の ESLint plugin の lint を実行する
        Then text-rules のビルドの結果が作成される
        And lint の結果が表示される
