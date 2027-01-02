@system @eval
Feature: w-issueize

  実装計画のフェーズごとに、Issue を作成するスキルです。Epic の実装計画が完成した後に使用します。

  @PW-SKILL-ISSUEIZE-001
  Rule: w-issueize は、tasks.md に記載された実装計画のフェーズごとに、サブタスクの Issue を親 Epic の下に作成する。利用者が GitHub のテンプレートの使用を指定しないとき、各 Issue の本文にそのフェーズのタスクを記載する。各 Issue のボードの列は、tasks.md の前提に従って Ready か Blocked に設定する

    @PW-SKILL-ISSUEIZE-001-001
    Scenario: tasks.md と Epic を指定して実行すると、フェーズごとにそのフェーズのタスクだけを記載した Issue を作成し、前提とボードの列を tasks.md のとおりに設定する
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 作業ディレクトリに、リポジトリの clone がある
      And リポジトリに、3 つのフェーズの実装計画がある
      And 実装計画で、フェーズ 2 の前提がフェーズ 1 になっている
      And 実装計画で、フェーズ 3 がフェーズ 2 のマージを待っている
      When 利用者が、実装計画のフェーズの Issue の作成を依頼する
      Then フェーズ 1 の Issue に、フェーズ 1 のタスクだけが記載される
      And フェーズ 2 の Issue に、フェーズ 2 のタスクだけが記載される
      And フェーズ 3 の Issue に、フェーズ 3 のタスクと、フェーズ 2 のマージを待つことが記載される
      And フェーズ 2 の Issue の前提に、フェーズ 1 の Issue が設定される
      And フェーズ 1 の Issue が Ready の列に、フェーズ 3 の Issue が Blocked の列に配置される
      And 起票の内容の検査の後に、Issue が作成される

  @PW-SKILL-ISSUEIZE-002
  Rule: w-issueize は、Epic の既存のサブタスクの Tasks にタスクがすべて記載されているフェーズの Issue を作成しない。tasks.md でそのフェーズを前提とするフェーズの Issue には、既存のサブタスクを前提として設定する

  @PW-SKILL-ISSUEIZE-003
  Rule: tasks.md に前提の 4 列の表が無いとき、w-issueize は `Phase Dependencies` などの節の文からフェーズの前提を読み取る。読み取った前提の種類をすべてスタック可にして、Issue を作成する

  @PW-SKILL-ISSUEIZE-004
  Rule: w-issueize は、pecot のテンプレートでフェーズの Issue を作成すると、フェーズの目的と、完了を判定する条件を本文に記載する

  @PW-SKILL-ISSUEIZE-005
  Rule: w-issueize は、Issue のリポジトリに使用するボードのカードだけを追加・変更する
