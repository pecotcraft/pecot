@system @eval
Feature: v-slidev

  文書の内容から、Slidev のスライドを作成するスキルです。発表の資料を作成・編集するときに使用します。

  @PV-SKILL-SLIDEV-001
  Rule: v-slidev は、利用者が指定した文書の内容から、Slidev のスライドを作成する。ページは利用者が承認したアウトライン表のとおりに作成し、図の枠のページには draw.io の図を描く

    @PV-SKILL-SLIDEV-001-001
    Scenario: アウトラインを承認すると、表の行の順に、表のレイアウトとメッセージでページを作り、図の枠のページの図を描く
      Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
      And Claude はスレッドの返信と決定のカードで利用者に伝える
      And 作業ディレクトリに、問い合わせの返信の遅れを調査した報告書がある
      And 作業ディレクトリに、テーマを参照する Slidev のプロジェクトがある
      And Claude が、5 枚のスライドのアウトラインの承認を利用者に依頼している
      When 利用者が、アウトラインを承認する
      Then スライドが、アウトラインの行の数と同じ 5 枚になる
      And 各ページが、アウトラインの順に、アウトラインのレイアウトで作成され、メッセージの要点の語を含む
      And 図の枠のページの図に、「受付」「振り分け」「担当」が描かれる
      And 図をブラウザで表示するファイルが作成される

  @PV-SKILL-SLIDEV-002
  Rule: v-slidev は、もしテーマが指定されていないなら、Slidev のプロジェクトを作成する前に、参照するテーマを利用者に質問する

  @PV-SKILL-SLIDEV-003
  Rule: v-slidev は、利用者がアウトライン表を承認するまで、スライドのページを作成しない

  @PV-SKILL-SLIDEV-004
  Rule: v-slidev は、利用者が指示していないページに showpiece の分類のレイアウトを選ばず、テーマが `status: deprecated` と宣言したレイアウトはどのページにも選ばない

  @PV-SKILL-SLIDEV-005
  Rule: v-slidev は、スライドを作成するか変更すると、検査の違反をすべて修正してからプレビューを起動し、表示の確認を利用者に依頼する

  @PV-SKILL-SLIDEV-006
  Rule: 利用者が PPTX への変換を依頼すると、v-slidev は Slidev のプロジェクトの `pptx/` に、`slides.md` の title をファイル名にした PPTX のファイルを出力する

  @PV-SKILL-SLIDEV-007
  Rule: 既存の Slidev のプロジェクトのページの変更を依頼されると、v-slidev はテーマのレイアウトの一覧を読み、その一覧にあるレイアウトでページを変更する

  @PV-SKILL-SLIDEV-008
  Rule: 利用者が Slidev のプロジェクトの同期を依頼すると、v-slidev は Slidev のプロジェクトが参照するテーマとその版を、利用者が指定したものに変更する。`slides.md` の本文・`pages/`・`public/slides/` は残す

  @PV-SKILL-SLIDEV-009
  Rule: v-slidev は、もし決定のカードを表示できないなら、質問と選択肢をメッセージに記載して利用者の答えを待つ
