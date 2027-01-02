@system @eval
Feature: w-backlog

  複数の作業をまとめる Epic を起票するスキルです。まとまった機能の開発を、ボードの Backlog へ登録するときに使用します。

  @PW-SKILL-BACKLOG-001
  Rule: w-backlog は、利用者の依頼から Epic の題と本文を作成して返信に記載する。利用者が決定のカードで「起票する」を選ぶと、w-backlog はその題と本文で Epic を起票し、ボードの Backlog の列に配置する

    @PW-SKILL-BACKLOG-001-001
    Scenario: 起票の内容のカードで「起票する」を選ぶと、カードに示した題と本文で Epic を作り、Backlog に置く
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 作業ディレクトリに、リポジトリの clone がある
      And ボードの設定に、集約リポジトリがある
      And スレッドで、返信と決定のカードを使用できる
      And リポジトリに、Epic を作成できる
      And 利用者が、通知の履歴を CSV で書き出す Epic の起票を依頼した
      When 利用者が、提示された内容での起票を選ぶ
      Then 起票の内容の検査の後に、Epic が作成される
      And 作成された Epic の題と本文が、利用者が合意した内容と一致する
      And Epic のカードが、ボードの Backlog の列に配置される

  @PW-SKILL-BACKLOG-002
  Rule: w-active・w-backlog・w-breakdown は、必要な設定が設定ファイルに無いと、利用者に質問し、答えを設定ファイルに追加してから作業を続ける

  @PW-SKILL-BACKLOG-003
  Rule: w-backlog は、ほかの Issue の作業をしていないスレッドで Epic を起票すると、スレッドの名前を `#<起票した Epic の番号> <スレッドの作業の目的>` に変更する

  @PW-SKILL-BACKLOG-004
  Rule: w-backlog は、もしボードの欄の変更でカードの値が失われるなら、利用者の承認を得てから変更する

  @PW-SKILL-BACKLOG-005
  Rule: w-backlog は、もし `pecot-github-ops.yml` の実行が開始されないなら、合計 3 回まで起動する

  @PW-SKILL-BACKLOG-006
  Rule: w-backlog は、もし `pecot-github-ops.yml` の 3 回の実行がどれも開始されないなら、GitHub が実行を開始していないことを利用者に伝える

  @PW-SKILL-BACKLOG-007
  Rule: w-backlog は、pecot のテンプレートで Epic を作成すると、実装方法を含めずに、目的と利用者にとっての変化を本文に記載する

  @PW-SKILL-BACKLOG-008
  Rule: w-backlog は、Issue のリポジトリに使用するボードのカードだけを追加・変更する
