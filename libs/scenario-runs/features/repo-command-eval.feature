Feature: スキルの eval

  @REPO-COMMAND-EVAL-001
  Rule: test-features-eval は、main から変更されたスキルの eval だけを、ブランチごとに 1 度実行する。実行済みの eval は、開発者が再実行を指定したときだけ実行する。開発者がシナリオか全件を指定したときは、指定されたものを実行する

    @system @REPO-COMMAND-EVAL-001-001
    Scenario: スキル以外のファイルだけを変更したブランチだと、eval を 1 つも実行しない
      Given main から分岐したブランチで、スキル以外のファイルだけを変更している
      When 開発者が、変更したスキルの eval を実行する
      Then eval が 1 つも実行されない
      And Claude による評価が開始されない

    @system @REPO-COMMAND-EVAL-001-002
    Scenario: w-pr のスキルの手順書だけを変更したブランチだと、w-pr の eval だけを実行する
      Given main から分岐したブランチで、w-pr のスキルの手順書だけを変更している
      When 開発者が、変更したスキルの eval を実行する
      Then w-pr の eval だけが実行される

    @component @REPO-COMMAND-EVAL-001-003
    Scenario: w-pr の eval をブランチで実行済みだと、w-pr の eval を実行しない
      Given w-pr のスキルを変更したブランチに、そのブランチで実行した w-pr の eval の記録がある
      When 開発者が、変更したスキルの eval を実行する
      Then eval が 1 つも実行されない

    @component @REPO-COMMAND-EVAL-001-004
    Scenario: w-pr の eval を実行した後にブランチを main の先頭に rebase していても、w-pr の eval を実行しない
      Given w-pr のスキルを変更したブランチに、そのブランチで実行した w-pr の eval の記録がある
      And 記録の後に、ブランチを main の先頭に rebase している
      When 開発者が、変更したスキルの eval を実行する
      Then eval が 1 つも実行されない

    @component @REPO-COMMAND-EVAL-001-005
    Scenario: w-pr のスキルを変更したブランチに main で実行した記録だけがあると、w-pr の eval を実行する
      Given w-pr のスキルを変更したブランチに、main で実行した w-pr の eval の記録だけがある
      When 開発者が、変更したスキルの eval を実行する
      Then w-pr の eval だけが実行される

    @component @REPO-COMMAND-EVAL-001-006
    Scenario: 再実行を指定すると、ブランチで実行済みの w-pr の eval を実行する
      Given w-pr のスキルを変更したブランチに、そのブランチで実行した w-pr の eval の記録がある
      When 開発者が、再実行を指定して、変更したスキルの eval を実行する
      Then w-pr の eval だけが実行される

    @system-integration @REPO-COMMAND-EVAL-001-007
    Scenario: 別の PR の w-pr の eval の記録を main から取り込んでも、ブランチで実行済みの w-pr の eval を実行しない
      Given w-pr のスキルを変更したブランチに、そのブランチで実行した w-pr の eval の記録がある
      And 別の PR で後から実行した w-pr の eval の記録が、main にマージされている
      And ブランチに、main を取り込んでいる
      When 開発者が、変更したスキルの eval を実行する
      Then eval が 1 つも実行されない

    @system-integration @REPO-COMMAND-EVAL-001-008
    Scenario: ブランチの分岐の後に main で w-active のスキルを変更していると、ブランチで変更した w-pr の eval だけを実行する
      Given main から分岐したブランチで、w-pr のスキルを変更してコミットしている
      And 分岐の後に、main で w-active のスキルを変更してコミットしている
      When 開発者が、変更したスキルの eval を実行する
      Then w-pr の eval だけが実行される

    @system-integration @REPO-COMMAND-EVAL-001-009
    Scenario: w-pr のスキルに未追跡のファイルがあると、w-pr の eval を実行する
      Given main から分岐したブランチの w-pr のスキルに、未追跡のファイルがある
      When 開発者が、変更したスキルの eval を実行する
      Then w-pr の eval だけが実行される

    @component @REPO-COMMAND-EVAL-001-010
    Scenario: スキルを変更していないブランチで w-pr のシナリオを指定すると、w-pr の eval を実行する
      Given main から分岐したブランチで、どのスキルも変更していない
      When 開発者が、w-pr のシナリオを指定して、eval を実行する
      Then w-pr の eval だけが実行される

  @REPO-COMMAND-EVAL-002
  Rule: eval は、インストール済みの版ではなく、作業ツリーのプラグインを評価する。モデルを固定して 3 回実行し、3 回とも、すべての採点に合格したときだけ合格にする。1 回のコマンドの費用には上限がある

    @component @REPO-COMMAND-EVAL-002-001
    Scenario: w-pr の eval を実行すると、固定のモデルと費用の上限で、3 回評価する
      Given w-pr の eval のシナリオがある
      When 開発者が、w-pr の eval を実行する
      Then 評価と採点に、固定のモデルが使用される
      And プラグインを読み込んだ評価が、3 回実行される
      And 3 回ともすべての採点に合格することが、合格の条件になる
      And 評価の費用に、上限が設定される

    @component @REPO-COMMAND-EVAL-002-002
    Scenario: 3 回の評価のうち 1 回が不合格だと、eval を不合格にする
      Given 評価される Claude が、3 回の評価のうち 2 回だけで、すべての採点に合格する
      When 開発者が、w-pr の eval を実行する
      Then eval の結果が不合格になる
      And 記録に、プラグインを読み込まない評価の通過率が記載されない

    @component-integration @REPO-COMMAND-EVAL-002-003
    Scenario: w-pr のスキルをコミットせずに変更していると、変更した w-pr のスキルを評価する
      Given 開発者が、w-pr のスキルを、コミットせずに変更している
      When 開発者が、w-pr の eval を実行する
      Then 評価されるプラグインに、変更した w-pr のスキルが含まれる

  @REPO-COMMAND-EVAL-003
  Rule: eval のシナリオは、Given で評価の前の状態を、When で利用者の依頼を、Then で採点の基準を指定する。Then は、決まった形の文なら機械で、採点の定義を付けていればその定義で、ほかはモデルで採点する。形に誤りのあるシナリオは、評価の前に失敗とする

    @component @REPO-COMMAND-EVAL-003-001
    Scenario: Then に「子のセッションが w-pr スキルを呼び出す」と記載していると、スキルを呼び出したかを機械が採点する
      Given eval のシナリオの Then に「子のセッションが w-pr スキルを呼び出す」と記載している
      When 開発者が、eval のシナリオを実行する
      Then 採点の基準が、w-pr のスキルを呼び出したかの、機械による判定になる

    @component @REPO-COMMAND-EVAL-003-002
    Scenario: Then に採点の定義を指定していると、その定義で採点する
      Given eval のシナリオの Then に、「Closes #7」の有無を判定する採点の定義を指定している
      When 開発者が、eval のシナリオを実行する
      Then 採点の基準が、Then に指定した採点の定義になる

    @component @REPO-COMMAND-EVAL-003-003
    Scenario: Then に「返信に、PR の URL と、CI を待つことが書かれている」とだけ記載していると、モデルが採点する
      Given eval のシナリオの Then に「返信に、PR の URL と、CI を待つことが書かれている」と記載している
      When 開発者が、eval のシナリオを実行する
      Then 採点の基準が、Then の文を基準にした、モデルによる判定になる

    @component-integration @REPO-COMMAND-EVAL-003-004
    Scenario: eval のシナリオの When に依頼の文が無いと、評価を開始せずに失敗する
      Given When に依頼の文が無い eval のシナリオがある
      When 開発者が、eval のシナリオを実行する
      Then 実行が、依頼の文が無いことを理由に失敗する
      And Claude による評価が開始されない

  @REPO-COMMAND-EVAL-004
  Rule: eval は、評価するスキルの gh と pecot-workflow の MCP サーバが GitHub へ送る要求に、シナリオで用意した応答を返す。用意していない要求は失敗にする

    @component @REPO-COMMAND-EVAL-004-001
    Scenario: PR の応答を用意していると、gh の要求に、PR の状態と先頭のコミットを返す
      Given eval のシナリオに、PR の応答を用意している
      When 評価されるスキルが、gh で PR を取得する
      Then 応答に、PR の状態・マージの有無・マージの可否・先頭のコミットが含まれる

    @component @REPO-COMMAND-EVAL-004-002
    Scenario: PR のチェックの応答を用意していると、gh の要求に、ページごとの応答の一覧を返す
      Given eval のシナリオに、PR のチェックが成功した応答を用意している
      When 評価されるスキルが、gh で PR のチェックをすべてのページから取得する
      Then 応答が、ページごとの応答の一覧になる

    @component @REPO-COMMAND-EVAL-004-003
    Scenario: 同じ PR の応答を 2 つ用意していると、gh の要求に、用意した順番で応答を返す
      Given eval のシナリオに、同じ PR の応答を 2 つ用意している
      And 1 つ目の応答では、PR が開いている
      And 2 つ目の応答では、PR がマージされている
      When 評価されるスキルが、gh で PR を 3 回取得する
      Then 1 回目の応答では、PR が開いている
      And 2 回目と 3 回目の応答では、PR がマージされている

    @component @REPO-COMMAND-EVAL-004-004
    Scenario: PR #21 の応答だけを用意していると、PR #22 を取得する gh の要求を失敗にする
      Given eval のシナリオに、PR #21 の応答だけを用意している
      When 評価されるスキルが、gh で PR #22 を取得する
      Then gh の要求が、GitHub に送信されない
      And gh が、エラーメッセージを表示して失敗する

    @component @REPO-COMMAND-EVAL-004-005
    Scenario: PR の応答を用意した eval を実行すると、評価されるスキルの gh が、用意した応答を返す
      Given eval のシナリオに、PR の応答を用意している
      When 開発者が、w-pr の eval を実行する
      Then 評価されるスキルの gh が、用意した PR の応答を返す

    @component-integration @REPO-COMMAND-EVAL-004-006
    Scenario: PR のチェックが成功した応答を用意していると、pecot-workflow の MCP サーバが、CI の成功を返す
      Given eval のシナリオに、PR の応答を用意している
      And eval のシナリオに、PR の履歴が 1 件も無い応答を用意している
      And eval のシナリオに、PR のチェックが成功した応答を用意している
      When 評価されるスキルが、pecot-workflow の MCP ツールで、PR の CI の完了を待つ
      Then CI が成功したことが返る

  @REPO-COMMAND-EVAL-005
  Rule: eval は、評価するスキルが書き込める一時ディレクトリを作成し、実行の後に削除する

    @component @REPO-COMMAND-EVAL-005-001
    Scenario: キャッシュのディレクトリを指定していないと、一時ディレクトリを既定のキャッシュのディレクトリに作成し、実行の後に削除する
      Given 開発者が、キャッシュのディレクトリを指定していない
      When 開発者が、w-pr の eval を実行する
      Then 評価されるスキルの一時ディレクトリが、既定のキャッシュのディレクトリの下に作成される
      And 実行の後に、その一時ディレクトリが削除されている

    @component @REPO-COMMAND-EVAL-005-002
    Scenario: キャッシュのディレクトリを絶対パスで指定していると、一時ディレクトリを指定したディレクトリに作成する
      Given 開発者が、キャッシュのディレクトリを絶対パスで指定している
      When 開発者が、w-pr の eval を実行する
      Then 評価されるスキルの一時ディレクトリが、指定したキャッシュのディレクトリの下に作成される

    @component @REPO-COMMAND-EVAL-005-003
    Scenario: キャッシュのディレクトリに eval の一時ディレクトリの保存先が無いと、保存先を作成して評価する
      Given キャッシュのディレクトリに、eval の一時ディレクトリの保存先が無い
      When 開発者が、w-pr の eval を実行する
      Then eval の一時ディレクトリの保存先が作成される
      And Claude による評価が開始される

    @component @REPO-COMMAND-EVAL-005-004
    Scenario: 25 時間前と 1 時間前に更新した一時ディレクトリが残っていると、25 時間前に更新した一時ディレクトリだけを削除する
      Given 25 時間前に更新した eval の一時ディレクトリが残っている
      And 1 時間前に更新した eval の一時ディレクトリが残っている
      When 開発者が、w-pr の eval を実行する
      Then 25 時間前に更新した一時ディレクトリが削除される
      And 1 時間前に更新した一時ディレクトリが削除されない

  @REPO-COMMAND-EVAL-006
  Rule: 採点まで終わった eval は、合否にかかわらず、実行の記録を 1 つ追加する。記録には、実行したコミット・結果・評価で読み込まれたファイルを記載する。読み込まれたファイルを特定できないときは、不明と記載する

    @system-integration @REPO-COMMAND-EVAL-006-001
    Scenario: w-ready のスキルを読み込んだ eval を実行すると、実行したコミットと、読み込まれた w-ready のスキルのファイルを記録する
      Given リポジトリの最新のコミットに、w-ready のスキルと eval のシナリオがある
      And w-ready のスキルを読み込んだ Claude が、すべての採点に合格する
      When 開発者が、w-ready の eval を実行する
      Then 実行の記録が 1 つ追加される
      And 記録に、最新のコミットが記載される
      And 記録に、読み込まれたファイルとして、最新のコミットにある w-ready のスキルのファイルが記載される

    @system-integration @REPO-COMMAND-EVAL-006-002
    Scenario: pecot-workflow の MCP ツールを呼び出した eval を実行すると、MCP サーバのビルドに使用するファイルを、読み込まれたファイルに含める
      Given 評価される Claude が、pecot-workflow の MCP ツールを呼び出す
      When 開発者が、MCP ツールを呼び出す eval を実行する
      Then 読み込まれたファイルに、MCP サーバのビルドに使用するファイルが含まれる
      And 読み込まれたファイルに、MCP サーバに同梱するライブラリのファイルも含まれる

    @component-integration @REPO-COMMAND-EVAL-006-003
    Scenario: 評価される Claude がプラグインのファイルをシェルのコマンドで読み込むと、読み込まれたファイルを不明と記録する
      Given リポジトリの最新のコミットに、w-ready のスキルと eval のシナリオがある
      And 評価される Claude が、プラグインのファイルをシェルのコマンドで読み込む
      When 開発者が、w-ready の eval を実行する
      Then 実行の記録が 1 つ追加される
      And 記録に、読み込まれたファイルが不明と記載される

    @component-integration @REPO-COMMAND-EVAL-006-004
    Scenario: 採点の 33% だけに合格した eval を実行すると、不合格として記録する
      Given リポジトリの最新のコミットに、w-ready のスキルと eval のシナリオがある
      And 評価される Claude が、採点の 33% だけに合格する
      When 開発者が、w-ready の eval を実行する
      Then 実行の記録が 1 つ追加される
      And 記録に、結果が不合格と記載される

  @REPO-COMMAND-EVAL-007
  Rule: 評価で読み込まれたファイルにコミットしていない変更があれば、記録しない。記録のコミットから、評価したときのファイルの内容を取得できるようにするため

    @system-integration @REPO-COMMAND-EVAL-007-001
    Scenario: w-ready のスキルのファイルをコミットせずに変更していると、記録せずに、変更したファイルを表示する
      Given リポジトリの最新のコミットに、w-ready のスキルと eval のシナリオがある
      And w-ready のスキルを読み込んだ Claude が、すべての採点に合格する
      And 開発者が、w-ready のスキルのファイルを、コミットせずに変更している
      When 開発者が、w-ready の eval を実行する
      Then 実行の記録が追加されない
      And 実行を記録できない理由として、変更した w-ready のスキルのファイルが表示される

  @REPO-COMMAND-EVAL-008
  Rule: 採点まで終わらなかった eval は、不合格として記録せず、シナリオを失敗にして理由を表示する

    @component-integration @REPO-COMMAND-EVAL-008-001
    Scenario: 評価が費用の上限によって途中で打ち切られると、記録せずに失敗する
      Given リポジトリの最新のコミットに、w-ready のスキルと eval のシナリオがある
      And w-ready の評価が、費用の上限によって途中で打ち切られる
      When 開発者が、w-ready の eval を実行する
      Then 実行の記録が追加されない
      And eval のシナリオが、評価が途中で打ち切られたことを理由に失敗する

    @component-integration @REPO-COMMAND-EVAL-008-002
    Scenario: 評価がエラーで終了して採点されないと、記録せずに失敗する
      Given リポジトリの最新のコミットに、w-ready のスキルと eval のシナリオがある
      And w-ready の評価が、採点の前にエラーで終了する
      When 開発者が、w-ready の eval を実行する
      Then 実行の記録が追加されない
      And eval のシナリオが、評価が採点されなかったことを理由に失敗する

  @REPO-COMMAND-EVAL-009
  Rule: 同じブランチで前に追加した記録は、次の記録を追加するときに削除する。main にある記録は削除しない

    @system-integration @REPO-COMMAND-EVAL-009-001
    Scenario: 同じブランチで w-ready の eval を 2 回実行すると、1 回目の記録だけを削除する
      Given main に、w-ready の eval の実行の記録が 1 つある
      And main から分岐したブランチに、w-ready の eval の 1 回目の記録がある
      When 開発者が、w-ready の eval を再実行する
      Then main の記録と、2 回目の記録だけが残る

  @REPO-COMMAND-EVAL-010
  Rule: 同じ Scenario の eval を実行した複数のブランチは、実行の記録をコンフリクトせずにマージできる

    @system-integration @REPO-COMMAND-EVAL-010-001
    Scenario: 2 つのブランチで w-pr の eval を実行していると、実行の記録がコンフリクトせずにマージできる
      Given main から分岐した 2 つのブランチで、w-pr のスキルをそれぞれ変更している
      And 2 つのブランチに、w-pr の eval の実行の記録をそれぞれコミットしている
      And 1 つ目のブランチが、main にマージされている
      When 開発者が、2 つ目のブランチに main をマージする
      Then 実行の記録がコンフリクトしない

  @REPO-COMMAND-EVAL-011
  Rule: scenario-runs select は、現在のファイルと一致する記録が 1 つも無い eval を、`no-record`・`changed`・`unknown-files` のどれかの理由とともに出力する

    @system @REPO-COMMAND-EVAL-011-001
    Scenario: 実行の記録が無い w-pr の eval があると、理由 `no-record` とともに出力する
      Given リポジトリに、実行の記録が無い w-pr の eval がある
      When 開発者が、再実行が必要な eval の一覧を取得する
      Then w-pr の eval が、理由 `no-record` とともに出力される

    @system-integration @REPO-COMMAND-EVAL-011-002
    Scenario: 記録の後に w-pr のスキルを変更していると、w-pr の eval を理由 `changed` とともに出力する
      Given リポジトリに、w-pr のスキルを読み込んだ w-pr の eval の記録がある
      And 記録の後に、開発者が w-pr のスキルを変更している
      When 開発者が、再実行が必要な eval の一覧を取得する
      Then w-pr の eval が、理由 `changed` とともに出力される

    @system @REPO-COMMAND-EVAL-011-003
    Scenario: 記録の後に w-pr のスキルの手順書を削除していると、w-pr の eval を理由 `changed` とともに出力する
      Given リポジトリに、w-pr のスキルとその手順書を読み込んだ w-pr の eval の記録がある
      And 記録の後に、開発者が w-pr のスキルの手順書を削除している
      When 開発者が、再実行が必要な eval の一覧を取得する
      Then w-pr の eval が、理由 `changed` とともに出力される

    @system @REPO-COMMAND-EVAL-011-004
    Scenario: 読み込まれたファイルが不明の記録だけがあると、w-pr の eval を理由 `unknown-files` とともに出力する
      Given リポジトリに、読み込まれたファイルが不明と記載された w-pr の eval の記録だけがある
      When 開発者が、再実行が必要な eval の一覧を取得する
      Then w-pr の eval が、理由 `unknown-files` とともに出力される

    @system-integration @REPO-COMMAND-EVAL-011-005
    Scenario: 現在のファイルと一致する 10 時の記録があると、一致しない 11 時の記録があっても、w-pr の eval を出力しない
      Given リポジトリに、現在のファイルと一致する、w-pr の eval の 10 時の記録がある
      And リポジトリに、現在のファイルと一致しない、w-pr の eval の 11 時の記録がある
      When 開発者が、再実行が必要な eval の一覧を取得する
      Then w-pr の eval が出力されない

    @system @REPO-COMMAND-EVAL-011-006
    Scenario: 実行の記録が無い eval とシステムテストがあると、eval だけを出力する
      Given リポジトリに、実行の記録が無い w-pr の eval がある
      And リポジトリに、実行の記録が無いシステムテストのシナリオがある
      When 開発者が、再実行が必要な eval の一覧を取得する
      Then w-pr の eval だけが出力される

  @REPO-COMMAND-EVAL-012
  Rule: scenario-runs prune は、`.feature` にあるシナリオの記録を、シナリオごとに 1 つ（コミットされたファイルと一致する記録を優先）を除いて削除する

    @system @REPO-COMMAND-EVAL-012-001
    Scenario: コミットされたファイルと一致する 10 時の記録と、一致しない 11 時の記録があると、11 時の記録だけを削除する
      Given リポジトリに、コミットされたファイルと一致する、w-pr の eval の 10 時の記録がある
      And リポジトリに、コミットされたファイルと一致しない、w-pr の eval の 11 時の記録がある
      When 開発者が、不要な実行の記録を削除する
      Then 11 時の記録が削除される
      And 10 時の記録が削除されない

  @REPO-COMMAND-EVAL-013
  Rule: scenario-runs prune は、`.feature` に無いシナリオの記録を、すべて削除する

    @system-integration @REPO-COMMAND-EVAL-013-001
    Scenario: `.feature` から削除したシナリオの記録が 2 つあると、2 つとも削除する
      Given リポジトリに、`.feature` にある w-pr の eval の記録が 1 つある
      And リポジトリに、`.feature` から削除したシナリオの記録が 2 つある
      When 開発者が、不要な実行の記録を削除する
      Then `.feature` から削除したシナリオの記録が、2 つとも削除される
      And w-pr の eval の記録が削除されない

  @REPO-COMMAND-EVAL-014
  Rule: scenario-runs allure は、@eval の Scenario の実行の記録だけを Allure の結果にする。@system と @system-integration の Scenario の結果は書かない

    @component-integration @REPO-COMMAND-EVAL-014-001
    Scenario: 記録のある eval と、記録の無いシステムテストがあると、eval の結果だけを作成する
      Given pecot-workflow に、記録がある eval のシナリオがある
      And pecot-workflow に、記録が無いシステムテストのシナリオがある
      When 開発者が、eval の記録を Allure の結果に変換する
      Then Allure の結果が、eval のシナリオにだけ作成される

    @component-integration @REPO-COMMAND-EVAL-014-002
    Scenario: 通過率が 1 から 0.67 に変わった eval の記録があると、結果に、今回と前回の通過率を記載する
      Given 通過率が 1 の eval の記録を、Allure の結果に変換している
      And その後に、通過率が 0.67 の eval の記録が追加されている
      When 開発者が、eval の記録を Allure の結果に変換する
      Then Allure の結果に、通過率・前回の通過率・実行の回数・合格の閾値が記載される
      And Allure が、変換した結果を、前回の結果と同じテストの履歴として扱う

    @component-integration @REPO-COMMAND-EVAL-014-003
    Scenario: 記録の無い eval があると、「実行の記録がありません」という理由のスキップにする
      Given pecot-workflow に、記録が無い eval のシナリオがある
      When 開発者が、eval の記録を Allure の結果に変換する
      Then eval の結果がスキップになる
      And スキップの理由が「実行の記録がありません」になる

    @system-integration @REPO-COMMAND-EVAL-014-004
    Scenario: リリースしたコミットに eval の記録があると、リリース版のテストレポートに、自動テストと並べて表示する
      Given pecot-workflow をリリースしたコミットに、eval の記録がある
      When GitHub Actions が、リリース版のテストレポートを作成する
      Then テストレポートの pecot-workflow の項目に、自動テストと eval のシナリオが並んで表示される

  @REPO-COMMAND-EVAL-015
  Rule: scenario-runs allure は、1 つの Scenario に記録が複数あるとき、最後に実行した記録を Allure の結果にする

    @component-integration @REPO-COMMAND-EVAL-015-001
    Scenario: 11 時に実行した記録が、10 時の記録より先に main へマージされていると、11 時の記録を結果にする
      Given 11 時に実行した、通過率が 0.67 の w-pr の eval の記録が、main にマージされている
      And その後に、10 時に実行した、通過率が 1 の w-pr の eval の記録が、main にマージされている
      When 開発者が、main の eval の記録を Allure の結果に変換する
      Then w-pr の eval の結果が失敗になる
      And w-pr の eval の通過率が 0.67 になる

  @REPO-COMMAND-EVAL-016
  Rule: scenario-runs は、eval のシナリオの名前を変更されると、変更前の記録を、同じシナリオの記録として使用する

    @component-integration @REPO-COMMAND-EVAL-016-001
    Scenario: 合格の記録がある w-pr の eval の名前を変更すると、変更前の記録の結果を合格として表示する
      Given w-pr の eval に、合格の記録がある
      And w-pr の eval のシナリオの名前が、記録の後に変更されている
      When 開発者が、eval の記録をテストレポートの結果に変換する
      Then w-pr の eval の結果が合格になる

  @REPO-COMMAND-EVAL-017
  Rule: `scenario-runs` のどのコマンドも、結果を JSON で標準出力に出力する。失敗すると、理由を 1 行で標準エラー出力に出力し、終了コード 1 で終了する

    @system-integration @REPO-COMMAND-EVAL-017-001
    Scenario: git のリポジトリの外でシナリオの一覧を取得すると、理由を 1 行で出力し、終了コード 1 で終了する
      Given 開発者が、git のリポジトリの外のディレクトリにいる
      When 開発者が、シナリオの一覧を取得する
      Then 標準出力に、何も出力されない
      And 標準エラー出力に、失敗の理由が 1 行だけ出力される
      And 終了コードが 1 になる

    @system @REPO-COMMAND-EVAL-017-002
    Scenario: 存在しないコマンドを実行すると、使い方を 1 行で出力し、終了コード 1 で終了する
      Given 開発者が、git のリポジトリのディレクトリにいる
      When 開発者が、存在しないコマンドを実行する
      Then 標準出力に、何も出力されない
      And 標準エラー出力に、コマンドの使い方が 1 行だけ出力される
      And 終了コードが 1 になる

    @system @REPO-COMMAND-EVAL-017-003
    Scenario: eval のシナリオが 1 つあるリポジトリでシナリオの一覧を取得すると、一覧を JSON で標準出力に出力する
      Given 開発者が、eval のシナリオが 1 つある git のリポジトリのディレクトリにいる
      When 開発者が、pecot-workflow のシナリオの一覧を取得する
      Then 標準出力に、シナリオ 1 件の一覧が JSON で出力される
      And 終了コードが 0 になる
