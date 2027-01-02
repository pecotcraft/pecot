Feature: slide_dev

  Slidev のスライドのプレビューを、起動・停止するツールです。v-slidev が、スライドの表示をブラウザで確認するときに使用します。

  @PV-MCP-SLIDE_DEV-001
  Rule: slide_dev は、Slidev のプロジェクトのスライドのプレビューを起動し、ブラウザで開く URL を返す

    @system @PV-MCP-SLIDE_DEV-001-001
    Scenario: Slidev のプロジェクトを指定すると、スライドを表示するプレビューの URL を返す
      Given プレビューの対象の Slidev のプロジェクトがある
      And プレビューが起動していない
      When エージェントが、ポート 4000 を指定してプレビューを起動する
      Then プレビューが起動する
      And プレビューの URL として、http://localhost:4000 が返る
      And 返された URL に接続すると、Slidev のページが返る

  @PV-MCP-SLIDE_DEV-002
  Rule: slide_dev は、プレビューが停止している Slidev のプロジェクトを指定すると、port に指定したポートでプレビューを起動する。port を省略すると、3030 から 3034 を番号の順に確認し、使用されていないポートで起動する。ポートが使用中で起動できないと、エラーを返す

    @component-integration @PV-MCP-SLIDE_DEV-002-001
    Scenario: ポートを指定しないと、使用中の 3030 を除いて、3031 で起動する
      Given プレビューの対象の Slidev のプロジェクトがある
      And ほかのプロセスが、ポート 3030 を使用している
      When エージェントが、ポートを指定せずにプレビューを起動する
      Then プレビューのポートとして、3031 が返る
      And プレビューの URL として、http://localhost:3031 が返る

    @component-integration @PV-MCP-SLIDE_DEV-002-002
    Scenario: 使用中のポートを指定すると、ほかのポートで起動せずにエラーを返す
      Given プレビューの対象の Slidev のプロジェクトがある
      And ほかのプロセスが、ポート 5000 を使用している
      When エージェントが、ポート 5000 を指定してプレビューを起動する
      Then ポートが使用中であることを伝えるエラーになる
      And 使用するポートを利用者に質問するよう案内される
      And プレビューは起動しない

  @PV-MCP-SLIDE_DEV-003
  Rule: slide_dev は、起動中のプレビューがある Slidev のプロジェクトを指定すると、そのプレビューの URL を返す。別のポートを指定するか、package.json でテーマの指定を変更すると、プレビューのサーバーを再起動する。port を省略したときは、URL を変更しない

    @component-integration @PV-MCP-SLIDE_DEV-003-001
    Scenario: 起動中の Slidev のプロジェクトをもう一度指定すると、同じ URL を返す
      Given Slidev のプロジェクトのプレビューが、ポート 4000 で起動している
      When エージェントが、ポートを指定せずにプレビューを起動する
      Then 起動中のプレビューが再利用される
      And プレビューの URL として、http://localhost:4000 が返る

    @system @PV-MCP-SLIDE_DEV-003-002
    Scenario: 別のポートを指定すると、そのポートでサーバーを再起動する
      Given Slidev のプロジェクトのプレビューが、ポート 4000 で起動している
      When エージェントが、ポート 5000 を指定してプレビューを起動する
      Then プレビューの URL として、http://localhost:5000 が返る
      And ポート 4000 のプレビューが停止する

    @component-integration @PV-MCP-SLIDE_DEV-003-003
    Scenario: テーマの指定を変更してからポートを指定しないと、同じ URL でサーバーを再起動する
      Given Slidev のプロジェクトのプレビューが、ポート 4000 で起動している
      And package.json のテーマの指定が、プレビューの起動の後に変更されている
      When エージェントが、ポートを指定せずにプレビューを起動する
      Then プレビューが起動する
      And プレビューの URL として、http://localhost:4000 が返る

    @component-integration @PV-MCP-SLIDE_DEV-003-004
    Scenario: テーマの指定を変更してから使用中のポートを指定すると、起動中のプレビューを停止せずにエラーを返す
      Given Slidev のプロジェクトのプレビューが、ポート 4000 で起動している
      And package.json のテーマの指定が、プレビューの起動の後に変更されている
      And ほかのプロセスが、ポート 5000 を使用している
      When エージェントが、ポート 5000 を指定してプレビューを起動する
      Then ポートが使用中であることを伝えるエラーになる
      And ポート 4000 のプレビューは停止しない

  @PV-MCP-SLIDE_DEV-004
  Rule: slide_dev は、stop に true を指定するか、MCP サーバが終了すると、プレビューを停止する

    @system @PV-MCP-SLIDE_DEV-004-001
    Scenario: エージェントがプレビューを停止すると、プレビューのポートに接続できなくなる
      Given Slidev のプロジェクトのプレビューが、ポート 4000 で起動している
      When エージェントが、プレビューを停止する
      Then プレビューを停止したことが返る
      And ポート 4000 に接続できなくなる

    @component-integration @PV-MCP-SLIDE_DEV-004-002
    Scenario: プレビューが起動していない Slidev のプロジェクトのプレビューを停止しても、エラーにしない
      Given プレビューの対象の Slidev のプロジェクトがある
      And プレビューが起動していない
      When エージェントが、プレビューを停止する
      Then 停止するプレビューの無いことが、エラーではない結果で返る

    @system @PV-MCP-SLIDE_DEV-004-003
    Scenario: クライアントが接続を閉じると、プレビューも停止する
      Given エージェントが、ポート 4000 でプレビューを起動している
      When クライアントが、MCP サーバとの接続を閉じる
      Then ポート 4000 に接続できなくなる

    @system @PV-MCP-SLIDE_DEV-004-004
    Scenario: クライアントが MCP サーバを終了させると、プレビューも停止する
      Given エージェントが、ポート 4000 でプレビューを起動している
      When クライアントが、MCP サーバを終了させる
      Then ポート 4000 に接続できなくなる
      And MCP サーバが終了する

  @PV-MCP-SLIDE_DEV-005
  Rule: slide_dev は、プレビューを起動できないと、起動の途中のプレビューを停止し、失敗の理由と対処の方法をエラーで返す

    @component-integration @PV-MCP-SLIDE_DEV-005-001
    Scenario: 存在しないディレクトリを指定すると、Slidev のプロジェクトの指定を案内する
      Given 指定するディレクトリが存在しない
      When エージェントが、存在しないディレクトリを指定して、プレビューを起動する
      Then ディレクトリが存在しないことを伝えるエラーになる
      And 作成済みの Slidev のプロジェクトの指定が案内される

    @component-integration @PV-MCP-SLIDE_DEV-005-002
    Scenario: slides.md が存在しないディレクトリを指定すると、Slidev のプロジェクトの指定を案内する
      Given 指定するディレクトリに、slides.md が無い
      When エージェントが、slides.md の無いディレクトリを指定して、プレビューを起動する
      Then slides.md が無いことを伝えるエラーになる
      And Slidev のプロジェクトのルートの指定が案内される

    @component-integration @PV-MCP-SLIDE_DEV-005-003
    Scenario: テーマを参照していない Slidev のプロジェクトを指定すると、Slidev のプロジェクトの同期を案内する
      Given Slidev のプロジェクトが、テーマを参照していない
      When エージェントが、スライドのプレビューを起動する
      Then テーマを参照していないことを伝えるエラーになる
      And Slidev のプロジェクトの同期が案内される

    @system @PV-MCP-SLIDE_DEV-005-004
    Scenario: Slidev のプロジェクトの設定の誤りで Slidev が終了すると、Slidev の出力と修正の案内を返す
      Given Slidev のプロジェクトの設定に、起動すると例外の発生する誤りがある
      When エージェントが、スライドのプレビューを起動する
      Then Slidev が異常終了したことを伝えるエラーになる
      And 発生した例外の内容が返る
      And 原因を修正してから、プレビューをもう一度起動するよう案内される

    @component-integration @PV-MCP-SLIDE_DEV-005-005
    Scenario: 15 秒を経過してもプレビューに接続できないと、起動の途中のプレビューを停止し、確認する箇所を案内する
      Given プレビューが、起動してから 15 秒を経過しても応答しない
      When エージェントが、スライドのプレビューを起動する
      Then プレビューが応答しないことを伝えるエラーになる
      And 起動の途中のプレビューが停止する
      And 設定を確認してから、プレビューをもう一度起動するよう案内される

  @PV-MCP-SLIDE_DEV-006
  Rule: slide_dev は、プレビューが起動している間、ほかの端末から IP アドレスで接続されると、スライドを表示する

    @system-integration @PV-MCP-SLIDE_DEV-006-001
    Scenario: 別の PC のブラウザで IP アドレスを指定してスライドを開くと、見出し「発表タイトル」を表示する
      Given Slidev のプロジェクトのプレビューが起動している
      And 1 枚目のスライドに、見出し「発表タイトル」がある
      When 利用者が、別の PC のブラウザで、プレビューを起動した PC の IP アドレスを指定してスライドを開く
      Then 見出し「発表タイトル」が表示される

  @PV-MCP-SLIDE_DEV-007
  Rule: slide_dev は、プレビューが起動している間、ほかの端末から IP アドレスで発表者用の画面に接続されると、パスワードを要求せずに、発表者用の画面を表示する

    @system-integration @PV-MCP-SLIDE_DEV-007-001
    Scenario: 別の PC のブラウザで IP アドレスを指定して発表者用の画面を開くと、見出し「発表タイトル」と「章の見出し」を表示する
      Given Slidev のプロジェクトのプレビューが起動している
      And 1 枚目のスライドに、見出し「発表タイトル」がある
      And 2 枚目のスライドに、見出し「章の見出し」がある
      When 利用者が、別の PC のブラウザで、プレビューを起動した PC の IP アドレスを指定して発表者用の画面を開く
      Then 1 枚目のスライドの見出し「発表タイトル」が表示される
      And 次のスライドの見出し「章の見出し」が表示される

  @PV-MCP-SLIDE_DEV-008
  Rule: slide_dev は、プレビューが起動している間、スライドのファイルが編集されると、編集の内容をプレビューに反映する

    @system-integration @PV-MCP-SLIDE_DEV-008-001
    Scenario: 表紙の見出しを「編集後の題名」に変更すると、開いているプレビューの見出しが「編集後の題名」になる
      Given Slidev のプロジェクトのプレビューが起動している
      And 利用者がブラウザで 1 枚目のスライドを開いている
      When エージェントが、1 枚目のスライドの見出しを「編集後の題名」に変更する
      Then 利用者が再読み込みの操作をしなくても、1 枚目のスライドの見出しが「編集後の題名」になる

  @PV-MCP-SLIDE_DEV-009
  Rule: slide_dev の説明は、プレビューを開ける端末の範囲と、その端末から実行できる操作を記載する

    @system @PV-MCP-SLIDE_DEV-009-001
    Scenario: ツールの一覧を取得すると、slide_dev の説明に、開ける端末の範囲と、ファイルを変更できる接続の記載がある
      Given クライアントが pecot-visual の MCP サーバに接続している
      When クライアントが、ツールの一覧を取得する
      Then slide_dev の説明に、起動した PC にネットワークで接続できるすべての端末から、IP アドレスとポートを指定してプレビューを開けることが記載されている
      And slide_dev の説明に、発表者用の画面をパスワード無しで開けることが記載されている
      And slide_dev の説明に、ファイルを変更できるのは localhost で開いたときだけであることが記載されている

  @PV-MCP-SLIDE_DEV-010
  Rule: slide_dev は、プレビューが起動している間、`localhost` 以外で開いた画面に線を描かれると、起動した PC の画面に線を表示しない

    @system-integration @PV-MCP-SLIDE_DEV-010-001
    Scenario: スマートフォンで 1 枚目に線を描くと、起動した PC の 1 枚目に線を表示しない
      Given Slidev のプロジェクトのプレビューが起動している
      And 起動した PC のブラウザが、localhost で 1 枚目のスライドを開いている
      And スマートフォンのブラウザが、起動した PC の IP アドレスで発表者用の画面を開いている
      When 利用者がスマートフォンの画面で、スライドに線を描く
      Then 起動した PC のブラウザの 1 枚目のスライドに、線が表示されない
