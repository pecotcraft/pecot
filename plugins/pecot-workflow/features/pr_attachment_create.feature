Feature: pr_attachment_create

  画像を PR の本文に添付するツールです。w-pr が、`gh` のコマンドで画像を添付できないときに使用します。

  @req-pr_attachment_create-001
  Rule: pr_attachment_create は、画像を github-ops の pr-attach で PR に添付する

    @system-integration @github @scenario-pr_attachment_create-001
    Scenario: PR に画像 `cuj-shot.png` を添付すると、PR の本文の画像の参照が、アップロードされた画像の URL に変わる
      Given 下書きの PR の本文に、手元の画像 `cuj-shot.png` への参照がある
      When エージェントが、PR に画像を添付する
      Then 添付した画像として、`cuj-shot.png` が返される
      And PR の本文の画像の参照が、アップロードされた画像の URL に変わる
      And 手元の clone のファイル・index・HEAD が、変化しない

    @system @scenario-pr_attachment_create-002
    Scenario: 画像 `before.png` と `after.png` を添付すると、1 回の `pr-attach` の実行で 2 つとも添付する
      Given `acme/demo` の既定のブランチに、`pecot-github-ops.yml` がある
      And リポジトリに、画像 `before.png` と `after.png` がある
      When エージェントが、PR に画像を添付する
      Then 2 つの画像だけがある一時的なブランチが、push される
      And `pr-attach` が、1 回起動される
      And 添付した画像として、`before.png` と `after.png` が返される
      And `pr-attach` の実行の URL が返される

  @req-pr_attachment_create-002
  Rule: `pr_attachment_create` は、もし `pecot-github-ops.yml` の実行が開始されないなら、合計 3 回まで起動する

    @system @scenario-pr_attachment_create-003
    Scenario: 1 回目の `pr-attach` の実行が 1 分間開始されないと、もう一度起動し、2 回目の実行の結果を返す
      Given PR の本文に、画像 `shot.png` への参照がある
      And 1 回目の `pr-attach` の実行が、開始されない
      And 2 回目の `pr-attach` の実行が、成功する
      When エージェントが、PR に画像を添付する
      Then 1 回目の起動の 1 分後に、`pr-attach` がもう一度起動される
      And 添付した画像として、`shot.png` が返される
      And 2 回目の実行の URL が返される

  @req-pr_attachment_create-003
  Rule: `pr_attachment_create` は、もし 3 回の実行がどれも開始されないなら、GitHub が実行を開始しなかったことを失敗の理由として返す
