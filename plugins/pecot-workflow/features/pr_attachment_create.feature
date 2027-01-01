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
