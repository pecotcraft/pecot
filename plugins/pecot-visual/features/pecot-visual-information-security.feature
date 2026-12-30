Feature: 情報セキュリティ

  @req-pecot-visual-information-security-001
  Rule: drawio_create と drawio_export は、ファイルを作成する間、図にあるテキストと外部の画像の URL を diagrams.net に送信しない

    @system-integration
    Scenario: ラベルに ZQXMARK がある図を drawio_create で変換すると、ZQXMARK を送信せずに PNG を作成する
      Given `/work/flow.drawio` に、ラベル・ページの名前・ツールチップに `ZQXMARK` を含む図が保存されている
      When エージェントが `drawio_create` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio", "out_path": "/work/flow.drawio.html"}
        """
      Then `/work/flow.drawio.png` が作成され、図が描画されている
      And diagrams.net への要求の URL・ヘッダー・本文に、`ZQXMARK` が無い

    @system-integration
    Scenario: ラベルに ZQXMARK がある図を drawio_export で書き出すと、ZQXMARK を送信せずに SVG と PDF を作成する
      Given `/work/flow.drawio` に、ラベル・ページの名前・ツールチップに `ZQXMARK` を含む図が保存されている
      When エージェントが `drawio_export` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio"}
        """
      Then `/work/flow.drawio.svg` と `/work/flow.drawio.pdf` が作成される
      And diagrams.net への要求の URL・ヘッダー・本文に、`ZQXMARK` が無い

    @system-integration
    Scenario: 社内のサーバーの画像がある図を drawio_export で書き出すと、画像の URL を送信せずに、画像を SVG に埋め込む
      Given 社内のサーバーに、画像 `https://intranet.example.com/logo.png` がある
      And `/work/flow.drawio` に、この画像の URL を指定した図が保存されている
      When エージェントが `drawio_export` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio"}
        """
      Then `/work/flow.drawio.svg` に、画像のデータが埋め込まれている
      And diagrams.net への要求の URL・ヘッダー・本文に、`intranet.example.com` が無い

  @req-pecot-visual-information-security-002
  Rule: slide_dev は、プレビューが起動している間、もし `localhost` 以外からファイルの変更を要求されたなら、Slidev のプロジェクトのファイルを変更せずに要求を拒否する

    @system
    Scenario: 別の PC から発表者ノートの変更を送信すると、403 を返し、スライドのファイルを変更しない
      Given IP アドレスが `192.0.2.10` の PC で、Slidev のプロジェクト `/work/talk` のプレビューがポート 4000 で起動している
      When 利用者が別の PC で次のコマンドを実行する
        """
        curl -X POST -d '{"note":"REMOTE"}' http://192.0.2.10:4000/__slidev/slides/1.json
        """
      Then 応答のステータスコードが 403 になる
      And `/work/talk/pages/cover.md` の内容が、プレビューの起動の前と同じになる

    @system
    Scenario: 別の PC から Slidev の MCP サーバに接続すると、403 を返し、ツールの一覧を返さない
      Given IP アドレスが `192.0.2.10` の PC で、Slidev のプロジェクト `/work/talk` のプレビューがポート 4000 で起動している
      When 別の PC の MCP クライアントが `http://192.0.2.10:4000/__mcp` に `tools/list` を送信する
        """
        {"jsonrpc": "2.0", "id": 1, "method": "tools/list"}
        """
      Then 応答のステータスコードが 403 になる
      And 応答に、スライドを変更するツールの名前が無い

    @system-integration
    Scenario: 別の PC のブラウザでコードの編集欄を保存すると、コードのファイルを変更しない
      Given IP アドレスが `192.0.2.10` の PC で、Slidev のプロジェクト `/work/talk` のプレビューがポート 4000 で起動している
      And 1 枚目のスライドに、`/work/talk/snippets/sample.ts` を保存できるコードの編集欄（`{monaco-write}`）がある
      And 別の PC のブラウザが `http://192.0.2.10:4000/1` を開き、編集欄のコードが `export const a = 2` に変更されている
      When 利用者が別の PC のブラウザで、編集欄の保存のキーを押す
        """
        Ctrl+S
        """
      Then `/work/talk/snippets/sample.ts` の内容が、プレビューの起動の前と同じになる

    @system-integration
    Scenario: スマートフォンの発表者用の画面で線を描くと、描き込みのファイルを作成しない
      Given IP アドレスが `192.0.2.10` の PC で、Slidev のプロジェクト `/work/talk` のプレビューがポート 4000 で起動している
      And `/work/talk/slides.md` で、描き込みを保存する設定（`drawings.persist: true`）が有効になっている
      And スマートフォンのブラウザが、`http://192.0.2.10:4000/presenter/1` を開いている
      When 利用者がスマートフォンの画面で、1 枚目のスライドに線を描く
        """
        スライドの中央に、左から右への線を 1 本描く
        """
      Then `/work/talk/.slidev/drawings` に、描き込みのファイルが作成されない

  @req-pecot-visual-information-security-003
  Rule: slide_dev は、プレビューが起動している間、もしほかのサイトのページからファイルの変更を要求されたなら、Slidev のプロジェクトのファイルを変更せずに要求を拒否する

    @system-integration
    Scenario: `http://localhost:5000` のページが発表者ノートの変更を送信すると、403 を返し、スライドのファイルを変更しない
      Given Slidev のプロジェクト `/work/talk` のプレビューがポート 4000 で起動している
      And 起動した PC のブラウザが、ほかのサイトのページ `http://localhost:5000` を開いている
      When `http://localhost:5000` のページが、次の内容を `/__slidev/slides/1.json` に POST で送信する
        """
        {"note":"OTHER"}
        """
      Then 応答のステータスコードが 403 になる
      And `/work/talk/pages/cover.md` の内容が、プレビューの起動の前と同じになる

  @req-pecot-visual-information-security-004
  Rule: slide_dev は、プレビューが起動している間、もし `localhost` 以外からエディタの起動を要求されたなら、要求を拒否する

    @system
    Scenario: 別の PC から `/__open-in-editor` に接続すると、403 を返し、エディタを起動しない
      Given IP アドレスが `192.0.2.10` の PC で、Slidev のプロジェクト `/work/talk` のプレビューがポート 4000 で起動している
      When 利用者が別の PC で次のコマンドを実行する
        """
        curl 'http://192.0.2.10:4000/__open-in-editor?file=slides.md'
        """
      Then 応答のステータスコードが 403 になる
      And 起動した PC で、エディタが起動しない

  @req-pecot-visual-information-security-005
  Rule: slide_dev は、もしテーマの指定が `git+` と `file:` のどちらでもないなら、`localhost` だけで開けるプレビューを起動する

    @system
    Scenario: テーマを `^1.0.0` で指定したプロジェクトのプレビューを起動すると、`http://localhost:4000` だけで開ける
      Given IP アドレスが `192.0.2.10` の PC に、`package.json` でテーマのバージョンを `^1.0.0` と指定した Slidev のプロジェクト `/work/talk` がある
      When エージェントが `slide_dev` を次の入力で呼び出す
        """
        {"dir": "/work/talk", "port": 4000}
        """
      Then `http://localhost:4000` に接続すると、Slidev のページが返る
      And 別の PC から `http://192.0.2.10:4000` に接続できない
