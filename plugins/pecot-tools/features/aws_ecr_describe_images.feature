Feature: aws_ecr_describe_images

  ECR のリポジトリにあるイメージを一覧にするツールです。エージェントが、イメージのタグや push の日時を調べるときに使用します。

  @req-aws_ecr_describe_images-001
  Rule: aws_ecr_describe_images は、指定した条件に一致するイメージの情報を返す

    @component-integration
    Scenario: リポジトリの名前だけを指定すると、タグの有無に関係なくイメージを返す
      Given ECR のリポジトリ `order-api` に、タグ `2026.09.01` のあるイメージ `sha256:0a1b` と、タグの無いイメージ `sha256:2c3d` がある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_ecr_describe_images", "arguments": {"repository_name": "order-api"}}
        """
      Then 結果の imageDetails の imageDigest が、`sha256:0a1b` と `sha256:2c3d` の 2 件になる

    @component-integration
    Scenario: tag_status に TAGGED を指定すると、タグのあるイメージだけを返す
      Given ECR のリポジトリ `order-api` に、タグ `2026.09.01` のあるイメージ `sha256:0a1b` と、タグの無いイメージ `sha256:2c3d` がある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_ecr_describe_images", "arguments": {"repository_name": "order-api", "tag_status": "TAGGED"}}
        """
      Then 結果の imageDetails の imageDigest が、`sha256:0a1b` の 1 件だけになる
