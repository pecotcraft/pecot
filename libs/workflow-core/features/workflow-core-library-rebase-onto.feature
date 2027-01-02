Feature: Rebase branch

  `rebaseOnto()`

  ブランチを、別のブランチの上にスタックし直す関数です。ツール `pr_restack` が、親の PR の更新かマージの後に使用します。

  @WORKFLOW_CORE-LIBRARY-REBASE_ONTO-001
  Rule: スタックし直しは、指定されたブランチのほかのブランチと、ほかの作業ディレクトリのファイルを変更しない

    @system-integration @WORKFLOW_CORE-LIBRARY-REBASE_ONTO-001-001
    Scenario: 親ブランチの作業ディレクトリに未コミットの変更があっても、変更を維持する
      Given 子ブランチの作成の後に、親ブランチにコミットが 1 件追加されている
      And 親ブランチを、別の作業ディレクトリでチェックアウトしている
      And その作業ディレクトリに、未コミットの変更と未追跡のファイルがある
      When ツールが、子ブランチを親ブランチにスタックし直す
      Then スタックし直しが完了する
      And 親ブランチの先頭と、作業ディレクトリの未コミットの変更と未追跡のファイルが、スタックし直す前と一致する

    @system-integration @WORKFLOW_CORE-LIBRARY-REBASE_ONTO-001-002
    Scenario: スタックし直しと一緒にほかのブランチを移動する git の設定が有効でも、別のブランチを移動しない
      Given 子ブランチの作成の後に、親ブランチにコミットが 1 件追加されている
      And スタックし直しと一緒にほかのブランチを移動する git の設定が、有効になっている
      And 別のブランチが、子ブランチのコミットを指している
      When ツールが、子ブランチを親ブランチにスタックし直す
      Then スタックし直しが完了する
      And 別のブランチの指すコミットが、スタックし直す前と一致する

  @WORKFLOW_CORE-LIBRARY-REBASE_ONTO-002
  Rule: スタックし直しがコンフリクトすると、コンフリクトしたファイルを返し、続行と中止のどちらもできる状態で停止する

    @system-integration @WORKFLOW_CORE-LIBRARY-REBASE_ONTO-002-001
    Scenario: 親ブランチと子ブランチが同じ行を変更していると、コンフリクトしたファイルを返す
      Given 親ブランチと子ブランチが、同じファイルの同じ行を別の内容に変更している
      When ツールが、子ブランチを親ブランチにスタックし直す
      Then スタックし直しが、コンフリクトで停止する
      And コンフリクトしたファイルとして、そのファイルだけが返る
      And 子ブランチの作業ディレクトリだけが、スタックし直しの途中になる

    @system-integration @WORKFLOW_CORE-LIBRARY-REBASE_ONTO-002-002
    Scenario: コンフリクトを解決せずに続行すると、もう一度コンフリクトで停止する
      Given スタックし直しが、コンフリクトで停止している
      When ツールが、スタックし直しを続行する
      Then スタックし直しが、コンフリクトで停止する
      And 子ブランチの作業ディレクトリが、スタックし直しの途中のままになる

    @system-integration @WORKFLOW_CORE-LIBRARY-REBASE_ONTO-002-003
    Scenario: コンフリクトを解決して続行すると、エディタを起動せずに完了する
      Given スタックし直しが、コンフリクトで停止している
      And コンフリクトが解決されている
      And エディタを起動すると失敗する環境になっている
      When ツールが、スタックし直しを続行する
      Then スタックし直しが完了する
      And 子ブランチのコミットが、親ブランチの先頭の上に元の順に並ぶ
      And 子ブランチの作業ディレクトリが、スタックし直しの途中ではなくなる

    @system-integration @WORKFLOW_CORE-LIBRARY-REBASE_ONTO-002-004
    Scenario: スタックし直しを中止すると、子ブランチがスタックし直す前の位置に戻る
      Given スタックし直しが、コンフリクトで停止している
      When ツールが、スタックし直しを中止する
      Then 子ブランチの先頭が、スタックし直す前のコミットになる
      And 作業ディレクトリのブランチが、子ブランチになる
      And 子ブランチの作業ディレクトリが、スタックし直しの途中ではなくなる

  @WORKFLOW_CORE-LIBRARY-REBASE_ONTO-003
  Rule: スタックし直しは、もし git がコンフリクトのほかの理由で失敗したなら、「コンフリクトした」の結果を返さずに、エラーになる

    @system-integration @WORKFLOW_CORE-LIBRARY-REBASE_ONTO-003-001
    Scenario: スタックし直す先のブランチが存在しないと、エラーになる
      Given スタックし直す先のブランチが存在しない
      When ツールが、存在しないブランチに、子ブランチをスタックし直す
      Then git の失敗を示すエラーになる
      And 子ブランチの作業ディレクトリが、スタックし直しの途中にならない

    @system-integration @WORKFLOW_CORE-LIBRARY-REBASE_ONTO-003-002
    Scenario: 既にスタックし直しの途中だと、途中の状態を変更せず、エラーになる
      Given スタックし直しが、コンフリクトで停止している
      When ツールが、子ブランチを親ブランチにスタックし直す
      Then git の失敗を示すエラーになる
      And 子ブランチの作業ディレクトリが、スタックし直しの途中のままになる
