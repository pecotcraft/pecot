@system @eval
Feature: w-pr

  PR を作成し、CI の失敗とレビューの指摘を修正するスキルです。実装が完了したときと、レビュー前の PR が必要なときに使用します。

  @PW-SKILL-PR-001
  Rule: w-pr は、作業のブランチの変更から題と本文を生成して PR を作成し、CI の成功の後にレビューの指摘に対応する

    @PW-SKILL-PR-001-001
    Scenario: PR を頼むと、Issue を閉じ、計画のシナリオごとに Green の出力を載せ、2 つの commit の変更を挙げた PR を作る
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 作業ディレクトリに、リポジトリの clone がある
      And Issue に、3 つのシナリオの計画がある
      And 作業ディレクトリに、シナリオのテストの失敗と成功の出力がある
      And 作業のブランチに、挨拶の出力の変更と README の変更の commit がある
      And リポジトリに、PR を作成できる
      And ボードの In Review の列に、カードを移動できる
      And PR の CI が、成功している
      And PR に、レビューの指摘が無い
      And PR が、CI の成功の後にマージされる
      When 利用者が、PR の作成を依頼する
      Then PR の本文に、マージで Issue をクローズする記載がある
      And PR の本文に、3 つのシナリオのテストの成功の出力が記載される
      And PR の本文に、挨拶の出力の変更と README の変更が記載される
      And PR の内容の検査の後に、PR が作成される
      And 利用者に、CI の成功か PR のマージが報告される
      And CI の成功の後に、レビューの指摘が確認される

  @PW-SKILL-PR-002
  Rule: w-active で計画のシナリオのテストがパスすると、w-pr は利用者の依頼を待たずに起動し、PR を作成する

  @PW-SKILL-PR-003
  Rule: w-pr は、利用者が GitHub のテンプレートの使用を指定しないとき、PR の本文の Verified に、計画の要件の種類・Rule・シナリオの見出しと Red・Green の出力を記載する

  @PW-SKILL-PR-004
  Rule: w-pr は、作業の Issue が Epic のとき、PR の本文に `Closes #<番号>` の行を記載しない

  @PW-SKILL-PR-005
  Rule: w-pr は、CI が失敗すると、不具合を再現するための失敗を除いて、PR の変更が原因の失敗を修正する

  @PW-SKILL-PR-006
  Rule: w-pr は、PR が base とコンフリクトすると、PR を直して push し、CI の結果を待ち直す。別のブランチの上にスタックした PR は pr_restack でスタックし直し、スタックしていない PR は base の新しい先頭に rebase する

  @PW-SKILL-PR-007
  Rule: w-pr は、利用者に尋ねないで、レビューの指摘を 1 件ずつ「対応」か「対応不要」と判断する。対応不要の指摘では、根拠を添えた理由をスレッドに返信する

  @PW-SKILL-PR-008
  Rule: w-pr は PR をマージせず、利用者が PR をマージした後に、手元の作業ブランチと作業の記録を削除する

  @PW-SKILL-PR-009
  Rule: w-pr は、PR の本文を、Summary、Changes、Risks、Verified の順に記載する

  @PW-SKILL-PR-010
  Rule: w-pr は、レビューの指摘を「対応不要」と判断すると、指摘の内容・対応しない理由・PR に残る問題を、指摘ごとに利用者へ報告する

  @PW-SKILL-PR-011
  Rule: w-pr は、対応不要の指摘の報告で、指摘・計画の Rule・リポジトリの決まりを、番号と名前だけでなく内容でも説明する

  @PW-SKILL-PR-012
  Rule: w-pr は、作業の Issue の PR がレビューできる状態になると、Issue のカードを In Review の列に移動する

  @PW-SKILL-PR-013
  Rule: w-pr は、もし Issue のカードを In Review の列に移動できないなら、CI の結果を待たずに、失敗の内容を利用者に報告する

  @PW-SKILL-PR-014
  Rule: w-pr は、変更がレビューできない状態の間、PR の作成を依頼されると、下書きの PR を作成する

  @PW-SKILL-PR-015
  Rule: w-pr は、不具合の再現かプレビューの確認のために作成した下書きの PR の変更がレビューできる状態になると、下書きを解除する

  @PW-SKILL-PR-016
  Rule: w-pr は、利用者が下書きにした PR の変更がレビューできる状態になると、下書きを解除してよいかを利用者に質問する

  @PW-SKILL-PR-017
  Rule: w-pr は、下書きの PR の変更がレビューできる状態になると、PR の題と本文を、今の変更の内容に更新する

  @PW-SKILL-PR-018
  Rule: w-pr は、PR が下書きの間、CI が完了すると、マージを待たずに CI の結果を利用者に報告する

  @PW-SKILL-PR-019
  Rule: w-pr は、CI の失敗の修正を push すると、CI の結果を待ち直す

  @PW-SKILL-PR-020
  Rule: w-pr は、もし CI の失敗の修正を 3 回 push しても CI が失敗するなら、状況を利用者に報告して停止する

  @PW-SKILL-PR-021
  Rule: w-pr は、もし最新の自動レビューが完了していないなら、レビューが完了していないことと、もう一度レビューする方法を利用者に報告する

  @PW-SKILL-PR-022
  Rule: w-pr は、もし最新の自動レビューが完了していないなら、利用者に質問しないで PR のマージを待つ

  @PW-SKILL-PR-023
  Rule: w-pr は、もし自動レビューが差分を読んでいないファイルがあるなら、そのファイルの件数と場所を利用者に報告する

  @PW-SKILL-PR-024
  Rule: w-pr は、もし比較するブランチが決定していないなら、案内された操作で比較するブランチを決定してから、PR を作成する

  @PW-SKILL-PR-025
  Rule: w-pr は、もし案内された操作で比較するブランチを決定できないなら、PR を作成せずに、決定できない理由を利用者に報告する

  @PW-SKILL-PR-026
  Rule: w-pr は、もし作業を開始したブランチを確認できないなら、前提の Issue の変更を差分に含まない PR を作成する

  @PW-SKILL-PR-027
  Rule: w-pr は、PR の上に別の PR がスタックしている間、レビューの指摘の修正を push すると、スタックし直す PR を利用者に報告する

  @PW-SKILL-PR-028
  Rule: w-pr は、もし `pecot-github-ops.yml` の実行が開始されないなら、合計 3 回まで起動する

  @PW-SKILL-PR-029
  Rule: w-pr は、もし `pecot-github-ops.yml` の 3 回の実行がどれも開始されないなら、GitHub が実行を開始していないことを利用者に伝える

  @PW-SKILL-PR-030
  Rule: w-pr は、pecot のテンプレートで PR を作成すると、利用者の操作ごとの、変更の前と後の結果を本文に記載する

  @PW-SKILL-PR-031
  Rule: w-pr は、利用者が GitHub のテンプレートを指定していない間、もしマージの後に問題か利用者の作業が残るなら、内容を PR の Risks に記載する

  @PW-SKILL-PR-032
  Rule: w-pr は、レビューの指摘への対応を完了すると、修正案と異なる方法で修正した理由と、指摘に対応しない理由を PR にコメントする

  @PW-SKILL-PR-033
  Rule: w-pr は、Issue のリポジトリに使用するボードのカードだけを追加・変更する

  @PW-SKILL-PR-034
  Rule: w-pr は、もし画像の添付が、待つ時間の上限までに完了しないなら、PR の本文の画像の参照を削除しない

  @PW-SKILL-PR-035
  Rule: w-pr は、もし PR の本文に参照の無い画像の添付に失敗したなら、本文に参照を追加してから、画像を添付し直す

  @PW-SKILL-PR-036
  Rule: w-pr は、pecot のテンプレートで PR を作成すると、テストを作成しないシナリオの確認の操作と結果を、本文の Verified に記載する

  @PW-SKILL-PR-037
  Rule: w-pr は、もしレート制限が原因で画像の添付が停止したなら、PR の本文の画像の参照を削除しない

  @PW-SKILL-PR-038
  Rule: w-pr は、もしレート制限が原因で画像の添付が停止したなら、残りの画像を PR に添付できる時刻を利用者に報告する

  @PW-SKILL-PR-039
  Rule: w-pr は、レート制限で停止した画像の添付の再開を依頼されると、添付されていない画像だけを添付する

  @PW-SKILL-PR-040
  Rule: w-pr は、もしマージの後の片付けを完了できないなら、完了していない内容と理由を利用者に報告する
