Feature: aws_sqs_get_queue_attributes

  @req-aws_sqs_get_queue_attributes-001
  Rule: aws_sqs_get_queue_attributes は、指定した URL のキューの属性を返す

    @component-integration
    Scenario: 属性の名前を指定すると、指定した属性だけを返す
      Given SQS のキュー `order-events` に、処理を待つメッセージが 3 件ある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_sqs_get_queue_attributes", "arguments": {"queue_url": "https://sqs.ap-northeast-1.amazonaws.com/123456789012/order-events", "attribute_names": ["ApproximateNumberOfMessages"]}}
        """
      Then 結果の structuredContent の `Attributes` の属性が、`ApproximateNumberOfMessages` だけになる
      Then 結果の structuredContent の `Attributes.ApproximateNumberOfMessages` が `3` になる

  @req-aws_sqs_get_queue_attributes-002
  Rule: aws_sqs_get_queue_attributes は、属性の名前を省略すると、すべての属性を返す

    @component-integration
    Scenario: キューの URL だけを指定すると、キューのすべての属性を返す
      Given SQS に、`ApproximateNumberOfMessages` が `3`、`VisibilityTimeout` が `30` のキュー `order-events` がある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_sqs_get_queue_attributes", "arguments": {"queue_url": "https://sqs.ap-northeast-1.amazonaws.com/123456789012/order-events"}}
        """
      Then 結果の structuredContent の `Attributes` が、キューの 2 つの属性と一致する

  @req-aws_sqs_get_queue_attributes-003
  Rule: aws_sqs_get_queue_attributes は、書式に違反するキューの URL を拒否する

    @component-integration
    Scenario: http:// で始まる URL を指定すると、awscli を起動せず、invalid-input を返す
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_sqs_get_queue_attributes", "arguments": {"queue_url": "http://sqs.ap-northeast-1.amazonaws.com/123456789012/order-events"}}
        """
      Then isError が true で、kind が invalid-input になる
      Then awscli は起動されない
