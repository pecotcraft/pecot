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
