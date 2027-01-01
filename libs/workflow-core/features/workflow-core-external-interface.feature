Feature: 外部インタフェース

  @req-workflow-core-external-interface-002
  Rule: スタックし直しと remote のブランチの確認は、指定されたブランチのほかのブランチと、ほかの作業ディレクトリのファイルを変更しない

    @system-integration @scenario-workflow-core-external-interface-001
    Scenario: 親ブランチの作業ディレクトリに未コミットの変更があっても、変更を維持する
      Given 子ブランチの作成の後に、親ブランチにコミットが 1 件追加されている
      And 親ブランチを、別の作業ディレクトリでチェックアウトしている
      And その作業ディレクトリに、未コミットの変更と未追跡のファイルがある
      When ツールが、子ブランチを親ブランチにスタックし直す
      Then スタックし直しが完了する
      And 親ブランチの先頭と、作業ディレクトリの未コミットの変更と未追跡のファイルが、スタックし直す前と一致する

    @system-integration @scenario-workflow-core-external-interface-002
    Scenario: スタックし直しと一緒にほかのブランチを移動する git の設定が有効でも、別のブランチを移動しない
      Given 子ブランチの作成の後に、親ブランチにコミットが 1 件追加されている
      And スタックし直しと一緒にほかのブランチを移動する git の設定が、有効になっている
      And 別のブランチが、子ブランチのコミットを指している
      When ツールが、子ブランチを親ブランチにスタックし直す
      Then スタックし直しが完了する
      And 別のブランチの指すコミットが、スタックし直す前と一致する

    @system-integration @scenario-workflow-core-external-interface-003
    Scenario: remote の親ブランチの先頭を確認しても、手元の追跡ブランチは移動しない
      Given remote の親ブランチに、手元に無いコミットが 1 件追加されている
      When ツールが、remote のブランチの先頭を確認する
      Then 追加されたコミットの SHA が返る
      And 手元の追跡ブランチの指すコミットが、確認の前と一致する

  @req-workflow-core-external-interface-003
  Rule: スタックし直しがコンフリクトすると、コンフリクトしたファイルを返し、続行と中止のどちらもできる状態で停止する

    @system-integration @scenario-workflow-core-external-interface-004
    Scenario: 親ブランチと子ブランチが同じ行を変更していると、コンフリクトしたファイルを返す
      Given 親ブランチと子ブランチが、同じファイルの同じ行を別の内容に変更している
      When ツールが、子ブランチを親ブランチにスタックし直す
      Then スタックし直しが、コンフリクトで停止する
      And コンフリクトしたファイルとして、そのファイルだけが返る
      And 子ブランチの作業ディレクトリだけが、スタックし直しの途中になる

    @system-integration @scenario-workflow-core-external-interface-005
    Scenario: コンフリクトを解決せずに続行すると、もう一度コンフリクトで停止する
      Given スタックし直しが、コンフリクトで停止している
      When ツールが、スタックし直しを続行する
      Then スタックし直しが、コンフリクトで停止する
      And 子ブランチの作業ディレクトリが、スタックし直しの途中のままになる

    @system-integration @scenario-workflow-core-external-interface-006
    Scenario: コンフリクトを解決して続行すると、エディタを起動せずに完了する
      Given スタックし直しが、コンフリクトで停止している
      And コンフリクトが解決されている
      And エディタを起動すると失敗する環境になっている
      When ツールが、スタックし直しを続行する
      Then スタックし直しが完了する
      And 子ブランチのコミットが、親ブランチの先頭の上に元の順に並ぶ
      And 子ブランチの作業ディレクトリが、スタックし直しの途中ではなくなる

    @system-integration @scenario-workflow-core-external-interface-007
    Scenario: スタックし直しを中止すると、子ブランチがスタックし直す前の位置に戻る
      Given スタックし直しが、コンフリクトで停止している
      When ツールが、スタックし直しを中止する
      Then 子ブランチの先頭が、スタックし直す前のコミットになる
      And 作業ディレクトリのブランチが、子ブランチになる
      And 子ブランチの作業ディレクトリが、スタックし直しの途中ではなくなる

  @req-workflow-core-external-interface-004
  Rule: スタックし直しと remote のブランチとの比較は、git がコンフリクトと内容の差のほかの理由で失敗すると、「コンフリクトした」と「異なる」のどちらの結果も返さずに、エラーになる

    @system-integration @scenario-workflow-core-external-interface-008
    Scenario: スタックし直す先のブランチが存在しないと、エラーになる
      Given スタックし直す先のブランチが存在しない
      When ツールが、存在しないブランチに、子ブランチをスタックし直す
      Then git の失敗を示すエラーになる
      And 子ブランチの作業ディレクトリが、スタックし直しの途中にならない

    @system-integration @scenario-workflow-core-external-interface-009
    Scenario: 既にスタックし直しの途中だと、途中の状態を変更せず、エラーになる
      Given スタックし直しが、コンフリクトで停止している
      When ツールが、子ブランチを親ブランチにスタックし直す
      Then git の失敗を示すエラーになる
      And 子ブランチの作業ディレクトリが、スタックし直しの途中のままになる

    @system-integration @scenario-workflow-core-external-interface-010
    Scenario: 比較する remote のブランチが存在しないと、異なると判定せず、エラーになる
      Given 比較する remote のブランチが存在しない
      When ツールが、子ブランチを、存在しない remote のブランチと比較する
      Then git の失敗を示すエラーになる

  @req-workflow-core-external-interface-006
  Rule: 子ブランチを remote のブランチに一致させると、チェックアウトしているブランチを変更せずに、先頭が remote のブランチのコミットになる

    @system-integration @scenario-workflow-core-external-interface-011
    Scenario: 先頭が異なる remote の子ブランチに一致させると、同じコミットになる
      Given 手元の子ブランチの先頭が、remote の子ブランチの先頭と異なる
      When ツールが、手元の子ブランチを remote の子ブランチに一致させる
      Then 手元の子ブランチの先頭が、remote の子ブランチと同じコミットになる
      And 作業ディレクトリのブランチが、子ブランチのままになる

  @req-workflow-core-external-interface-007
  Rule: remote のブランチにだけあるコミットの一覧は、前後の行も含めて同じ変更のコミットが手元にあるものと、base のブランチのコミットを含まない

    @system-integration @scenario-workflow-core-external-interface-012
    Scenario: GitHub が子ブランチを書き換えただけだと、一覧が空になる
      Given 親ブランチが、squash で main にマージされている
      And GitHub が、remote の子ブランチを main の上に書き換えている
      And ツールが、remote から fetch している
      When ツールが、remote の子ブランチにだけあるコミットの一覧を取得する
      Then 一覧が空になる

    @system-integration @scenario-workflow-core-external-interface-013
    Scenario: 書き換えられた remote の子ブランチにコミットが追加されていると、追加されたコミットだけを返す
      Given 親ブランチが、squash で main にマージされている
      And GitHub が、remote の子ブランチを main の上に書き換えている
      And remote の子ブランチに、レビューの提案を適用したコミットが追加されている
      And ツールが、remote から fetch している
      When ツールが、remote の子ブランチにだけあるコミットの一覧を取得する
      Then 一覧が、レビューの提案を適用したコミットの 1 件になる

    @system-integration @scenario-workflow-core-external-interface-014
    Scenario: 書き換えられていない remote の子ブランチにコミットが追加されていると、追加されたコミットだけを返す
      Given remote の子ブランチに、レビューの提案を適用したコミットが追加されている
      And remote の親ブランチにも、新しいコミットがある
      And ツールが、remote から fetch している
      When ツールが、remote の子ブランチにだけあるコミットの一覧を取得する
      Then 一覧が、レビューの提案を適用したコミットの 1 件になる

    @system-integration @scenario-workflow-core-external-interface-015
    Scenario: 親ブランチの修正が子ブランチの変更の近くの行にあると、スタックし直す前は、書き換えられたコミットを一覧に含む
      Given 子ブランチがファイルの 8 行目を、親ブランチの修正が同じファイルの 5 行目を変更している
      And 親ブランチが、squash で main にマージされている
      And GitHub が、remote の子ブランチを main の上に書き換えている
      And ツールが、remote から fetch している
      When ツールが、remote の子ブランチにだけあるコミットの一覧を取得する
      Then 一覧が、GitHub が書き換えたコミットの 1 件になる

    @system-integration @scenario-workflow-core-external-interface-016
    Scenario: 親ブランチの修正が子ブランチの変更の近くの行にあっても、スタックし直した後は一覧が空になる
      Given 子ブランチがファイルの 8 行目を、親ブランチの修正が同じファイルの 5 行目を変更している
      And 親ブランチが、squash で main にマージされている
      And GitHub が、remote の子ブランチを main の上に書き換えている
      And ツールが、remote から fetch している
      And 子ブランチを、remote の main にスタックし直している
      When ツールが、remote の子ブランチにだけあるコミットの一覧を取得する
      Then 一覧が空になる

  @req-workflow-core-external-interface-008
  Rule: remote のブランチを置き換える push は、remote のブランチの先頭が、ツールが確認した commit のときだけ実行する。先頭が異なると、remote を変更せずに拒否を返す

    @system-integration @scenario-workflow-core-external-interface-017
    Scenario: remote の子ブランチの先頭が、ツールが確認したコミットと一致すると、remote の子ブランチを置き換える
      Given 子ブランチをスタックし直している
      And remote の子ブランチの先頭が、ツールが確認したコミットと一致する
      When ツールが、子ブランチを push する
      Then push が成功する
      And remote の子ブランチの先頭が、手元の子ブランチと同じコミットになる

    @system-integration @scenario-workflow-core-external-interface-018
    Scenario: remote の子ブランチの先頭が、ツールが確認したコミットと異なると、push を拒否する
      Given 子ブランチに、push していないコミットがある
      And remote の子ブランチの先頭が、ツールが確認したコミットと異なる
      When ツールが、子ブランチを push する
      Then push が拒否される
      And remote の子ブランチの先頭が、push の前と一致する

  @req-workflow-core-external-interface-009
  Rule: remote のブランチの確認は、ブランチが無い場合と、remote に接続できない場合を区別する

    @system-integration @scenario-workflow-core-external-interface-019
    Scenario: remote にブランチがあると、先頭の SHA を返す
      Given 先頭を確認するブランチが、remote にある
      When ツールが、remote のブランチの先頭を確認する
      Then remote に接続できたことと、先頭の SHA が返る

    @system-integration @scenario-workflow-core-external-interface-020
    Scenario: remote にブランチが無いと、接続できたことだけを返す
      Given 先頭を確認するブランチが、remote に無い
      When ツールが、remote のブランチの先頭を確認する
      Then remote に接続できたことだけが返る

    @system-integration @scenario-workflow-core-external-interface-021
    Scenario: remote に接続できないと、接続できないことを返す
      Given ツールが、remote に接続できない
      When ツールが、remote のブランチの先頭を確認する
      Then remote に接続できないことが返る

  @req-workflow-core-external-interface-010
  Rule: remote からの fetch が失敗すると、git のエラーメッセージを返す

    @system-integration @scenario-workflow-core-external-interface-022
    Scenario: 存在しない remote から fetch すると、remote の名前を含むエラーメッセージを返す
      Given fetch する remote が存在しない
      When ツールが、remote から fetch する
      Then fetch が失敗する
      And git のエラーメッセージに、remote の名前が含まれる

  @req-workflow-core-external-interface-011
  Rule: ブランチの先頭の SHA は、ブランチが存在しないと、エラーではなく「無い」になる

    @system-integration @scenario-workflow-core-external-interface-023
    Scenario: ブランチが存在すると、先頭の SHA を返す
      Given SHA を取得するブランチが存在する
      When ツールが、ブランチの先頭の SHA を取得する
      Then ブランチの先頭の SHA が返る

    @system-integration @scenario-workflow-core-external-interface-024
    Scenario: ブランチが存在しないと、「無い」を返す
      Given SHA を取得するブランチが存在しない
      When ツールが、ブランチの先頭の SHA を取得する
      Then 「無い」が返る

  @req-workflow-core-external-interface-012
  Rule: 2 つのブランチの共通の祖先は、共通のコミットが存在しないと、エラーではなく「無い」になる

    @system-integration @scenario-workflow-core-external-interface-025
    Scenario: 共通のコミットがあると、共通の祖先を返す
      Given 子ブランチが、main の先頭のコミットを含む
      When ツールが、子ブランチと main の共通の祖先を取得する
      Then main の先頭の SHA が返る

    @system-integration @scenario-workflow-core-external-interface-026
    Scenario: 共通のコミットが無いと、「無い」を返す
      Given 子ブランチと main に、共通のコミットが無い
      When ツールが、子ブランチと main の共通の祖先を取得する
      Then 「無い」が返る

  @req-workflow-core-external-interface-014
  Rule: プロジェクトのルートは、CLAUDE_PROJECT_DIR、作業ディレクトリの Git リポジトリのルートの順序で決定する

    @component @scenario-workflow-core-external-interface-027
    Scenario: CLAUDE_PROJECT_DIR があると、Git リポジトリのルートより優先する
      Given 作業ディレクトリが、Git リポジトリのルートになっている
      And CLAUDE_PROJECT_DIR が、別のディレクトリを指している
      When ツールが、プロジェクトのルートを取得する
      Then CLAUDE_PROJECT_DIR のディレクトリが返る

    @system-integration @scenario-workflow-core-external-interface-028
    Scenario: CLAUDE_PROJECT_DIR が無いと、作業ディレクトリの Git リポジトリのルートを返す
      Given CLAUDE_PROJECT_DIR が無い
      And 作業ディレクトリが、Git リポジトリのサブディレクトリになっている
      When ツールが、プロジェクトのルートを取得する
      Then 作業ディレクトリの Git リポジトリのルートが返る

    @system-integration @scenario-workflow-core-external-interface-029
    Scenario: git のフックの中で git が別のリポジトリを指していても、作業ディレクトリの Git リポジトリのルートを返す
      Given CLAUDE_PROJECT_DIR が無い
      And 作業ディレクトリが、Git リポジトリのルートになっている
      And git のフックの環境が、別の Git リポジトリを指している
      When ツールが、プロジェクトのルートを取得する
      Then 作業ディレクトリの Git リポジトリのルートが返る

    @system-integration @scenario-workflow-core-external-interface-030
    Scenario: どちらからも決定できないと、対処方法を示すエラーになる
      Given CLAUDE_PROJECT_DIR が無い
      And 作業ディレクトリが、Git リポジトリではない
      When ツールが、プロジェクトのルートを取得する
      Then Git リポジトリの中で実行するか、CLAUDE_PROJECT_DIR を設定するよう案内される

  @req-workflow-core-external-interface-015
  Rule: remote へ接続する git の操作は、端末での認証の情報の入力を利用者に要求せず、入力を待たずに失敗する

    @system-integration @scenario-workflow-core-external-interface-031
    Scenario: remote が認証を要求すると、入力を待たずに fetch が失敗する
      Given remote が、ユーザー名とパスワードを要求する
      And git に、認証の情報を取得する方法が設定されていない
      When ツールが、remote から fetch する
      Then 入力を待たずに、fetch が失敗する
      And git のエラーメッセージに、端末での入力を無効にしている説明が含まれる

  @req-workflow-core-external-interface-016
  Rule: workflow-core は、もし GitHub の API の要求が失敗したなら、認証の失敗・対象が無い・レート制限・そのほかの API の失敗を区別して返す

    @component-integration @scenario-workflow-core-external-interface-032
    Scenario Outline: GitHub が「<GitHub の応答>」と応答すると、「<失敗の種別>」を返す
      Given GitHub が、「<GitHub の応答>」と応答する
      When ツールが、GitHub からブランチを読み取る
      Then 失敗の種別が「<失敗の種別>」になる

      Examples:
        | GitHub の応答                                | 失敗の種別           |
        | トークンが正しくない                         | 認証の失敗           |
        | 対象が見つからない                           | 対象が無い           |
        | 要求が多すぎる                               | レート制限           |
        | API の利用の上限を超えたので、許可しない     | レート制限           |
        | トークンの権限が足りないので、許可しない     | そのほかの API の失敗 |
        | GitHub のサーバでエラーが発生した            | そのほかの API の失敗 |

    @component-integration @scenario-workflow-core-external-interface-033
    Scenario: GitHub のエラーメッセージに 401 の数字が含まれていても、認証の失敗にしない
      Given GitHub が、エラーの種類を示さずに、401 の数字を含むエラーメッセージを返す
      When ツールが、GitHub から Issue を読み取る
      Then 失敗の種別が「そのほかの API の失敗」になる

    @component-integration @scenario-workflow-core-external-interface-034
    Scenario: 短い時間に Issue を読み取りすぎて GitHub に拒否されると、「レート制限」を返す
      Given GitHub が、「短い時間の要求が多すぎるので、許可しない」と応答する
      When ツールが、GitHub から Issue を読み取る
      Then 失敗の種別が「レート制限」になる
