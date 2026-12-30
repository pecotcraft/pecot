Feature: slide_dev

  Slidev のスライドのプレビューを、起動・停止するツールです。v-slidev が、スライドの表示をブラウザで確認するときに使用します。

  @req-slide_dev-001
  Rule: slide_dev は、Slidev のプロジェクトのスライドのプレビューを起動し、ブラウザで開く URL を返す

    @system
    Scenario: Slidev のプロジェクトを指定すると、スライドを表示するプレビューの URL を返す
      Given テーマを参照している Slidev のプロジェクト `/work/talk` があり、プレビューは起動していない
      When エージェントが `slide_dev` を次の入力で呼び出す
        """
        {"dir": "/work/talk", "port": 4000}
        """
      Then 結果の `event` が `slide.dev.started`、`url` が `http://localhost:4000` になる
      And `url` に接続すると、Slidev のページが返る

  @req-slide_dev-002
  Rule: slide_dev は、プレビューが停止している Slidev のプロジェクトを指定すると、port に指定したポートでプレビューを起動する。port を省略すると、3030 から 3034 を番号の順に確認し、使用されていないポートで起動する。ポートが使用中で起動できないと、エラーを返す

    @component-integration
    Scenario: port を省略すると、使用中の 3030 を除いて、3031 で起動する
      Given Slidev のプロジェクト `/work/talk` があり、ポート 3030 はほかのプロセスが使用している
      When エージェントが `slide_dev` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `port` が `3031`、`url` が `http://localhost:3031` になる

    @component-integration
    Scenario: 使用中のポートを指定すると、ほかのポートで起動せずにエラーを返す
      Given Slidev のプロジェクト `/work/talk` があり、ポート 5000 はほかのプロセスが使用している
      When エージェントが `slide_dev` を次の入力で呼び出す
        """
        {"dir": "/work/talk", "port": 5000}
        """
      Then 結果の `isError` が `true`、`kind` が `dev-server-port-in-use` になる
      And 結果の `detail` に、どのポートを使用するかを利用者に質問することが記載され、プレビューは起動しない

  @req-slide_dev-003
  Rule: slide_dev は、起動中のプレビューがある Slidev のプロジェクトを指定すると、そのプレビューの URL を返す。別のポートを指定するか、package.json でテーマの指定を変更すると、プレビューのサーバーを再起動する。port を省略したときは、URL を変更しない

    @component-integration
    Scenario: 起動中の Slidev のプロジェクトをもう一度指定すると、同じ URL を返す
      Given Slidev のプロジェクト `/work/talk` のプレビューがポート 4000 で起動している
      When エージェントが `slide_dev` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `reused` が `true`、`url` が `http://localhost:4000` になる

    @system
    Scenario: 別のポートを指定すると、そのポートでサーバーを再起動する
      Given Slidev のプロジェクト `/work/talk` のプレビューがポート 4000 で起動している
      When エージェントが `slide_dev` を次の入力で呼び出す
        """
        {"dir": "/work/talk", "port": 5000}
        """
      Then 結果の `url` が `http://localhost:5000` になり、ポート 4000 のプレビューは停止する

    @component-integration
    Scenario: テーマの指定を変更してから port を省略すると、同じ URL でサーバーを再起動する
      Given Slidev のプロジェクト `/work/talk` のプレビューがポート 4000 で起動している
      And プレビューの起動の後に、`/work/talk/package.json` でテーマの指定を変更している
      When エージェントが `slide_dev` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `event` が `slide.dev.started`、`url` が `http://localhost:4000` になる

    @component-integration
    Scenario: テーマの指定を変更してから使用中のポートを指定すると、起動中のプレビューを停止せずにエラーを返す
      Given Slidev のプロジェクト `/work/talk` のプレビューがポート 4000 で起動し、ポート 5000 はほかのプロセスが使用している
      And プレビューの起動の後に、`/work/talk/package.json` でテーマの指定を変更している
      When エージェントが `slide_dev` を次の入力で呼び出す
        """
        {"dir": "/work/talk", "port": 5000}
        """
      Then 結果の `isError` が `true`、`kind` が `dev-server-port-in-use` になる
      And `http://localhost:4000` のプレビューは停止しない

  @req-slide_dev-004
  Rule: slide_dev は、stop に true を指定するか、MCP サーバが終了すると、プレビューを停止する

    @system
    Scenario: stop に true を指定すると、プレビューを停止する
      Given Slidev のプロジェクト `/work/talk` のプレビューがポート 4000 で起動している
      When エージェントが `slide_dev` を次の入力で呼び出す
        """
        {"dir": "/work/talk", "stop": true}
        """
      Then 結果の `stopped` が `true` になり、ポート 4000 に接続できなくなる

    @component-integration
    Scenario: プレビューが停止している Slidev のプロジェクトに stop を指定しても、エラーにしない
      Given Slidev のプロジェクト `/work/talk` のプレビューは起動していない
      When エージェントが `slide_dev` を次の入力で呼び出す
        """
        {"dir": "/work/talk", "stop": true}
        """
      Then 結果に `isError` が無く、`stopped` が `false` になる

    @system
    Scenario: クライアントが接続を閉じると、プレビューも停止する
      Given エージェントが `slide_dev` を呼び出し、ポート 4000 でプレビューを起動している
      When クライアントが MCP サーバの標準入力を閉じる
        """
        標準入力を閉じる
        """
      Then ポート 4000 に接続できなくなる

    @system
    Scenario: MCP サーバのプロセスが SIGTERM を受信すると、プレビューも停止する
      Given エージェントが `slide_dev` を呼び出し、ポート 4000 でプレビューを起動している
      When クライアントが MCP サーバのプロセスに `SIGTERM` を送信する
        """
        SIGTERM
        """
      Then ポート 4000 に接続できなくなり、MCP サーバのプロセスも終了する

  @req-slide_dev-005
  Rule: slide_dev は、プレビューを起動できないと、起動の途中のプレビューを停止し、失敗の理由と対処の方法をエラーで返す

    @component-integration
    Scenario: 存在しないディレクトリを指定すると、Slidev のプロジェクトの指定を案内する
      Given ディレクトリ `/work/none` は存在しない
      When エージェントが `slide_dev` を次の入力で呼び出す
        """
        {"dir": "/work/none"}
        """
      Then 結果の `isError` が `true`、`kind` が `project-not-found` になる
      And 結果の `detail` に、`slide_create` で作成したディレクトリを指定することが記載される

    @component-integration
    Scenario: slides.md が存在しないディレクトリを指定すると、Slidev のプロジェクトの指定を案内する
      Given ディレクトリ `/work/empty` に `slides.md` が無い
      When エージェントが `slide_dev` を次の入力で呼び出す
        """
        {"dir": "/work/empty"}
        """
      Then 結果の `isError` が `true`、`kind` が `slides-md-not-found` になる
      And 結果の `detail` に、Slidev のプロジェクトのルートを指定することが記載される

    @component-integration
    Scenario: テーマを参照していない Slidev のプロジェクトを指定すると、slide_sync の呼び出しを案内する
      Given Slidev のプロジェクト `/work/old` は、テーマを参照していない
      When エージェントが `slide_dev` を次の入力で呼び出す
        """
        {"dir": "/work/old"}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-none` になる
      And 結果の `detail` に、`slide_sync` の呼び出しが案内される

    @system
    Scenario: Slidev のプロジェクトの設定の誤りで Slidev が終了すると、Slidev の出力と修正の案内を返す
      Given Slidev のプロジェクト `/work/talk` の `setup/vite-plugins.ts` は、実行すると例外を送出する
      When エージェントが `slide_dev` を次の入力で呼び出す
        """
        {"dir": "/work/talk", "port": 4000}
        """
      Then 結果の `isError` が `true`、`kind` が `dev-server-exited` になる
      And 結果の `log` に例外の内容が記載され、`detail` に、`log` の原因を修正してから `slide_dev` を呼び出すことが記載される

    @component-integration
    Scenario: 15 秒を経過してもプレビューに接続できないと、起動の途中のプレビューを停止し、確認する箇所を案内する
      Given Slidev のプロジェクト `/work/talk` のプレビューは、起動してから 15 秒を経過しても応答しない
      When エージェントが `slide_dev` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `isError` が `true`、`kind` が `dev-server-timeout` になる
      And 起動の途中のプレビューは停止する
      And 結果の `detail` に、`setup/` の設定を確認してから `slide_dev` を呼び出すことが記載される

  @req-slide_dev-006
  Rule: slide_dev は、プレビューが起動している間、ほかの端末から IP アドレスで接続されると、スライドを表示する

    @system-integration
    Scenario: `http://192.0.2.10:4000/1` を開くと、見出し「発表タイトル」を表示する
      Given IP アドレスが `192.0.2.10` の端末で、Slidev のプロジェクト `/work/talk` のプレビューがポート 4000 で起動している
      And 1 枚目のスライドに、見出し「発表タイトル」がある
      When 利用者がほかの端末のブラウザで次の URL を開く
        """
        http://192.0.2.10:4000/1
        """
      Then 見出し「発表タイトル」が表示される

  @req-slide_dev-007
  Rule: slide_dev は、プレビューが起動している間、ほかの端末から IP アドレスで発表者用の画面に接続されると、パスワードを要求せずに、発表者用の画面を表示する

    @system-integration
    Scenario: `http://192.0.2.10:4000/presenter/1` を開くと、見出し「発表タイトル」と「章の見出し」を表示する
      Given IP アドレスが `192.0.2.10` の端末で、Slidev のプロジェクト `/work/talk` のプレビューがポート 4000 で起動している
      And 1 枚目のスライドに見出し「発表タイトル」があり、2 枚目のスライドに見出し「章の見出し」がある
      When 利用者がほかの端末のブラウザで次の URL を開く
        """
        http://192.0.2.10:4000/presenter/1
        """
      Then 1 枚目のスライドの見出し「発表タイトル」が表示される
      And 次のスライドの見出し「章の見出し」が表示される

  @req-slide_dev-008
  Rule: slide_dev は、プレビューが起動している間、スライドのファイルが編集されると、編集の内容をプレビューに反映する

    @system-integration
    Scenario: 表紙の `heading` を「編集後の題名」に変更すると、開いているプレビューの見出しが「編集後の題名」になる
      Given Slidev のプロジェクト `/work/talk` のプレビューがポート 4000 で起動している
      And 利用者がブラウザで 1 枚目のスライドを開いている
      When エージェントが `/work/talk/pages/cover.md` の `heading` を次の値に変更する
        """
        編集後の題名
        """
      Then 利用者が再読み込みの操作をしなくても、1 枚目のスライドの見出しが「編集後の題名」になる

  @req-slide_dev-009
  Rule: slide_dev の説明は、プレビューを開ける端末の範囲と、その端末から実行できる操作を記載する

    @system
    Scenario: ツールの一覧を取得すると、slide_dev の説明に、開ける端末の範囲と、ファイルを変更できる接続の記載がある
      Given クライアントが pecot-visual の MCP サーバに接続している
      When クライアントが `tools/list` を呼び出す
        """
        {"method": "tools/list"}
        """
      Then `slide_dev` の説明に、起動した PC にネットワークで接続できるすべての端末から、`http://<IP アドレス>:<port>` で開けることの記載がある
      And `slide_dev` の説明に、発表者用の画面をパスワード無しで開けることの記載がある
      And `slide_dev` の説明に、ファイルを変更できるのは `localhost` で開いたときだけであることの記載がある

  @req-slide_dev-010
  Rule: slide_dev は、プレビューが起動している間、`localhost` 以外で開いた画面に線を描かれると、起動した PC の画面に線を表示しない

    @system-integration
    Scenario: スマートフォンで 1 枚目に線を描くと、起動した PC の 1 枚目に線を表示しない
      Given IP アドレスが `192.0.2.10` の PC で、Slidev のプロジェクト `/work/talk` のプレビューがポート 4000 で起動している
      And 起動した PC のブラウザが、`http://localhost:4000/1` を開いている
      And スマートフォンのブラウザが、`http://192.0.2.10:4000/presenter/1` を開いている
      When 利用者がスマートフォンの画面で、1 枚目のスライドに線を描く
        """
        スライドの中央に、左から右への線を 1 本描く
        """
      Then 起動した PC のブラウザの 1 枚目のスライドに、線が表示されない
