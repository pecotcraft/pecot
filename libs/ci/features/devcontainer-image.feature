Feature: devcontainer-image.yml

  @req-devcontainer-image-001
  Rule: devcontainer-image.yml は、`.devcontainer/` の定義ごとのイメージを、CI が build せずに取得できるようにレジストリに公開する。main 以外のブランチでは、公開済みの定義のイメージを build しない。`latest` のタグは main のイメージにだけ付与し、PR では公開しない

    @system-integration
    Scenario: 定義のイメージが公開済みのブランチでは、build しない
      Given ブランチの `.devcontainer/` の定義のイメージが、レジストリに公開されている
      When 開発者が、そのブランチで `devcontainer-image.yml` を起動する
        """
        GITHUB_EVENT_NAME=workflow_dispatch GITHUB_REF=refs/heads/topic
        """
      Then イメージは build されない

    @system-integration
    Scenario: main では、イメージが公開済みでも build し、`latest` のタグを付与する
      Given main の `.devcontainer/` の定義のイメージが、レジストリに公開されている
      When `.devcontainer/` を変更する PR が、main にマージされる
        """
        GITHUB_EVENT_NAME=push GITHUB_REF=refs/heads/main
        """
      Then イメージが build され、定義のタグと `latest` のタグで公開される

    @system-integration
    Scenario: PR では、イメージを build し、レジストリに公開しない
      Given PR が、`.devcontainer/Dockerfile` を変更している
      When 開発者が、その PR を作成する
        """
        GITHUB_EVENT_NAME=pull_request GITHUB_REF=refs/pull/1/merge
        """
      Then イメージが build される
      And イメージは、レジストリに公開されない
