Feature: pr_attachment_create

  画像を PR の本文に添付するツールです。w-pr が、PR の本文にスクリーンショットを掲載するときに使用します。

  @req-pr_attachment_create-001
  Rule: pr_attachment_create は、PR の本文にある手元の画像の参照を、アップロードした画像の URL に変更する

    @system-integration @github @scenario-pr_attachment_create-001
    Scenario: GitHub の PR に `before.png` と `after.png` を添付すると、本文の 2 つの参照が、アップロードされた画像の URL に変わる
      Given PR の本文に、手元の画像 `before.png` と `after.png` の参照がある
      When エージェントが、PR に 2 つの画像を添付する
      Then 本文の `before.png` の参照が、アップロードされた `before.png` の URL に変わる
      And 本文の `after.png` の参照が、アップロードされた `after.png` の URL に変わる
      And 添付した画像として、`before.png` と `after.png` が返される

    @system @scenario-pr_attachment_create-002
    Scenario: 本文に `before.png` と `after.png` の参照がある PR に 2 つの画像を添付すると、2 つの参照が、アップロードされた画像の URL に変わる
      Given PR の本文に、手元の画像 `before.png` と `after.png` の参照がある
      When エージェントが、PR に 2 つの画像を添付する
      Then 本文の `before.png` の参照が、アップロードされた `before.png` の URL に変わる
      And 本文の `after.png` の参照が、アップロードされた `after.png` の URL に変わる
      And 添付した画像として、`before.png` と `after.png` が返される

  @req-pr_attachment_create-002
  Rule: pr_attachment_create は、もし PR の本文に参照の無い画像を指定されたなら、どの画像も添付せずに、参照の無い画像の名前を返す

    @system-integration @github @scenario-pr_attachment_create-003
    Scenario: GitHub の PR の本文に `before.png` の参照だけがあると、`before.png` と `after.png` のどちらも添付せずに、`after.png` を返す
      Given PR の本文に、手元の画像 `before.png` の参照がある
      And PR の本文に、手元の画像 `after.png` の参照が無い
      When エージェントが、PR に 2 つの画像を添付する
      Then PR の本文に参照の無い画像として、`after.png` が返される
      And PR の本文が変化しない

    @system @scenario-pr_attachment_create-004
    Scenario: 本文に `before.png` の参照だけがある PR に `before.png` と `after.png` を添付すると、どちらも添付せずに、`after.png` を返す
      Given PR の本文に、手元の画像 `before.png` の参照がある
      And PR の本文に、手元の画像 `after.png` の参照が無い
      When エージェントが、PR に 2 つの画像を添付する
      Then PR の本文に参照の無い画像として、`after.png` が返される
      And PR の本文が変化しない

    @component-integration @scenario-pr_attachment_create-005
    Scenario: 添付した `before.png` をもう一度添付すると、画像を追加せずに、`before.png` を返す
      Given エージェントが、PR に `before.png` を添付した
      When エージェントが、同じ PR に `before.png` を添付する
      Then PR の本文に参照の無い画像として、`before.png` が返される
      And PR の本文が変化しない

    @component-integration @scenario-pr_attachment_create-006
    Scenario: 本文のコードブロックの中にだけ `before.png` の参照がある PR に `before.png` を添付すると、添付せずに、`before.png` と参照の書き方を返す
      Given PR の本文のコードブロックの中にだけ、手元の画像 `before.png` の参照がある
      When エージェントが、PR に `before.png` を添付する
      Then PR の本文に参照の無い画像として、`before.png` が返される
      And 参照の書き方として、`![説明](./before.png)` が返される
      And PR の本文が変化しない

  @req-pr_attachment_create-003
  Rule: pr_attachment_create は、もし添付できないファイルを指定されたなら、ファイルを GitHub へ送信せずに、添付できない理由を返す

    @component-integration @scenario-pr_attachment_create-007
    Scenario: ログのファイル `app.log` を添付すると、`app.log` を送信せずに、添付できるファイルの形式を返す
      Given 手元に、ログのファイル `app.log` がある
      When エージェントが、PR に `app.log` を添付する
      Then GitHub のリポジトリに、`app.log` が送信されない
      And 添付できるファイルの形式として、PNG・JPEG・GIF・WebP・SVG・MP4・MOV・WebM が返される

    @component-integration @scenario-pr_attachment_create-008
    Scenario: 11 MB の画像 `screen.png` を添付すると、`screen.png` を送信せずに、10 MB の上限を返す
      Given 手元に、11 MB の画像 `screen.png` がある
      When エージェントが、PR に `screen.png` を添付する
      Then GitHub のリポジトリに、`screen.png` が送信されない
      And 画像の大きさの上限として、10 MB が返される

    @component-integration @scenario-pr_attachment_create-009
    Scenario: 名前が日本語の画像 `画面.png` を添付すると、`画面.png` を送信せずに、名前に使用できる文字を返す
      Given 手元に、画像 `画面.png` がある
      When エージェントが、PR に `画面.png` を添付する
      Then GitHub のリポジトリに、`画面.png` が送信されない
      And 画像の名前に使用できる文字として、英数字と `_`・`.`・`-` が返される

  @req-pr_attachment_create-004
  Rule: pr_attachment_create は、もし対象のリポジトリと異なるリポジトリの PR を指定されたなら、画像を GitHub へ送信せずに、リポジトリが異なることを返す

    @component-integration @scenario-pr_attachment_create-010
    Scenario: `acme/demo` の clone から `other/app` の PR に画像を添付すると、画像を送信せずに、2 つのリポジトリの名前を返す
      Given `acme/demo` の clone に、画像 `screen.png` がある
      When エージェントが、`other/app` の PR に `screen.png` を添付する
      Then GitHub のリポジトリに、`screen.png` が送信されない
      And 異なるリポジトリとして、`other/app` と `acme/demo` が返される

  @req-pr_attachment_create-005
  Rule: pr_attachment_create は、もし指定された PR が GitHub に無いなら、画像を GitHub へ送信せずに、PR が見つからないことを返す

    @system-integration @github @scenario-pr_attachment_create-011
    Scenario: GitHub に存在しない PR を指定すると、`screen.png` を送信せずに、PR が見つからないことを返す
      Given GitHub のリポジトリに、PR が 1 件も無い
      When エージェントが、存在しない PR に `screen.png` を添付する
      Then GitHub のリポジトリに、`screen.png` が送信されない
      And PR を見つけられないことが、理由として返される

    @system @scenario-pr_attachment_create-012
    Scenario: 存在しない PR に `screen.png` を添付すると、`screen.png` を送信せずに、PR が見つからないことを返す
      Given GitHub のリポジトリに、PR が 1 件も無い
      When エージェントが、存在しない PR に `screen.png` を添付する
      Then GitHub のリポジトリに、`screen.png` が送信されない
      And PR を見つけられないことが、理由として返される

  @req-pr_attachment_create-006
  Rule: pr_attachment_create は、もしリポジトリのワークフローが画像の添付に対応していないなら、画像を GitHub へ送信せずに、ワークフローを配置する方法を返す

    @system-integration @github @scenario-pr_attachment_create-013
    Scenario: GitHub のリポジトリに `pecot-github-ops.yml` が無いと、画像を送信せずに、`workflow_install` の呼び出しを案内する
      Given GitHub のリポジトリの既定のブランチに、`pecot-github-ops.yml` が無い
      When エージェントが、PR に `screen.png` を添付する
      Then GitHub のリポジトリに、`screen.png` が送信されない
      And `workflow_install` に `github-ops` を指定して呼び出すように案内される

    @system @scenario-pr_attachment_create-014
    Scenario: 既定のブランチに `pecot-github-ops.yml` が無いと、画像を送信せずに、`workflow_install` の呼び出しを案内する
      Given GitHub のリポジトリの既定のブランチに、`pecot-github-ops.yml` が無い
      When エージェントが、PR に `screen.png` を添付する
      Then GitHub のリポジトリに、`screen.png` が送信されない
      And `workflow_install` に `github-ops` を指定して呼び出すように案内される

    @component-integration @scenario-pr_attachment_create-015
    Scenario: `pecot-github-ops.yml` が画像の添付に対応していない古い内容だと、画像を送信せずに、`workflow_install` の呼び出しを案内する
      Given GitHub のリポジトリの `pecot-github-ops.yml` が、画像の添付に対応していない古い内容になっている
      When エージェントが、PR に `screen.png` を添付する
      Then GitHub のリポジトリに、`screen.png` が送信されない
      And `workflow_install` に `github-ops` を指定して呼び出すように案内される

  @req-pr_attachment_create-007
  Rule: pr_attachment_create は、もし画像の添付用の PAT を使用できないなら、PAT を登録する secret の名前を返す

    @component-integration @scenario-pr_attachment_create-016
    Scenario: 画像の添付用の PAT が登録されていないと、`PECOT_ATTACH_TOKEN` への登録を案内する
      Given リポジトリに、画像の添付用の PAT が登録されていない
      When エージェントが、PR に画像を添付する
      Then GitHub の認証の失敗を理由に、失敗する
      And secret の `PECOT_ATTACH_TOKEN` に、PAT を登録するように案内される

    @system @scenario-pr_attachment_create-017
    Scenario: 登録した PAT の期限が切れていると、`PECOT_ATTACH_TOKEN` の更新を案内する
      Given リポジトリに登録した画像の添付用の PAT が、期限切れになっている
      When エージェントが、PR に画像を添付する
      Then GitHub の認証の失敗を理由に、失敗する
      And secret の `PECOT_ATTACH_TOKEN` を、新しい PAT に更新するように案内される

    @system @scenario-pr_attachment_create-018
    Scenario: 登録した PAT に書き込みの権限が無いと、`PECOT_ATTACH_TOKEN` の PAT の権限の確認を案内する
      Given リポジトリに登録した画像の添付用の PAT に、書き込みの権限が無い
      When エージェントが、PR に画像を添付する
      Then GitHub の認証の失敗を理由に、失敗する
      And secret の `PECOT_ATTACH_TOKEN` に登録した PAT の権限を、確認するように案内される

  @req-pr_attachment_create-008
  Rule: pr_attachment_create は、添付の完了を待つ時間の上限に達すると、添付の処理が続いていることを返す

    @component-integration @scenario-pr_attachment_create-019
    Scenario: 開始から 10 分が経過しても添付が完了しないと、実行の URL と、画像が後から添付される場合があることを返す
      Given 画像を添付するワークフローの実行が、開始から 10 分が経過しても完了しない
      When エージェントが、PR に画像を添付する
      Then 実行の URL が返される
      And 画像が後から添付されることもあると案内される
