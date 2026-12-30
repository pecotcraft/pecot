Feature: drawio_create

  draw.io の図を、ブラウザで表示する HTML と PNG に変換するツールです。v-drawio が、図を作成した後に使用します。

  @req-drawio_create-001
  Rule: drawio_create は、出力先のパスを指定されると、.drawio ファイルを、ブラウザで開くと draw.io で表示される HTML と PNG の画像に変換する

    @system-integration
    Scenario: 日本語のラベルがある図と HTML の出力先を指定すると、HTML と、拡張子だけが異なる PNG を作成する
      Given `/work/flow.drawio` に、日本語のラベルを含む図が保存されている
      And Chromium がインストールされている
      When エージェントが `drawio_create` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio", "out_path": "/work/flow.drawio.html"}
        """
      Then `/work/flow.drawio.html` が作成され、ブラウザで開くと、図を表示する draw.io の URL へ移動する
      And `/work/flow.drawio.png` が作成され、図が描画されている
      And `/work/flow.drawio.png` に図の元データが埋め込まれている
      And 結果の `file` が HTML のパス、`png` が PNG のパス、`pngFailed` が `false` になる

    @system
    Scenario: 出力先に /work/out/architecture.html を指定すると、同じディレクトリに architecture.png も作成する
      Given `/work/flow.drawio` に図が保存されている
      And ディレクトリ `/work/out` がある
      When エージェントが `drawio_create` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio", "out_path": "/work/out/architecture.html"}
        """
      Then `/work/out/architecture.html` が作成される
      And `/work/out/architecture.png` が作成される
      And 結果の `file` が HTML のパスになる
      And 結果の `png` が PNG のパスになる
      And 結果の `pngFailed` が `false` になる

  @req-drawio_create-002
  Rule: drawio_create は、出力先のパスを省略すると、ファイルを作成せずに、図を表示する draw.io の URL を返す

    @component-integration
    Scenario: 入力のパスだけを指定すると、draw.io の URL を返し、ファイルを作成しない
      Given `/work/flow.drawio` に図が保存されている
      When エージェントが `drawio_create` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio"}
        """
      Then 結果の `url` が、入力の図を表示する `https://app.diagrams.net/` の URL になる
      And 結果に `file` と `png` が無く、`/work` に新しいファイルが作成されない

  @req-drawio_create-004
  Rule: drawio_create は、PNG を作成しない指定があると、Chromium が無くても HTML だけを作成する

    @component-integration
    Scenario: Chromium がインストールされていなくても、png に false を指定すると、警告を返さずに HTML だけを作成する
      Given `/work/flow.drawio` に、フォントと折り返しの警告の対象にならない図が保存されている
      And Chromium がインストールされていない
      When エージェントが `drawio_create` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio", "out_path": "/work/flow.drawio.html", "png": false}
        """
      Then `/work/flow.drawio.html` が作成され、`/work/flow.drawio.png` は作成されない
      And 結果の `file` が HTML のパスになり、結果に `png`・`pngFailed`・`warnings` が無い

  @req-drawio_create-005
  Rule: drawio_create は、PNG を作成できなくても HTML を作成し、成功の結果で PNG の失敗を知らせる

    @component-integration
    Scenario: ブラウザをダウンロードできないと、HTML だけを作成し、対処の方法を警告で返す
      Given `/work/flow.drawio` に図が保存されている
      And ブラウザがインストールされておらず、Chromium のダウンロード元に接続できない
      When エージェントが `drawio_create` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio", "out_path": "/work/flow.drawio.html"}
        """
      Then `/work/flow.drawio.html` が作成され、`/work/flow.drawio.png` は作成されない
      And 結果はエラーにならず、`png` が `null`、`pngFailed` が `true` になる
      And 結果の `warnings` に、ダウンロードの失敗と、ネットワークとプロキシの設定の確認が記載される

    @component-integration
    Scenario: Chromium での PNG の描画に失敗すると、HTML だけを作成し、失敗を警告で返す
      Given `/work/flow.drawio` に、フォントと折り返しの警告の対象にならない図が保存されている
      And Chromium はインストールされているが、PNG の描画が失敗する
      When エージェントが `drawio_create` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio", "out_path": "/work/flow.drawio.html"}
        """
      Then `/work/flow.drawio.html` が作成され、`/work/flow.drawio.png` は作成されない
      And 結果はエラーにならず、`png` が `null`、`pngFailed` が `true` になる
      And 結果の `warnings` が、PNG の作成に失敗した理由の 1 件だけになる

  @req-drawio_create-006
  Rule: drawio_create は、もし図を作成する前の textlint の検査でラベルに違反があるなら、ファイルを作成せずに、違反をすべて返す

    @component-integration
    Scenario: 4 つのラベルのうち 3 つが textlint の規則に違反していると、3 件の違反を返し、ファイルを作成しない
      Given `/work/flow.drawio` の図に、textlint の規則の 1 つだけに違反するラベルが 3 つと、違反しないラベルが 1 つある
      When エージェントが `drawio_create` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio", "out_path": "/work/flow.drawio.html"}
        """
      Then 結果の `isError` が `true`、`kind` が `text-violation` になる
      And 結果の `violations` が 3 件になり、それぞれに、違反するラベルの図形・規則の名前・違反の内容・ラベルの文がある
      And 結果の `violations` に、違反しないラベルが含まれない
      And `/work/flow.drawio.html` と `/work/flow.drawio.png` は作成されない

  @req-drawio_create-007
  Rule: drawio_create は、入力か出力先の指定が誤っていると、ファイルを作成せずにエラーを返す

    @component-integration
    Scenario: 出力先の拡張子が .html でないと、invalid-output-extension のエラーを返す
      Given `/work/flow.drawio` に図が保存されている
      When エージェントが `drawio_create` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio", "out_path": "/work/flow.drawio.url"}
        """
      Then 結果の `isError` が `true`、`kind` が `invalid-output-extension` になる
      And `/work/flow.drawio.url` と `/work/flow.drawio.png` は作成されない

    @component-integration
    Scenario: 入力のファイルが無いと、input-not-found のエラーを返す
      Given `/work/missing.drawio` が存在しない
      When エージェントが `drawio_create` を次の入力で呼び出す
        """
        {"input_path": "/work/missing.drawio", "out_path": "/work/missing.drawio.html"}
        """
      Then 結果の `isError` が `true`、`kind` が `input-not-found` になる
      And `/work/missing.drawio.html` と `/work/missing.drawio.png` は作成されない

  @req-drawio_create-008
  Rule: drawio_create は、図のフォントの確認に使用したテーマと、テーマの取得元を、結果の theme で返す

    @component-integration
    Scenario: Slidev のプロジェクトにある図を指定すると、取得元に project を返す
      Given テーマを参照する Slidev のプロジェクト `/work/talk` に、図 `public/flow.drawio` が保存されている
      When エージェントが `drawio_create` を次の入力で呼び出す
        """
        {"input_path": "/work/talk/public/flow.drawio"}
        """
      Then 結果の `theme` に、`source` の値 `project` と、プロジェクトの参照するテーマの名前が記載される

  @req-drawio_create-009
  Rule: drawio_create は、ラベルにテーマの書体が指定されていると、PNG の文字をその書体で描画する

    @system-integration
    Scenario: 実行環境に Caveat が無くても、テーマの宣言に Caveat があると、PNG の文字を Caveat で描画する
      Given `/work/theme` に、本文の書体を `Caveat` と宣言したテーマがある
      And 実行環境に、書体 `Caveat` がインストールされていない
      And `/work/flow.drawio` に、書体に `Caveat` を指定したラベル `Quarterly sales report` の図が保存されている
      When エージェントが `drawio_create` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio", "out_path": "/work/flow.drawio.html", "theme": "/work/theme"}
        """
      Then `/work/flow.drawio.png` のラベルの幅が、`Caveat` で表示した同じ文字の幅と一致する

  @req-drawio_create-010
  Rule: drawio_create は、もしラベルに指定されたテーマの書体を読み込めないなら、書体の名前を警告で返す

    @system-integration
    Scenario: 本文の書体 Test Sans を読み込めないと、PNG を作成し、Test Sans を警告で返す
      Given `/work/theme` に、本文の書体を `Test Sans` と宣言したテーマがある
      And Google Fonts と実行環境のどちらにも、書体 `Test Sans` が無い
      And `/work/flow.drawio` に、書体に `Test Sans` を指定した図が保存されている
      When エージェントが `drawio_create` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio", "out_path": "/work/flow.drawio.html", "theme": "/work/theme"}
        """
      Then `/work/flow.drawio.png` が作成され、図が描画されている
      And 結果に `isError` が無い
      And 結果の `warnings` に、`Test Sans` を読み込めず、代わりの書体で PNG を描画したことを知らせる文がある

    @system-integration
    Scenario: 日本語の書体 Test Sans JP を読み込めないと、Test Sans JP だけを警告で返す
      Given `/work/theme` に、本文の書体を `Caveat`、日本語の書体を `Test Sans JP` と宣言したテーマがある
      And Google Fonts と実行環境のどちらにも、書体 `Test Sans JP` が無い
      And `/work/flow.drawio` に、書体に `Caveat` と `Test Sans JP` を指定した日本語のラベルの図が保存されている
      When エージェントが `drawio_create` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio", "out_path": "/work/flow.drawio.html", "theme": "/work/theme"}
        """
      Then 結果の `warnings` に、`Test Sans JP` を読み込めず、代わりの書体で PNG を描画したことを知らせる文がある
      And 結果の `warnings` の書体の警告に、`Caveat` が無い
