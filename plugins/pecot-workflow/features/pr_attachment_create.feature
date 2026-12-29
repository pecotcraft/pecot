Feature: pr_attachment_create

  画像を PR の本文に添付するツールです。w-pr が、`gh` のコマンドで画像を添付できないときに使用します。

  @req-pr_attachment_create-001
  Rule: pr_attachment_create は、画像を github-ops の pr-attach で PR に添付する

    @system-integration @github
    Scenario: 画像と PR を指定すると、PR の本文の画像の参照が、アップロードされた画像の URL になる
      Given 画像の印を本文に持つ draft の PR がある
      When エージェントが `pr_attachment_create` を次の入力で呼び出す
        """
        {"pr_ref": "$CUJ_REPO/$CUJ_PR", "files": ["$CUJ_WORK/cuj-shot.png"], "directory": "$CUJ_CLONE"}
        """
      Then 結果の `attached` が `["cuj-shot.png"]` になる
      Then pecot-github-ops.yml が、検証用の PR の本文の画像の印を画像の URL に替える
      And テスト環境のリポの clone の作業ツリー・index・HEAD は変わらない

    @system
    Scenario: 画像を 2 つ指定すると、1 回の pr-attach の実行で 2 つとも添付する
      Given `acme/demo` の既定のブランチに、`pecot-github-ops.yml` がある
      And 作業ツリーに、画像 `before.png` と `after.png` がある
      When エージェントが `pr_attachment_create` を次の入力で呼び出す
        """
        {"pr_ref": "acme/demo/21", "files": ["before.png", "after.png"]}
        """
      Then 2 つの画像だけを含む一時ブランチが push される
      And `pr-attach` が 1 回起動される
      And 結果の attached が `before.png` と `after.png` になる
      And 結果の run_url が、`pr-attach` の実行の URL になる
