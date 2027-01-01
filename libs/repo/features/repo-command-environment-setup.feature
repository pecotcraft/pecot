Feature: 開発環境の準備

  @REPO-COMMAND-ENVIRONMENT_SETUP-001
  Rule: 開発者が使用する開発コンテナは、ドキュメントサイトの内容を保管するブランチ `pages-store` を、`git fetch` で取得しない

    @system-integration @REPO-COMMAND-ENVIRONMENT_SETUP-001-001
    Scenario: 保管用のブランチを取得済みのリポジトリで開発コンテナを起動すると、保管用のブランチを削除し、次の更新でも取得しない
      Given 開発者のリポジトリに、取得済みの保管用のブランチがある
      And 開発コンテナが、2 回起動した
      When 開発者が、リモートのリポジトリの更新を取得する
      Then 開発者のリポジトリに、保管用のブランチが無い
      And main の新しい commit が取得される

    @system-integration @REPO-COMMAND-ENVIRONMENT_SETUP-001-002
    Scenario: リモートのリポジトリの設定が無いと、設定を追加せずに正常に起動する
      Given 開発者のリポジトリに、リモートのリポジトリの設定が無い
      When 開発者が、開発コンテナを起動する
      Then 開発コンテナが正常に起動する
      And リモートのリポジトリの設定が追加されない

    @system @REPO-COMMAND-ENVIRONMENT_SETUP-001-003
    Scenario: 保管用のブランチを取得の対象から除外する設定が無いと、設定を追加し、取得済みの保管用のブランチを削除する
      Given 開発者のリポジトリに、保管用のブランチを取得の対象から除外する設定が無い
      And 開発者のリポジトリに、保管用のブランチが取得されている
      When 開発者が、開発コンテナを起動する
      Then 保管用のブランチを取得の対象から除外する設定が追加される
      And 取得されていた保管用のブランチが削除される

  @REPO-COMMAND-ENVIRONMENT_SETUP-002
  Rule: 開発者が作成する開発コンテナは、作成のときに、`pnpm-lock.yaml` のとおりの依存と、commit と push のときに実行される hook を導入する

    @system-integration @REPO-COMMAND-ENVIRONMENT_SETUP-002-001
    Scenario: 開発コンテナを作成すると、commit と push のときに実行される hook を導入する
      Given 開発者のリポジトリに、hook の配置先の設定が無い
      When 開発者が、開発コンテナを作成する
      Then commit のときに実行される 2 種類の hook が導入される
      And push のときに実行される hook が導入される

  @REPO-COMMAND-ENVIRONMENT_SETUP-003
  Rule: クラウドの環境の Setup script は、スレッドを開始する前に、既定の Node.js を 24 に変更する。Git の hook も導入する。eval が使用する bubblewrap と socat、japanese-writing スキルが使用する KNP も導入する。どれかに失敗しても、警告を表示して終了コード 0 で終了し、スレッドを開始できるようにする

    @system @REPO-COMMAND-ENVIRONMENT_SETUP-003-001
    Scenario: クラウドの環境に Node.js 24 が無いと、警告を表示して終了コード 0 で終了する
      Given クラウドの環境に、Node.js 24 が無い
      When クラウドの環境が、Setup script を実行する
      Then 既定の Node.js を変更しなかったことが、警告として表示される
      And Setup script が終了コード 0 で終了する

  @REPO-COMMAND-ENVIRONMENT_SETUP-004
  Rule: Claude Code が作成した worktree では、セッションの開始のときに、`setup.sh` を 1 回だけ実行して依存を導入する。`setup.sh` が失敗したときと、時間切れで `setup.sh` を中止したときは、警告をセッションのコンテキストに追加し、次のセッションの開始のときに実行し直す

    @system-integration @REPO-COMMAND-ENVIRONMENT_SETUP-004-001
    Scenario: 前のセッションで依存の導入に成功すると、次のセッションの開始のときに依存を導入しない
      Given worktree の前のセッションの開始のときに、依存の導入が成功した
      When 開発者が、その worktree でセッションを開始する
      Then 依存の導入が実行されない

    @system-integration @REPO-COMMAND-ENVIRONMENT_SETUP-004-002
    Scenario: 依存の導入が時間切れになると、警告を追加し、次のセッションの開始のときにもう一度導入する
      Given worktree の依存の導入が、制限の時間内に終了しない
      When 開発者が、その worktree でセッションを開始する
      Then 依存の導入の時間切れの警告が、セッションのコンテキストに追加される
      And 次のセッションの開始のときに、依存の導入が実行される

  @REPO-COMMAND-ENVIRONMENT_SETUP-005
  Rule: クラウドの環境の Setup script は、yomiyasu を clone の `.claude/skills/yomiyasu/` に取得する

    @system @REPO-COMMAND-ENVIRONMENT_SETUP-005-001
    Scenario: yomiyasu の取得元が yomiyasu を返すと、clone に yomiyasu を取得する
      Given clone に、`.claude/skills/yomiyasu/` が無い
      And clone のパッケージマネージャーが、pnpm だけに限定されている
      And yomiyasu の取得元が、yomiyasu を返す
      When クラウドの環境が、Setup script を実行する
      Then clone の `.claude/skills/yomiyasu/` に、yomiyasu が取得される
      And Setup script が終了コード 0 で終了する

    @system-integration @REPO-COMMAND-ENVIRONMENT_SETUP-005-002
    Scenario: 実際の取得元に接続すると、clone に yomiyasu を取得する
      Given clone に、`.claude/skills/yomiyasu/` が無い
      And clone のパッケージマネージャーが、pnpm だけに限定されている
      When クラウドの環境が、Setup script を実行する
      Then clone の `.claude/skills/yomiyasu/` に、yomiyasu が取得される
      And Setup script が終了コード 0 で終了する

    @system @REPO-COMMAND-ENVIRONMENT_SETUP-005-003
    Scenario: yomiyasu の取得元に接続できないと、警告を表示して終了コード 0 で終了する
      Given クラウドの環境から、yomiyasu の取得元に接続できない
      When クラウドの環境が、Setup script を実行する
      Then yomiyasu を取得できなかったことが、警告として表示される
      And clone に、`.claude/skills/yomiyasu/` が無い
      And Setup script が終了コード 0 で終了する

    @system @REPO-COMMAND-ENVIRONMENT_SETUP-005-004
    Scenario: yomiyasu の取得元が応答を返さないと、取得を中止して終了コード 0 で終了する
      Given yomiyasu の取得元が、応答を返さない
      When クラウドの環境が、Setup script を実行する
      Then yomiyasu を取得できなかったことが、警告として表示される
      And yomiyasu の取得が、開始から 70 秒以内に中止される
      And Setup script が終了コード 0 で終了する
