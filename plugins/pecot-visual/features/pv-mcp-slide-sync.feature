Feature: slide_sync

  Slidev のプロジェクトのテーマと、生成ファイルを更新するツールです。v-slidev が、テーマのバージョンを変更した後に使用します。

  @PV-MCP-SLIDE_SYNC-001
  Rule: slide_sync は、slides.md の YAML の誤りで theme を読み取れないと、ファイルを変更せずに slides.md の修正を案内する

    @component-integration @PV-MCP-SLIDE_SYNC-001-001
    Scenario: slides.md のタイトルの引用符を閉じていないと、利用者のレイアウトを削除せずに、修正を案内する
      Given Slidev のプロジェクトに、利用者の作成したレイアウトがある
      And slides.md で、テーマの指定の前の行に、引用符を閉じていないタイトルが記述されている
      When エージェントが、Slidev のプロジェクトを同期する
      Then slides.md のテーマの指定を読み取れないことを伝えるエラーになる
      And slides.md の修正が案内される
      And Slidev のプロジェクトのファイルは変更されない

  @PV-MCP-SLIDE_SYNC-002
  Rule: slide_sync は、package.json に指定したバージョンのテーマを、Slidev のプロジェクトで使用できるようにする

    @system-integration @PV-MCP-SLIDE_SYNC-002-001
    Scenario: テーマのタグを新しいバージョンに変更すると、新しいバージョンのテーマで表示できる
      Given テーマのリポジトリに、タグ v1.0.0 と v1.0.1 がある
      And Slidev のプロジェクトが、タグ v1.0.0 のテーマで作成されている
      And Slidev のプロジェクトに、利用者の作成したページとレイアウトがある
      And package.json のテーマのタグが、作成の後に v1.0.1 に変更されている
      When エージェントが、Slidev のプロジェクトを同期する
      Then Slidev のプロジェクトをビルドすると、v1.0.1 のレイアウトで出力される
      And slides.md・package.json・pages/・layouts/ の内容は変更されない

    @component-integration @PV-MCP-SLIDE_SYNC-002-002
    Scenario: リポジトリを clone した直後で node_modules が無くても、テーマを使用できるようにする
      Given Slidev のプロジェクトに、node_modules が無い
      When エージェントが、Slidev のプロジェクトを同期する
      Then package.json に指定したテーマの名前とバージョンが返る
      And Slidev のプロジェクトから、指定したテーマを読み込める

    @system @PV-MCP-SLIDE_SYNC-002-003
    Scenario: package.json のタグを v1.0.0 から v2.0.0 に変更すると、node_modules のテーマを 2.0.0 にする
      Given テーマのリポジトリに、タグ v1.0.0 と v2.0.0 がある
      And Slidev のプロジェクトが、タグ v1.0.0 のテーマで作成されている
      And package.json のテーマのタグが、作成の後に v2.0.0 に変更されている
      When エージェントが、Slidev のプロジェクトを同期する
      Then package.json に指定したテーマの名前とバージョンが返る
      And Slidev のプロジェクトのテーマのバージョンが 2.0.0 になる

  @PV-MCP-SLIDE_SYNC-007
  Rule: slide_sync は、Slidev のプロジェクトの node_modules を作成し直す

  @PV-MCP-SLIDE_SYNC-008
  Rule: slide_sync は、利用者の作成したファイルを変更しない

  @PV-MCP-SLIDE_SYNC-003
  Rule: slide_sync は、vite.config.ts と start.mjs をプラグインの現在の内容に更新し、更新したファイルの名前を警告で返す

    @component-integration @PV-MCP-SLIDE_SYNC-003-001
    Scenario: 利用者が vite.config.ts を編集していると、現在の内容に更新し、追加の設定を記述するファイルを案内する
      Given 利用者が、vite.config.ts を編集している
      When エージェントが、Slidev のプロジェクトを同期する
      Then vite.config.ts の内容が、新しく作成する Slidev のプロジェクトと同じになる
      And vite.config.ts を更新したことが、警告で返る
      And 警告に、追加の設定を記述するファイルが記載される

  @PV-MCP-SLIDE_SYNC-004
  Rule: slide_sync は、テーマで選択できるレイアウトの一覧と、すべてのページの lint の違反を、成功の結果に含める

    @component-integration @PV-MCP-SLIDE_SYNC-004-001
    Scenario: レイアウトに存在しないプロパティを使用するページがあると、違反の内容を成功の結果で返す
      Given Slidev のプロジェクトのページに、レイアウトに無いプロパティがある
      When エージェントが、Slidev のプロジェクトを同期する
      Then レイアウトに無いプロパティの違反が、ページのパスと一緒に返る
      And 選択できるすべてのレイアウトが返る

  @PV-MCP-SLIDE_SYNC-005
  Rule: slide_sync は、テーマを参照していない Slidev のプロジェクトを変更せずに、テーマの指定の方法をエラーで案内する

    @component-integration @PV-MCP-SLIDE_SYNC-005-001
    Scenario: テーマを参照していないと、利用者のレイアウトを削除せずに、テーマの指定の方法を案内する
      Given Slidev のプロジェクトが、テーマを参照していない
      And Slidev のプロジェクトに、利用者の作成したレイアウトがある
      When エージェントが、Slidev のプロジェクトを同期する
      Then テーマを参照していないことを伝えるエラーになる
      And package.json と slides.md にテーマを指定してから、もう一度同期するよう案内される
      And Slidev のプロジェクトのファイルは変更されない

  @PV-MCP-SLIDE_SYNC-006
  Rule: slide_sync は、もし dir か package.json のテーマの指定に問題があるなら、ファイルを変更せずに、問題ごとの対処の方法をエラーで返す

    @component-integration @PV-MCP-SLIDE_SYNC-006-001
    Scenario: テーマのバージョンを npm のレジストリの形式で指定していると、node_modules を変更せずに、指定の形式を案内する
      Given package.json のテーマのバージョンに、^1.0.0 が指定されている
      And node_modules に、npm でインストールされたテーマがある
      When エージェントが、Slidev のプロジェクトを同期する
      Then テーマの指定の形式に対応していないことを伝えるエラーになる
      And git の URL かローカルのパスでのテーマの指定が案内される
      And Slidev のプロジェクトのファイルは、node_modules も含めて変更されない

    @component-integration @PV-MCP-SLIDE_SYNC-006-002
    Scenario: package.json を JSON として読み取れないと、package.json の修正を案内する
      Given package.json に、JSON の構文の誤りがある
      When エージェントが、Slidev のプロジェクトを同期する
      Then テーマを読み込めないことを伝えるエラーになる
      And JSON の構文の誤りの内容が返る
      And package.json の修正が案内される
      And Slidev のプロジェクトのファイルは変更されない

    @component-integration @PV-MCP-SLIDE_SYNC-006-003
    Scenario: package.json が無いと、package.json の作成を案内する
      Given slides.md に、テーマの名前が指定されている
      And Slidev のプロジェクトに、package.json が無い
      When エージェントが、Slidev のプロジェクトを同期する
      Then テーマを読み込めないことを伝えるエラーになる
      And テーマを指定した package.json の作成が案内される
      And Slidev のプロジェクトのファイルは変更されない

    @system-integration @PV-MCP-SLIDE_SYNC-006-004
    Scenario: リポジトリに存在しないタグを指定していると、タグの名前の確認を案内する
      Given package.json のテーマのタグに、テーマのリポジトリに無い v9.9.9 が指定されている
      When エージェントが、Slidev のプロジェクトを同期する
      Then 指定したタグが無いことを伝えるエラーになる
      And タグの名前の確認が案内される
      And Slidev のプロジェクトのファイルは変更されない

    @component-integration @PV-MCP-SLIDE_SYNC-006-005
    Scenario: 存在しないディレクトリを指定すると、Slidev のプロジェクトの指定を案内する
      Given 指定するディレクトリが存在しない
      When エージェントが、存在しないディレクトリを指定して、Slidev のプロジェクトを同期する
      Then ディレクトリが存在しないことを伝えるエラーになる
      And 作成済みの Slidev のプロジェクトの指定が案内される

    @system @PV-MCP-SLIDE_SYNC-006-006
    Scenario: package.json のタグを、リポジトリに存在しない v1.0.1 に変更すると、タグが無いことを伝えるエラーを返す
      Given テーマのリポジトリに、タグ v1.0.0 だけがある
      And Slidev のプロジェクトが、タグ v1.0.0 のテーマで作成されている
      And package.json のテーマのタグが、作成の後に v1.0.1 に変更されている
      When エージェントが、Slidev のプロジェクトを同期する
      Then 指定したタグが無いことを伝えるエラーになる
      And Slidev のプロジェクトのファイルは変更されない
