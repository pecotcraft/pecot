Feature: aws_ecr_describe_images

  ECR のリポジトリにあるイメージを一覧にするツールです。エージェントが、イメージのタグや push の日時を調べるときに使用します。

  @PT-MCP-AWS_ECR_DESCRIBE_IMAGES-001
  Rule: aws_ecr_describe_images は、指定した条件に一致するイメージの情報を返す

    @component-integration @PT-MCP-AWS_ECR_DESCRIBE_IMAGES-001-001
    Scenario: リポジトリ order-api のイメージの一覧を取得すると、タグの有無に関係なくイメージを返す
      Given ECR のリポジトリ order-api に、タグ 2026.09.01 のあるイメージと、タグの無いイメージがある
      When エージェントが、リポジトリ order-api のイメージの一覧を取得する
      Then タグのあるイメージと、タグの無いイメージの 2 件が返る

    @component-integration @PT-MCP-AWS_ECR_DESCRIBE_IMAGES-001-002
    Scenario: リポジトリ order-api のタグのあるイメージの一覧を取得すると、タグのあるイメージだけを返す
      Given ECR のリポジトリ order-api に、タグ 2026.09.01 のあるイメージと、タグの無いイメージがある
      When エージェントが、リポジトリ order-api のタグのあるイメージの一覧を取得する
      Then タグのあるイメージの 1 件だけが返る
