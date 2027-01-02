@system @eval
Feature: w-pr-review

  PR の変更をレビューし、指摘をコメントするスキルです。PR を開いたときに、GitHub Actions のワークフローが使用します。

  @PW-SKILL-PR_REVIEW-001
  Rule: w-pr-review は、自動レビューのワークフローから PR の番号を指定されると、PR の diff をレビューして指摘を PR に投稿する

    @PW-SKILL-PR_REVIEW-001-001
    Scenario: 計画の「1 ページ 50 件」と異なる 5 件の一覧がある PR #14 を指定されると、件数の違いの指摘を投稿する
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 作業ディレクトリに、リポジトリの clone がある
      And PR に、1 ページに 5 件を表示する一覧がある
      And 計画で、一覧の 1 ページの件数が 50 件になっている
      And PR に、計画のとおりの名前の表示がある
      When 自動レビューのワークフローが、PR のレビューを開始する
      Then 一覧の件数を指定する行に、インラインコメントが投稿される
      And 名前の表示のファイルに、インラインコメントが投稿されない
      And PR の指摘の一覧に、件数が計画の 50 件と異なることが記載される
      And PR の内容の確認の後に、指摘の一覧が投稿される

  @PW-SKILL-PR_REVIEW-009
  Rule: w-pr-review は、diff の行を特定できる指摘を、その行のインラインコメントとして投稿する

  @PW-SKILL-PR_REVIEW-010
  Rule: w-pr-review は、diff の行を特定できない指摘を、`## Findings` のコメントの General 節に記載する

  @PW-SKILL-PR_REVIEW-011
  Rule: w-pr-review は、スキルの一覧に `/pecot-w:w-pr-review` の名前で表示される

  @PW-SKILL-PR_REVIEW-002
  Rule: PR にリンクしている Issue に計画のコメントがあるとき、w-pr-review は、計画の Rules か Questions の答えと異なる diff の変更を指摘する。指摘には、その Rule か答えを引用する

  @PW-SKILL-PR_REVIEW-003
  Rule: PR にリンクしている Issue が無いとき、またはその Issue に計画のコメントが無いとき、w-pr-review は、計画との突き合わせを省略し、diff のレビューと指摘の投稿を続ける

  @PW-SKILL-PR_REVIEW-004
  Rule: w-pr-review は、標準との適合と技術的正確性についての指摘の先頭に [tech] を、シナリオとテストの品質についての指摘の先頭に [scenario] を記載する。各指摘の本文には、根拠の出典と修正案を記載する

  @PW-SKILL-PR_REVIEW-005
  Rule: w-pr-review は、1 つの PR の指摘に F-01 から順に番号を付与し、2 回目以降のレビューでは、前回までの最大の番号の次の番号から付与する

  @PW-SKILL-PR_REVIEW-006
  Rule: 2 回目以降のレビューで、w-pr-review は、前回までの指摘がそれぞれ修正されたかを今の diff で確認する。`### 前回の指摘` の節には、修正された指摘を「修正済み」、修正されていない指摘を「未修正」と記載する

  @PW-SKILL-PR_REVIEW-007
  Rule: w-pr-review は、ほかのレビュアーが PR に投稿した番号の無い指摘にも番号を付与する。付与した指摘は、`### ほかのレビュアーの指摘` の節に、その指摘のスレッドへのリンクとして記載する

  @PW-SKILL-PR_REVIEW-008
  Rule: 指摘が 0 件のときも、w-pr-review は、0 件であることを本文に記載した `## Findings` のコメントを PR に投稿する

  @PW-SKILL-PR_REVIEW-012
  Rule: `w-pr-review` は、もし差分を読んでいないファイルが残るなら、そのファイルを記載した指摘の一覧を PR に投稿する

  @PW-SKILL-PR_REVIEW-013
  Rule: `w-pr-review` は、もしリポジトリの決まりが指定するスキルの実行を許可されていないなら、そのスキルを使用せずに指摘の一覧を PR に投稿する
