Feature: 開発コンテナのイメージの公開

  @CI-WORKFLOW-DEVCONTAINER_IMAGE-001
  Rule: devcontainer-image.yml は、`.devcontainer/` の定義ごとのイメージを、CI が build せずに取得できるようにレジストリに公開する。main 以外のブランチでは、公開済みの定義のイメージを build しない。`latest` のタグは main のイメージにだけ付与し、PR では公開しない

    @system-integration @CI-WORKFLOW-DEVCONTAINER_IMAGE-001-001
    Scenario: 定義のイメージが公開済みのブランチでイメージの公開を開始すると、イメージを build しない
      Given ブランチの開発コンテナの定義のイメージが、レジストリに公開されている
      When 開発者が、そのブランチの開発コンテナのイメージの公開を開始する
      Then イメージが build されない

    @system-integration @CI-WORKFLOW-DEVCONTAINER_IMAGE-001-002
    Scenario: 開発コンテナの定義を変更する PR を main にマージすると、公開済みの定義のイメージも build し直して公開する
      Given main の開発コンテナの定義のイメージが、レジストリに公開されている
      When 開発者が、開発コンテナの定義を変更する PR を main にマージする
      Then イメージが build される
      And 定義のタグと `latest` のタグを付与したイメージが、レジストリに公開される

    @system-integration @CI-WORKFLOW-DEVCONTAINER_IMAGE-001-003
    Scenario: 開発コンテナの定義を変更する PR を作成すると、イメージを公開せずに build する
      Given 開発コンテナの定義を変更するブランチがある
      When 開発者が、そのブランチの PR を作成する
      Then イメージが build される
      And イメージが、レジストリに公開されない
