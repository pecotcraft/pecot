Feature: aws_sqs_list_queues

  @req-aws_sqs_list_queues-001
  Rule: aws_sqs_list_queues は、SQS のキューの URL の一覧を返す

    @component-integration
    Scenario: 引数を指定しないと、キューの URL の一覧を返す
      Given SQS に、キュー `orders-events`・`orders-events-dlq`・`payments-events` がある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_sqs_list_queues", "arguments": {}}
        """
      Then 結果の structuredContent の `QueueUrls` が、`orders-events`・`orders-events-dlq`・`payments-events` の URL の 3 件になる

    @component-integration
    Scenario: キューの名前の接頭辞を指定すると、接頭辞が一致するキューの URL だけを返す
      Given SQS に、名前が `orders-` で始まるキュー `orders-events`・`orders-events-dlq` と、キュー `payments-events` がある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_sqs_list_queues", "arguments": {"queue_name_prefix": "orders-"}}
        """
      Then 結果の structuredContent の `QueueUrls` が、`orders-events`・`orders-events-dlq` の URL の 2 件になる

    @component-integration
    Scenario: 接頭辞が一致するキューの URL が無いと、ツールのエラーにせず、空の結果を返す
      Given SQS に、名前が `no-such-` で始まるキューが無い
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_sqs_list_queues", "arguments": {"queue_name_prefix": "no-such-"}}
        """
      Then 結果に isError が無い
      Then 結果の structuredContent に `QueueUrls` が無く、`lines` が空の配列になる

    @system-integration
    Scenario: キューが 1,001 件あると、1,001 件の URL を返す
      Given SQS に、キューが 1,001 件ある
      When 利用者のエージェントが、MCP のクライアントから `aws_sqs_list_queues` を `{}` で呼び出す
        """
        {"name": "aws_sqs_list_queues", "arguments": {}}
        """
      Then 結果の structuredContent の `QueueUrls` が、1,001 件のキューの URL になる

    @system
    Scenario: 接頭辞の一致するキューが 1,001 件あると、1,001 件の URL を返す
      Given SQS に、`orders-` で始まる名前のキュー 1,001 件と、キュー `payments-events` がある
      When 利用者のエージェントが、MCP のクライアントから `aws_sqs_list_queues` を `{"queue_name_prefix": "orders-"}` で呼び出す
        """
        {"name": "aws_sqs_list_queues", "arguments": {"queue_name_prefix": "orders-"}}
        """
      Then 結果の structuredContent の `QueueUrls` が、名前が `orders-` で始まる 1,001 件のキューの URL になる
