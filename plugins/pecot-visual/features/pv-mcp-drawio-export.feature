Feature: drawio_export

  draw.io の図を、SVG と PDF に変換するツールです。v-drawio が、図のファイルを書き出すときに使用します。

  @PV-MCP-DRAWIO_EXPORT-001
  Rule: drawio_export は、draw.io の図を、SVG と、SVG と同じ名前の PDF に書き出す

    @system-integration @PV-MCP-DRAWIO_EXPORT-001-001
    Scenario: 日本語のラベルがある図から、SVG と、SVG と同じ大きさの 1 ページの PDF を作成する
      Given 作業ディレクトリに、2 つの日本語のラベルがある draw.io の図がある
      And 実行環境に、日本語の書体がインストールされている
      When エージェントが、図を SVG と PDF に書き出す
      Then SVG が作成される
      And PDF が作成される
      And 作成した SVG と PDF のパスが返る
      And PDF が 1 ページになる
      And PDF の用紙の大きさが、SVG の幅と高さに一致する
      And PDF から、図の 2 つのラベルを文字として抽出できる
      And PDF に、日本語の書体が埋め込まれる

    @component-integration @PV-MCP-DRAWIO_EXPORT-001-002
    Scenario: 出力先を指定しないと、図と同じディレクトリに SVG と PDF を作成する
      Given 作業ディレクトリに、draw.io の図がある
      When エージェントが、出力先を指定せずに、図を書き出す
      Then 図と同じディレクトリに、SVG が作成される
      And 図と同じディレクトリに、PDF が作成される

    @system-integration @PV-MCP-DRAWIO_EXPORT-001-003
    Scenario: 処理の遅い環境でも、SVG と PDF を作成する
      Given 作業ディレクトリに、draw.io の図がある
      And 実行環境の負荷が高く、draw.io の画面を開くまでに、通常より長い時間を要する
      When エージェントが、図を SVG と PDF に書き出す
      Then SVG が作成される
      And PDF が作成される
      And 図の書き出しが、30 秒以内に完了する

    @system @PV-MCP-DRAWIO_EXPORT-001-004
    Scenario: 出力先に architecture.svg を指定すると、同じディレクトリに architecture.pdf も作成する
      Given draw.io の図が保存されている
      And 図の出力先のディレクトリがある
      When エージェントが、出力先に `architecture.svg` を指定して、図を書き出す
      Then 出力先のディレクトリに、`architecture.svg` が作成される
      And 出力先のディレクトリに、`architecture.pdf` が作成される

  @PV-MCP-DRAWIO_EXPORT-007
  Rule: drawio_export は、書き出した SVG と PDF のパスを返す

  @PV-MCP-DRAWIO_EXPORT-002
  Rule: drawio_export は、pdf に false を指定すると、SVG だけを書き出す

    @component-integration @PV-MCP-DRAWIO_EXPORT-002-001
    Scenario: 以前の PDF があるディレクトリで SVG だけを書き出すと、SVG を作成し、PDF を変更しない
      Given 作業ディレクトリに、draw.io の図がある
      And 作業ディレクトリに、以前に作成した PDF がある
      When エージェントが、図を SVG だけに書き出す
      Then SVG が作成される
      And PDF の作成は、失敗として扱われない
      And 以前に作成した PDF の内容は変わらない

  @PV-MCP-DRAWIO_EXPORT-003
  Rule: drawio_export は、PDF の作成に失敗しても SVG を作成し、PDF の失敗を成功の結果の中で知らせる

    @component-integration @PV-MCP-DRAWIO_EXPORT-003-001
    Scenario: PDF の作成に失敗すると、SVG を作成し、以前の PDF を削除して警告を返す
      Given 作業ディレクトリに、draw.io の図がある
      And 作業ディレクトリに、以前に作成した PDF がある
      And PDF の作成が失敗する
      When エージェントが、図を SVG と PDF に書き出す
      Then 書き出しの結果が、エラーではなく成功になる
      And SVG が作成される
      And 以前に作成した PDF は削除される
      And PDF の作成の失敗が、警告に記載される

  @PV-MCP-DRAWIO_EXPORT-004
  Rule: drawio_export は、SVG の作成に失敗すると、ファイルを作成せずにエラーを返す

    @component-integration @PV-MCP-DRAWIO_EXPORT-004-001
    Scenario: SVG の作成に失敗すると、エラーを返し、ファイルを作成しない
      Given 作業ディレクトリに、draw.io の図がある
      And SVG の作成が失敗する
      When エージェントが、図を SVG と PDF に書き出す
      Then 図の書き出しに失敗したことを伝えるエラーになる
      And ファイルは作成されない

  @PV-MCP-DRAWIO_EXPORT-005
  Rule: drawio_export は、out_path の拡張子が .svg でないと、ファイルを作成せずにエラーを返す。拡張子の大文字と小文字は区別しない

    @component-integration @PV-MCP-DRAWIO_EXPORT-005-001
    Scenario: 出力先の拡張子が .png だと、エラーを返し、ファイルを作成しない
      Given 作業ディレクトリに、draw.io の図がある
      When エージェントが、出力先に `diagram.png` を指定して、図を書き出す
      Then 出力先の拡張子が誤っていることを伝えるエラーになる
      And ファイルは作成されない

    @component-integration @PV-MCP-DRAWIO_EXPORT-005-002
    Scenario: 出力先の拡張子が大文字の .SVG でも、SVG を作成する
      Given 作業ディレクトリに、draw.io の図がある
      When エージェントが、出力先に `diagram.SVG` を指定して、図を書き出す
      Then 書き出しの結果が、エラーではなく成功になる
      And 出力先のディレクトリに、`diagram.SVG` が作成される

  @PV-MCP-DRAWIO_EXPORT-006
  Rule: drawio_export は、もし icon:// のアイコンが無いなら、ファイルを作成せずにエラーを返す

    @component-integration @PV-MCP-DRAWIO_EXPORT-006-001
    Scenario: 図の参照先のアイコンが無いと、アイコンの名前をエラーで返し、ファイルを作成しない
      Given draw.io の図が、存在しないアイコンを `icon://` で参照している
      When エージェントが、出力先を指定せずに、図を書き出す
      Then 図の参照先のアイコンが無いことを伝えるエラーになる
      And 存在しないアイコンの名前が返る
      And ファイルは作成されない

  @PV-MCP-DRAWIO_EXPORT-008
  Rule: drawio_export は、`.pecotv/.gitignore` が無い間、`.pecotv` の下にファイルを作成すると、`.pecotv` の下のファイルを git の管理の対象から外す

    @component-integration @PV-MCP-DRAWIO_EXPORT-008-001
    Scenario: 図のドラフトを `.pecotv` の下で SVG と PDF に書き出すと、3 つのファイルが `git status` に表示されない
        Given 利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している
        And Git リポジトリに、`.pecotv/.gitignore` が無い
        And Git リポジトリの `.pecotv/work/drawio` に、図のドラフトがある
        When エージェントが、図のドラフトを、同じディレクトリの SVG と PDF に書き出す
        Then 図のドラフト・SVG・PDF が、`git status` に表示されない

  @PV-MCP-DRAWIO_EXPORT-009
  Rule: drawio_export は、.drawio ファイルの icon:// の参照を、アイコンの画像のデータに変換する

    @system-integration @PV-MCP-DRAWIO_EXPORT-009-001
    Scenario: icon:// の参照がある図を書き出すと、アイコンの画像のデータを含む SVG を作成する
        Given draw.io の図が、pecot-visual に同梱のアイコンを `icon://` で参照している
        When エージェントが、出力先を指定せずに、図を書き出す
        Then 作成された SVG では、`icon://` の参照がすべてアイコンの画像のデータに変換されている
