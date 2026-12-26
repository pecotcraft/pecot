Feature: 情報セキュリティ

  @req-pecot-tools-information-security-001
  Rule: pecot-tools は、- で始まる値と、制御文字を含む値を拒否する

    @component-integration
    Scenario: 位置引数と、文字列の配列の要素の値が - で始まると、invalid-input になる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When クライアントが、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_s3_ls", "arguments": {"s3_uri": "--endpoint-url"}}
        {"name": "aws_logs_filter_log_events", "arguments": {"log_group_name": "g", "log_stream_names": ["ok", "--debug"]}}
        """
      Then どの結果も isError が true で、kind が invalid-input になり、detail が `'-'` を含む
      Then awscli は起動されない

    @component-integration
    Scenario: function_name が制御文字を含むと、invalid-input になる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When クライアントが、`aws_lambda_get_function_configuration` を、`function_name` に制御文字 U+0001 を含む値で呼び出す
        """
        {"name": "aws_lambda_get_function_configuration", "arguments": {"function_name": "a\u0001b"}}
        """
      Then isError が true で、kind が invalid-input になる
      Then awscli は起動されない

  @req-pecot-tools-information-security-002
  Rule: pecot-tools は、応答の資格情報を置き換える

    @component-integration
    Scenario: log の資格情報は、値だけが [redacted] になる
      Given awscli の標準エラーの出力に、`aws_secret_access_key=`・`aws_session_token=`・`x-amz-security-token:` の値がある
      Given 同じ出力に、`AKIA` で始まるアクセスキー ID がある
      When クライアントが、`aws_sts_get_caller_identity` を呼び出す
        """
        {"name": "aws_sts_get_caller_identity", "arguments": {}}
        """
      Then 結果の log で、3 つの値とアクセスキー ID が `[redacted]` になる
      Then `aws_secret_access_key=` などのキーの名前は、log に残る

    @component-integration
    Scenario: 成功の出力のアクセスキー ID も、[redacted] になる
      Given awscli の `s3 ls` が、`AKIAIOSFODNN7EXAMPLE` と `ASIAIOSFODNN7EXAMPLE` を含む行を出力する
      When クライアントが、`aws_s3_ls` を `{}` で呼び出す
        """
        {"name": "aws_s3_ls", "arguments": {}}
        """
      Then 結果の lines で、どちらのアクセスキー ID も `[redacted]` になる

  @req-pecot-tools-information-security-003
  Rule: pecot-tools は、既存の AWS の資源を変更しない

    @component-integration
    Scenario: AWS を呼び出すすべてのツールが実行する操作は、読み取りと、Athena の参照専用のクエリの開始だけになる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_sts_get_caller_identity", "arguments": {}}
        {"name": "aws_lambda_list_functions", "arguments": {}}
        {"name": "aws_lambda_get_function_configuration", "arguments": {"function_name": "order-notifier"}}
        {"name": "aws_lambda_list_event_source_mappings", "arguments": {}}
        {"name": "aws_logs_describe_log_groups", "arguments": {}}
        {"name": "aws_logs_describe_log_streams", "arguments": {"log_group_name": "/aws/lambda/order-notifier"}}
        {"name": "aws_logs_get_log_events", "arguments": {"log_group_name": "/aws/lambda/order-notifier", "log_stream_name": "stream-1"}}
        {"name": "aws_logs_filter_log_events", "arguments": {"log_group_name": "/aws/lambda/order-notifier"}}
        {"name": "aws_cloudwatch_get_metric_statistics", "arguments": {"namespace": "AWS/SQS", "metric_name": "NumberOfMessagesSent", "start_time": "2026-09-01T00:00:00Z", "end_time": "2026-09-01T01:00:00Z", "period": 300, "statistics": ["Sum"]}}
        {"name": "aws_sqs_list_queues", "arguments": {}}
        {"name": "aws_sqs_get_queue_attributes", "arguments": {"queue_url": "https://sqs.ap-northeast-1.amazonaws.com/123456789012/order-queue"}}
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "SELECT 1"}}
        {"name": "aws_athena_get_query_execution", "arguments": {"query_execution_id": "b1c2d3e4"}}
        {"name": "aws_athena_get_query_results", "arguments": {"query_execution_id": "b1c2d3e4"}}
        {"name": "aws_s3_ls", "arguments": {}}
        {"name": "aws_rds_describe_events", "arguments": {}}
        {"name": "aws_rds_describe_db_clusters", "arguments": {}}
        {"name": "aws_rds_describe_db_instances", "arguments": {}}
        {"name": "aws_scheduler_list_schedules", "arguments": {}}
        {"name": "aws_scheduler_get_schedule", "arguments": {"name": "daily-report"}}
        {"name": "aws_ecr_describe_images", "arguments": {"repository_name": "order-api"}}
        {"name": "aws_ec2_describe_instances", "arguments": {}}
        """
      Then awscli が実行した操作は、`get-`・`describe-`・`list-`・`filter-` で始まるものと、`s3 ls`・`athena start-query-execution` だけになる
      Then `athena start-query-execution` が受け取ったクエリは、`SELECT 1` だけになる
