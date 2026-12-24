Feature: aws_ecr_describe_images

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

  @req-aws_ecr_describe_images-002
  Rule: aws_ecr_describe_images は、image_ids と starting_token を同時に指定した入力を拒否する

    @component-integration
    Scenario: image_ids と starting_token の両方を指定すると、awscli を起動せず、invalid-input になる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_ecr_describe_images", "arguments": {"repository_name": "order-api", "image_ids": [{"image_tag": "latest"}], "starting_token": "token-1"}}
        """
      Then isError が true で、kind が invalid-input になる
      Then 結果の detail が、image_ids と starting_token を同時に指定できないことを示す
      Then awscli は起動されない
