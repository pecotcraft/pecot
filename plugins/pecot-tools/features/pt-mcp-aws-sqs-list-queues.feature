Feature: aws_sqs_list_queues

  SQS のキューの URL を一覧にするツールです。エージェントが、属性を取得するキューの URL を調べるときに使用します。

  @PT-MCP-AWS_SQS_LIST_QUEUES-001
  Rule: aws_sqs_list_queues は、SQS のキューの URL の一覧を返す

    @component-integration @PT-MCP-AWS_SQS_LIST_QUEUES-001-001
    Scenario: 名前が orders- で始まるキューを検索すると、名前が一致する 2 件のキューの URL だけを返す
      Given SQS に、キュー orders-events・orders-events-dlq・payments-events がある
      When エージェントが、名前が orders- で始まるキューを検索する
      Then キュー orders-events と orders-events-dlq の URL の 2 件が返る

    @component-integration @PT-MCP-AWS_SQS_LIST_QUEUES-001-002
    Scenario: 名前が no-such- で始まるキューを検索しても、一致するキューが無ければ、エラーにせず空の結果を返す
      Given SQS に、名前が no-such- で始まるキューが無い
      When エージェントが、名前が no-such- で始まるキューを検索する
      Then 操作が成功する
      Then キューの URL が 1 件も返らない

    @system-integration @PT-MCP-AWS_SQS_LIST_QUEUES-001-003
    Scenario: キューが 1,001 件あるときにキューの一覧を取得すると、1,001 件の URL を返す
      Given SQS に、キューが 1,001 件ある
      When エージェントが、キューの一覧を取得する
      Then 1,001 件のキューの URL が返る

    @system @PT-MCP-AWS_SQS_LIST_QUEUES-001-004
    Scenario: 名前が orders- で始まるキューが 1,001 件あるときに検索すると、1,001 件の URL を返す
      Given SQS に、名前が orders- で始まるキュー 1,001 件と、キュー payments-events がある
      When エージェントが、名前が orders- で始まるキューを検索する
      Then 名前が orders- で始まる 1,001 件のキューの URL が返る
