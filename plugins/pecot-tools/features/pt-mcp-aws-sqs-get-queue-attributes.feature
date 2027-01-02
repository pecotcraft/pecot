Feature: aws_sqs_get_queue_attributes

  SQS のキューの属性を返すツールです。エージェントが、処理を待つメッセージの件数や、キューの設定を調べるときに使用します。

  @PT-MCP-AWS_SQS_GET_QUEUE_ATTRIBUTES-001
  Rule: aws_sqs_get_queue_attributes は、指定した URL のキューの属性を返す

    @component-integration @PT-MCP-AWS_SQS_GET_QUEUE_ATTRIBUTES-001-001
    Scenario: キュー order-events の処理を待つメッセージの件数だけを取得すると、3 件を返す
      Given SQS のキュー order-events に、処理を待つメッセージが 3 件ある
      When エージェントが、キュー order-events の処理を待つメッセージの件数だけを取得する
      Then 処理を待つメッセージの件数だけが返る
      Then 処理を待つメッセージが、3 件になる

  @PT-MCP-AWS_SQS_GET_QUEUE_ATTRIBUTES-002
  Rule: aws_sqs_get_queue_attributes は、属性の名前を省略すると、すべての属性を返す

    @component-integration @PT-MCP-AWS_SQS_GET_QUEUE_ATTRIBUTES-002-001
    Scenario: 属性を指定せずにキュー order-events の属性を取得すると、すべての属性を返す
      Given SQS に、処理を待つメッセージが 3 件で、可視性タイムアウトが 30 秒のキュー order-events がある
      When エージェントが、属性を指定せずに、キュー order-events の属性を取得する
      Then メッセージの件数と可視性タイムアウトの、2 つの属性がすべて返る
