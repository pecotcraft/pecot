Feature: 情報セキュリティ

  @PV-ALL-INFORMATION_SECURITY-001
  Rule: drawio_create と drawio_export は、ファイルを作成する間、図にあるテキストと外部の画像の URL を diagrams.net に送信しない

    @system-integration @PV-ALL-INFORMATION_SECURITY-001-001
    Scenario: ラベルに社外秘の文字列がある図を変換すると、文字列を送信せずに PNG を作成する
        Given draw.io の図のラベル・ページの名前・ツールチップに、社外秘の文字列がある
        When エージェントが、図を HTML と PNG に変換する
        Then 図を描画した PNG が、HTML と拡張子だけが異なる名前で作成される
        And 社外秘の文字列は、diagrams.net に送信されない

    @system-integration @PV-ALL-INFORMATION_SECURITY-001-002
    Scenario: ラベルに社外秘の文字列がある図を書き出すと、文字列を送信せずに SVG と PDF を作成する
        Given draw.io の図のラベル・ページの名前・ツールチップに、社外秘の文字列がある
        When エージェントが、出力先を指定せずに、図を書き出す
        Then 図と同じディレクトリに、SVG が作成される
        And 図と同じディレクトリに、PDF が作成される
        And 社外秘の文字列は、diagrams.net に送信されない

    @system-integration @PV-ALL-INFORMATION_SECURITY-001-003
    Scenario: 社内のサーバーの画像がある図を書き出すと、画像の URL を送信せずに、画像を SVG に埋め込む
        Given 社内のサーバーに、画像がある
        And draw.io の図が、その画像の URL を指定している
        When エージェントが、出力先を指定せずに、図を書き出す
        Then 作成された SVG に、画像のデータが埋め込まれている
        And 画像の URL は、diagrams.net に送信されない

  @PV-ALL-INFORMATION_SECURITY-002
  Rule: slide_dev は、プレビューが起動している間、もし `localhost` 以外からファイルの変更を要求されたなら、Slidev のプロジェクトのファイルを変更せずに要求を拒否する

    @system @PV-ALL-INFORMATION_SECURITY-002-001
    Scenario: 別の PC から発表者ノートの変更を送信すると、変更を拒否し、スライドのファイルを変更しない
        Given Slidev のプロジェクトのプレビューが起動している
        When 利用者が別の PC から、スライドの発表者ノートの変更を送信する
        Then 変更の要求が拒否される
        And スライドのファイルの内容が、プレビューの起動の前と同じになる

    @system @PV-ALL-INFORMATION_SECURITY-002-002
    Scenario: 別の PC から Slidev の MCP サーバに接続すると、要求を拒否し、ツールの一覧を返さない
        Given Slidev のプロジェクトのプレビューが起動している
        When 利用者が別の PC の MCP クライアントで、Slidev の MCP サーバにツールの一覧を要求する
        Then ツールの一覧の要求が拒否される
        And スライドを変更するツールの名前は返らない

    @system-integration @PV-ALL-INFORMATION_SECURITY-002-003
    Scenario: 別の PC のブラウザでコードの編集欄を保存すると、コードのファイルを変更しない
        Given Slidev のプロジェクトのプレビューが起動している
        And 1 枚目のスライドに、コードのファイルを保存できる編集欄がある
        And 利用者が別の PC のブラウザで、編集欄のコードを変更している
        When 利用者が別の PC のブラウザで、編集欄のコードを保存する
        Then コードのファイルの内容が、プレビューの起動の前と同じになる

    @system-integration @PV-ALL-INFORMATION_SECURITY-002-004
    Scenario: スマートフォンの発表者用の画面で線を描くと、描き込みのファイルを作成しない
        Given Slidev のプロジェクトのプレビューが起動している
        And 描き込みを保存する設定が有効になっている
        And スマートフォンのブラウザが、発表者用の画面を開いている
        When 利用者がスマートフォンの画面で、スライドに線を描く
        Then 描き込みのファイルは作成されない

  @PV-ALL-INFORMATION_SECURITY-003
  Rule: slide_dev は、プレビューが起動している間、もしほかのサイトのページからファイルの変更を要求されたなら、Slidev のプロジェクトのファイルを変更せずに要求を拒否する

    @system-integration @PV-ALL-INFORMATION_SECURITY-003-001
    Scenario: ほかのサイトのページが発表者ノートの変更を送信すると、変更を拒否し、スライドのファイルを変更しない
        Given Slidev のプロジェクトのプレビューが起動している
        And 起動した PC のブラウザが、ほかのサイトのページを開いている
        When そのページが、スライドの発表者ノートの変更を送信する
        Then 変更の要求が拒否される
        And スライドのファイルの内容が、プレビューの起動の前と同じになる

  @PV-ALL-INFORMATION_SECURITY-004
  Rule: slide_dev は、プレビューが起動している間、もし `localhost` 以外からエディタの起動を要求されたなら、要求を拒否する

    @system @PV-ALL-INFORMATION_SECURITY-004-001
    Scenario: 別の PC からエディタの起動を要求すると、要求を拒否し、エディタを起動しない
        Given Slidev のプロジェクトのプレビューが起動している
        When 利用者が別の PC から、スライドのファイルを開くエディタの起動を要求する
        Then エディタの起動の要求が拒否される
        And 起動した PC で、エディタが起動しない

  @PV-ALL-INFORMATION_SECURITY-005
  Rule: slide_dev は、もしテーマの指定が `git+` と `file:` のどちらでもないなら、`localhost` だけで開けるプレビューを起動する

    @system @PV-ALL-INFORMATION_SECURITY-005-001
    Scenario: テーマを npm のバージョンで指定したプロジェクトのプレビューを起動すると、`localhost` だけで開ける
        Given Slidev のプロジェクトが、テーマを npm のバージョンで指定している
        When エージェントが、スライドのプレビューを起動する
        Then 起動した PC で、`localhost` のプレビューを開ける
        And 別の PC からは、プレビューを開けない
