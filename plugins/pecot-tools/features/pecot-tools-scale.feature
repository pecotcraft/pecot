Feature: 規模

  @req-pecot-tools-scale-001
  Rule: pecot-tools は、256 KiB を超える出力を、先頭の 256 KiB だけ返す

    @component-integration
    Scenario: 出力が 256 KiB を超えると、先頭の 256 KiB までを返し、続きの取得を案内する
      Given awscli の `lambda list-functions` が、256 KiB を超える出力を返す
      When クライアントが、`aws_lambda_list_functions` を呼び出す
        """
        {"name": "aws_lambda_list_functions", "arguments": {}}
        """
      Then 結果の output が 256 KiB 以下で、awscli の出力の先頭と一致する
      Then 結果の truncated が true になる
      Then content の 1 つ目の text が、`max_items` と `starting_token` を指定して続きを取得する案内を含む

    @system
    Scenario: キューの URL の一覧が 256 KiB を超えると、続きの取得を案内する
      Given SQS に、キューが 5,000 件ある
      When 利用者のエージェントが、MCP のクライアントから `aws_sqs_list_queues` を `{}` で呼び出す
        """
        {"name": "aws_sqs_list_queues", "arguments": {}}
        """
      Then 結果の structuredContent の `output` が、キューの URL の一覧の先頭の 256 KiB になる
      Then 結果の structuredContent の `truncated` が true になる
      Then content の 1 つ目の text が、`max_items` と `starting_token` を指定して続きを取得する案内を含む

  @req-pecot-tools-scale-002
  Rule: pecot-tools は、同時に多くの呼び出しを受けても、すべてに応答する

    @component-integration
    Scenario: 10 件の呼び出しを同時に受けると、awscli の同時実行を最大 4 件に制限し、10 件すべての結果を返す
      Given awscli が、すぐには応答を返さない
      When クライアントが、次の入力の呼び出しを、同時に 10 件送る
        """
        {"name": "aws_sts_get_caller_identity", "arguments": {}}
        """
      Then awscli が応答を返すまでの間、実行中の awscli は 4 件だけになる
      Then awscli が応答を返すと、10 件すべての結果が返り、どの結果にも isError が無い
