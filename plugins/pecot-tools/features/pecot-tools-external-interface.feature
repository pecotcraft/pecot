Feature: 外部インタフェース

  @req-pecot-tools-external-interface-001
  Rule: pecot-tools は、SSO のサインインのツールと、許可した AWS の操作のツールを、MCP のクライアントに公開する

    @system
    Scenario: サーバに接続すると、serverInfo にサーバ名と plugin.json の version を返す
      Given pecot-tools のサーバを、引数を指定せずに起動できる
      When MCP のクライアントが、標準入出力でサーバに接続する
        """
        initialize
        """
      Then serverInfo の名前が `pecot-tools` で、版が plugin.json の版と一致する
      Then 接続のエラーが報告されない

    @system
    Scenario: tools/list は、ツールを、aws_sso_login、aws_sso_login_status、許可した操作の順序で返す
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When クライアントが `tools/list` を呼び出す
        """
        tools/list
        """
      Then ツール名が、`aws_sso_login`・`aws_sso_login_status`、許可した操作の順に並ぶ

    @system
    Scenario: node_modules/.bin のシンボリックリンクから、別のディレクトリで起動しても応答する
      Given `node_modules/.bin/pecot-tools-mcp` が、pecot-tools のサーバへのシンボリックリンクになっている
      When MCP のクライアントが、pecot-tools の外のディレクトリで、そのシンボリックリンクからサーバを起動して接続する
        """
        node_modules/.bin/pecot-tools-mcp
        """
      Then serverInfo の名前が `pecot-tools` で、版が plugin.json の版と一致する

    @system
    Scenario: 引数 mcp を指定して起動しても、MCP のサーバとして応答する
      Given MCP のクライアントの登録に、`pecot-tools-mcp mcp` と記載されている
      When クライアントが、引数 `mcp` を指定してサーバを起動し、`tools/list` を呼び出す
        """
        pecot-tools-mcp mcp
        tools/list
        """
      Then 公開しているすべてのツールの名前を返す

  @req-pecot-tools-external-interface-002
  Rule: pecot-tools は、新旧 2 つの protocolVersion のクライアントに応答する

    @system
    Scenario: protocolVersion を 2026-07-28 に固定して接続すると、tools/list と tools/call が成功する
      Given MCP のクライアントが、プロトコルの版を 2026-07-28 に固定している
      When クライアントがサーバに接続し、`tools/list` と `aws_sts_get_caller_identity` を呼び出す
        """
        tools/list
        {"name": "aws_sts_get_caller_identity", "arguments": {"region": "ap-northeast-1"}}
        """
      Then ネゴシエーションした版が 2026-07-28 になり、serverInfo の名前が `pecot-tools` で、版が plugin.json の版と一致する
      Then `tools/list` が、公開しているすべてのツールの名前を返す
      Then `aws_sts_get_caller_identity` の結果に isError が無く、Account を含む

    @system
    Scenario: server/discover の後に initialize を送ると、2025-11-25 の protocolVersion で応答し、tools/call も成功する
      Given サーバが、クライアントの `server/discover` に応答している
      When クライアントが、同じ接続で `initialize` を送り、その後に `aws_sts_get_caller_identity` を呼び出す
        """
        {"jsonrpc": "2.0", "id": 2, "method": "initialize", "params": {"protocolVersion": "2025-11-25", "capabilities": {}, "clientInfo": {"name": "pecot-tools-features", "version": "0.0.0"}}}
        {"jsonrpc": "2.0", "method": "notifications/initialized"}
        {"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "aws_sts_get_caller_identity", "arguments": {"region": "ap-northeast-1"}}}
        """
      Then `initialize` の応答の protocolVersion が `2025-11-25` で、serverInfo の名前が `pecot-tools` になる
      Then `aws_sts_get_caller_identity` の結果が Account を含む
      Then 標準入力を閉じると、サーバが終了コード 0 で終了する

  @req-pecot-tools-external-interface-003
  Rule: pecot-tools は、標準出力に JSON-RPC のメッセージだけを出力する

    @system
    Scenario: initialize と tools/list に応答して終了するまで、標準出力は JSON-RPC のメッセージだけになる
      Given pecot-tools のサーバを起動している
      When クライアントが `initialize` と `tools/list` を送り、標準入力を閉じる
        """
        {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-11-25", "capabilities": {}, "clientInfo": {"name": "pecot-tools-features", "version": "0.0.0"}}}
        {"jsonrpc": "2.0", "method": "notifications/initialized"}
        {"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}}
        """
      Then 標準出力のすべての行が、JSON-RPC のメッセージになる
      Then サーバが終了コード 0 で終了する

    @system
    Scenario: JSON-RPC の形式に違反するメッセージを受信しても、標準出力は JSON-RPC のメッセージだけで、診断を標準エラーに 1 件出力する
      Given サーバが、クライアントの `initialize` に応答している
      When クライアントが、`{"jsonrpc":"2.0","foo":1}` の行と、`no_such_tool` の `tools/call` を送り、標準入力を閉じる
        """
        {"jsonrpc":"2.0","foo":1}
        {"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "no_such_tool", "arguments": {}}}
        """
      Then 標準出力のすべての行が、JSON-RPC のメッセージになる
      Then `no_such_tool` の呼び出しに、JSON-RPC のエラー -32602 を返す
      Then 標準エラーに、形式に違反する行の診断が 1 件だけ出力される
      Then サーバが終了コード 0 で終了する

    @system
    Scenario: サーバが SIGTERM で終了しても、標準出力は JSON-RPC のメッセージだけになる
      Given `aws_sso_login` が承認待ちの状態を返している
      When クライアントが、サーバに SIGTERM を送る
        """
        SIGTERM
        """
      Then 標準出力のすべての行が、JSON-RPC のメッセージになる

  @req-pecot-tools-external-interface-004
  Rule: pecot-tools は、公開していないツール名の呼び出しを拒否する

    @component-integration
    Scenario: 許可していない操作の名前と、公開していない SSO の操作の名前は、どちらも -32602 になる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When クライアントが、`ec2_terminate_instances` と `aws_sso_logout` を、それぞれ `{}` で呼び出す
        """
        {"name": "ec2_terminate_instances", "arguments": {}}
        {"name": "aws_sso_logout", "arguments": {}}
        """
      Then どちらの呼び出しも、JSON-RPC のエラー -32602 で失敗する
      Then awscli は起動されない

  @req-pecot-tools-external-interface-005
  Rule: pecot-tools は、inputSchema に違反する入力を拒否する

    @component-integration
    Scenario: profile と region が書式に違反すると、項目名を含む入力検証エラーになる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When クライアントが、`aws_sts_get_caller_identity` を次の入力で 1 行ずつ呼び出す
        """
        {"profile": "dev account"}
        {"region": "tokyo"}
        """
      Then 1 行目の結果が、`Input validation error` と `profile` を含むエラーになる
      Then 2 行目の結果が、`Input validation error` と `region` を含むエラーになる
      Then awscli は起動されない

    @component-integration
    Scenario: 数値の範囲、必須の入力、列挙のどれかに違反すると、入力検証エラーになる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When クライアントが、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_lambda_list_functions", "arguments": {"max_items": 0}}
        {"name": "aws_logs_get_log_events", "arguments": {"log_group_name": "g", "log_stream_name": "s", "limit": 10001}}
        {"name": "aws_lambda_get_function_configuration", "arguments": {}}
        {"name": "aws_logs_describe_log_streams", "arguments": {"log_group_name": "g", "order_by": "Other"}}
        """
      Then どの結果も、`Input validation error` を含むエラーになる
      Then awscli は起動されない

    @component-integration
    Scenario: 配列の要素に宣言していないキーがあると、入力検証エラーになる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When クライアントが、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_ec2_describe_instances", "arguments": {"filters": [{"name": "tag:Name", "values": ["web"], "extra": 1}]}}
        {"name": "aws_cloudwatch_get_metric_statistics", "arguments": {"namespace": "AWS/SQS", "metric_name": "m", "start_time": "2026-09-01T00:00:00Z", "end_time": "2026-09-01T01:00:00Z", "period": 60, "statistics": ["Sum"], "dimensions": [{"name": "QueueName", "value": "q", "extra": 1}]}}
        {"name": "aws_ecr_describe_images", "arguments": {"repository_name": "repo", "image_ids": [{"image_tag": "latest", "extra": 1}]}}
        """
      Then どの結果も、入力検証エラーになる
      Then awscli は起動されない

  @req-pecot-tools-external-interface-006
  Rule: pecot-tools は、書式に違反する値を拒否する

    @component-integration
    Scenario: 日時がタイムゾーンを含まないか、s3_uri が s3:// で始まらないと、invalid-input になる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When クライアントが、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_cloudwatch_get_metric_statistics", "arguments": {"namespace": "AWS/SQS", "metric_name": "NumberOfMessagesSent", "start_time": "2026-09-01T00:00:00", "end_time": "2026-09-01T01:00:00Z", "period": 300, "statistics": ["Sum"]}}
        {"name": "aws_rds_describe_events", "arguments": {"start_time": "2026-09-01T00:00:00"}}
        {"name": "aws_s3_ls", "arguments": {"s3_uri": "example-bucket/logs/"}}
        """
      Then どの結果も isError が true で、kind が invalid-input になる
      Then awscli は起動されない

    @component-integration
    Scenario: インスタンスの名前を ID として指定すると、invalid-input になる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_ec2_describe_instances", "arguments": {"instance_ids": ["web-server"]}}
        """
      Then どの結果も isError が true で、kind が invalid-input になる
      Then awscli は起動されない

    @component-integration
    Scenario: event_source_arn の値が arn: で始まらないと、invalid-input になる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_lambda_list_event_source_mappings", "arguments": {"event_source_arn": "order-events"}}
        """
      Then isError が true で、kind が invalid-input になる
      Then awscli は起動されない

    @component-integration
    Scenario: http:// で始まる URL を指定すると、awscli を起動せず、invalid-input を返す
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_sqs_get_queue_attributes", "arguments": {"queue_url": "http://sqs.ap-northeast-1.amazonaws.com/123456789012/order-events"}}
        """
      Then isError が true で、kind が invalid-input になる
      Then awscli は起動されない

    @component-integration
    Scenario: aws_ecr_describe_images の image_ids の要素に image_tag と image_digest のどちらも指定しないと、invalid-input になる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを呼び出す
        """
        {"name": "aws_ecr_describe_images", "arguments": {"repository_name": "order-api", "image_ids": [{}]}}
        """
      Then isError が true で、kind が invalid-input になる
      Then 結果の detail が、`image_tag` か `image_digest` の指定が必要なことを示す
      Then awscli は起動されない

    @component-integration
    Scenario: aws_ecr_describe_images の registry_id の値が 12 桁の数字でないと、invalid-input になる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを呼び出す
        """
        {"name": "aws_ecr_describe_images", "arguments": {"repository_name": "order-api", "registry_id": "12345"}}
        """
      Then isError が true で、kind が invalid-input になる
      Then 結果の detail が、`registry_id` の書式の違反を示す
      Then awscli は起動されない

  @req-pecot-tools-external-interface-007
  Rule: pecot-tools は、入力の宣言していないキーを無視する

    @component-integration
    Scenario: 宣言していないキーを追加して呼び出すと、そのキーを除いた引数で awscli を実行し、成功する
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When クライアントが、`aws_sts_get_caller_identity` を `{"region": "ap-northeast-1", "unexpected_key": "x"}` で呼び出す
        """
        {"name": "aws_sts_get_caller_identity", "arguments": {"region": "ap-northeast-1", "unexpected_key": "x"}}
        """
      Then 結果に isError が無い
      Then awscli が受け取る引数に、`unexpected_key` と `x` が無い

  @req-pecot-tools-external-interface-008
  Rule: pecot-tools は、inputSchema に適合する入力を awscli の構文エラーにしない

    @system
    Scenario: aws_sts_get_caller_identity を呼び出すと、awscli の出力を結果として返す
      Given awscli の `sts get-caller-identity` が、Account が `123456789012` の JSON を出力する
      When クライアントが、`aws_sts_get_caller_identity` を `{"region": "ap-northeast-1"}` で呼び出す
        """
        {"name": "aws_sts_get_caller_identity", "arguments": {"region": "ap-northeast-1"}}
        """
      Then isError が無く、structuredContent の Account が `123456789012` になる

    @system-integration
    Scenario: awscli の操作を呼び出すすべてのツールを、任意の入力も指定して呼び出すと、どれも awscli の構文エラーにならない
      Given AWS の設定ファイルと環境変数のどちらにも、資格情報が無い
      When 利用者のエージェントが、MCP のクライアントから、awscli の操作を呼び出すすべてのツールを次の入力で 1 行ずつ呼び出す
        """
        {"name": "aws_sts_get_caller_identity", "arguments": {"region": "ap-northeast-1"}}
        {"name": "aws_lambda_list_functions", "arguments": {"max_items": 1, "starting_token": "token-1", "region": "ap-northeast-1"}}
        {"name": "aws_lambda_get_function_configuration", "arguments": {"function_name": "no-such-function", "qualifier": "1", "region": "ap-northeast-1"}}
        {"name": "aws_lambda_list_event_source_mappings", "arguments": {"event_source_arn": "arn:aws:sqs:ap-northeast-1:123456789012:no-such-queue", "function_name": "no-such-function", "max_items": 1, "starting_token": "token-1", "region": "ap-northeast-1"}}
        {"name": "aws_logs_describe_log_groups", "arguments": {"log_group_name_prefix": "/aws/lambda/", "max_items": 1, "starting_token": "token-1", "region": "ap-northeast-1"}}
        {"name": "aws_logs_describe_log_streams", "arguments": {"log_group_name": "no-such-group", "log_stream_name_prefix": "2026/09", "order_by": "LastEventTime", "descending": true, "max_items": 1, "starting_token": "token-1", "region": "ap-northeast-1"}}
        {"name": "aws_logs_get_log_events", "arguments": {"log_group_name": "no-such-group", "log_stream_name": "no-such-stream", "start_time": 1756684800000, "end_time": 1756688400000, "limit": 1, "next_token": "f/00000000000000000000000000000000000000000000000000000000", "start_from_head": true, "region": "ap-northeast-1"}}
        {"name": "aws_logs_filter_log_events", "arguments": {"log_group_name": "no-such-group", "log_stream_names": ["a", "b"], "filter_pattern": "ERROR", "start_time": 1756684800000, "end_time": 1756688400000, "max_items": 1, "starting_token": "token-1", "region": "ap-northeast-1"}}
        {"name": "aws_cloudwatch_get_metric_statistics", "arguments": {"namespace": "AWS/SQS", "metric_name": "NumberOfMessagesSent", "dimensions": [{"name": "QueueName", "value": "no-such-queue"}], "start_time": "2026-09-01T00:00:00Z", "end_time": "2026-09-01T01:00:00Z", "period": 300, "statistics": ["Sum", "Average"], "unit": "Count", "region": "ap-northeast-1"}}
        {"name": "aws_sqs_list_queues", "arguments": {"queue_name_prefix": "no-such", "max_items": 1, "starting_token": "token-1", "region": "ap-northeast-1"}}
        {"name": "aws_sqs_get_queue_attributes", "arguments": {"queue_url": "https://sqs.ap-northeast-1.amazonaws.com/123456789012/no-such-queue", "attribute_names": ["All"], "region": "ap-northeast-1"}}
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "SELECT 1", "work_group": "primary", "database": "analytics", "catalog": "awsdatacatalog", "output_location": "s3://no-such-bucket/results/", "region": "ap-northeast-1"}}
        {"name": "aws_athena_get_query_execution", "arguments": {"query_execution_id": "b1c2d3e4", "region": "ap-northeast-1"}}
        {"name": "aws_athena_get_query_results", "arguments": {"query_execution_id": "b1c2d3e4", "max_items": 1, "starting_token": "token-1", "region": "ap-northeast-1"}}
        {"name": "aws_s3_ls", "arguments": {"s3_uri": "s3://no-such-bucket/prefix/", "region": "ap-northeast-1"}}
        {"name": "aws_rds_describe_events", "arguments": {"source_identifier": "no-such-instance", "source_type": "db-instance", "start_time": "2026-09-01T00:00:00Z", "end_time": "2026-09-01T01:00:00Z", "event_categories": ["availability"], "max_items": 1, "starting_token": "token-1", "region": "ap-northeast-1"}}
        {"name": "aws_rds_describe_db_clusters", "arguments": {"db_cluster_identifier": "no-such-cluster", "max_items": 1, "starting_token": "token-1", "region": "ap-northeast-1"}}
        {"name": "aws_rds_describe_db_instances", "arguments": {"db_instance_identifier": "no-such-instance", "max_items": 1, "starting_token": "token-1", "region": "ap-northeast-1"}}
        {"name": "aws_scheduler_list_schedules", "arguments": {"group_name": "default", "name_prefix": "no-such", "state": "ENABLED", "max_items": 1, "starting_token": "token-1", "region": "ap-northeast-1"}}
        {"name": "aws_scheduler_get_schedule", "arguments": {"name": "no-such-schedule", "group_name": "default", "region": "ap-northeast-1"}}
        {"name": "aws_ecr_describe_images", "arguments": {"repository_name": "no-such-repository", "registry_id": "123456789012", "image_ids": [{"image_tag": "latest"}], "tag_status": "TAGGED", "max_items": 1, "region": "ap-northeast-1"}}
        {"name": "aws_ec2_describe_instances", "arguments": {"instance_ids": ["i-0a1b2c3d4e5f60718"], "filters": [{"name": "instance-state-name", "values": ["running", "stopped"]}], "max_items": 1, "starting_token": "token-1", "region": "ap-northeast-1"}}
        """
      Then どのツールの結果も、kind が invalid-input でも awscli-missing でもない

    @system-integration
    Scenario: - で始まる filter_pattern と、昇順の指定は、awscli の構文エラーにならない
      Given AWS の設定ファイルと環境変数のどちらにも、資格情報が無い
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_logs_filter_log_events", "arguments": {"log_group_name": "no-such-group", "filter_pattern": "-INFO", "region": "ap-northeast-1"}}
        {"name": "aws_logs_describe_log_streams", "arguments": {"log_group_name": "g", "descending": false, "max_items": 1, "region": "ap-northeast-1"}}
        """
      Then どちらの結果も、kind が auth-missing になる

    @system-integration
    Scenario: = を含む出力先は、awscli の構文エラーにならない
      Given AWS の設定ファイルと環境変数のどちらにも、資格情報が無い
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "SELECT 1", "output_location": "s3://bucket/dt=2026-01/", "region": "ap-northeast-1"}}
        """
      Then isError が true で、kind が auth-missing になる

    @component-integration
    Scenario: 入れ子の配列の入力は、awscli に 1 つの JSON の引数として渡る
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When クライアントが、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_cloudwatch_get_metric_statistics", "arguments": {"namespace": "AWS/SQS", "metric_name": "NumberOfMessagesSent", "dimensions": [{"name": "QueueName", "value": "order-events"}], "start_time": "2026-09-01T00:00:00Z", "end_time": "2026-09-01T01:00:00Z", "period": 300, "statistics": ["Sum", "Average"], "region": "ap-northeast-1"}}
        {"name": "aws_ec2_describe_instances", "arguments": {"filters": [{"name": "instance-state-name", "values": ["running", "stopped"]}], "region": "ap-northeast-1"}}
        """
      Then awscli が、`--dimensions` の値として、次の JSON を 1 つの引数で受け取る
        """
        [{"Name":"QueueName","Value":"order-events"}]
        """
      Then awscli が、`--filters` の値として、次の JSON を 1 つの引数で受け取る
        """
        [{"Name":"instance-state-name","Values":["running","stopped"]}]
        """
      Then どちらの結果も isError が無い

    @component-integration
    Scenario: = を含む出力先を指定すると、クエリを開始し、クエリの ID を返す
      Given Athena が、開始したクエリの ID として `b1c2d3e4-f5a6-4b7c-8d9e-0f1a2b3c4d5e` を返す
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "SELECT 1", "output_location": "s3://bucket/dt=2026-01/"}}
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "SELECT 1", "output_location": "s3://bucket/year=2026/month=01/"}}
        """
      Then Athena が、指定した 2 つの出力先を行の順に受け取る
      Then どの結果も isError が無い
      Then どの結果も structuredContent の `QueryExecutionId` が `b1c2d3e4-f5a6-4b7c-8d9e-0f1a2b3c4d5e` になる

  @req-pecot-tools-external-interface-009
  Rule: pecot-tools は、content に structuredContent と同じ内容のテキストを含める

    @component-integration
    Scenario: 成功の応答の content の 2 つ目の text は、structuredContent と一致する
      Given awscli の `sts get-caller-identity` が、JSON を出力する
      When クライアントが、`aws_sts_get_caller_identity` を呼び出す
        """
        {"name": "aws_sts_get_caller_identity", "arguments": {}}
        """
      Then content の 2 つ目の text を JSON として読んだ値が、structuredContent と一致する

    @component-integration
    Scenario: 失敗の応答の content の 2 つ目の text も、structuredContent と一致する
      Given awscli が、AccessDeniedException で終了する
      When クライアントが、`aws_sts_get_caller_identity` を呼び出す
        """
        {"name": "aws_sts_get_caller_identity", "arguments": {}}
        """
      Then isError が true になる
      Then content の 2 つ目の text を JSON として読んだ値が、structuredContent と一致する

  @req-pecot-tools-external-interface-010
  Rule: pecot-tools は、awscli の出力の宣言していないキーを除外する

    @component-integration
    Scenario: 宣言していないキー FutureField を含む出力は、そのキーを除外した結果と warnings になる
      Given awscli の `sts get-caller-identity` の出力に、UserId・Account・Arn と `FutureField` がある
      When クライアントが、`aws_sts_get_caller_identity` を呼び出す
        """
        {"name": "aws_sts_get_caller_identity", "arguments": {}}
        """
      Then 結果に isError が無く、structuredContent に `FutureField` が無い
      Then 結果の warnings が `["Dropped undeclared top-level keys: FutureField"]` になる

  @req-pecot-tools-external-interface-011
  Rule: pecot-tools は、awscli の失敗の種別を返す

    @component-integration
    Scenario: awscli のエラーの文言ごとに、kind が決まる
      Given awscli が、次の表のエラーのどれかで終了する
        | awscli のエラー | kind |
        | 資格情報が見つからない（Unable to locate credentials） | auth-missing |
        | プロファイルが見つからない（The config profile could not be found） | auth-missing |
        | SSO のトークンの期限が切れている | auth-expired |
        | InvalidClientTokenId | auth-invalid |
        | UnrecognizedClientException | auth-invalid |
        | AccessDeniedException | permission-denied |
        | ResourceNotFoundException | resource-not-found |
        | 引数の構文の誤り（終了コード 252） | invalid-input |
      When クライアントが、`aws_lambda_get_function_configuration` を `{"function_name": "x"}` で呼び出す
        """
        {"name": "aws_lambda_get_function_configuration", "arguments": {"function_name": "x"}}
        """
      Then isError が true で、kind が表の値になり、detail が kind の値を含む
      Then 結果の log に、awscli の標準エラーの出力が含まれる

    @component-integration
    Scenario: エラーの形式が json・yaml・text・table のどれでも、無効なアクセスキーの失敗は auth-invalid になる
      Given awscli のエラーの形式（`cli_error_format`）が次の表のどれかで、awscli が `InvalidClientTokenId` のエラーをその形式で出力して終了する
        | エラーの形式 |
        | json |
        | yaml |
        | text |
        | table |
      When クライアントが、形式ごとに `aws_sts_get_caller_identity` を `{}` で呼び出す
        """
        {"name": "aws_sts_get_caller_identity", "arguments": {}}
        """
      Then どの形式でも、isError が true で、kind が auth-invalid になる

    @system-integration
    Scenario: 資格情報を設定していないと、auth-missing になる
      Given AWS の設定ファイルと環境変数のどちらにも、資格情報が無い
      When 利用者のエージェントが、MCP のクライアントから `aws_sts_get_caller_identity` を `{}` で呼び出す
        """
        {"name": "aws_sts_get_caller_identity", "arguments": {}}
        """
      Then isError が true で、kind が auth-missing になる

    @system-integration
    Scenario: profile の値が設定ファイルのプロファイルと一致しないと、auth-missing になる
      Given AWS の設定ファイルに、`nosuch` のプロファイルが無い
      When 利用者のエージェントが、MCP のクライアントから `aws_sts_get_caller_identity` を `{"profile": "nosuch"}` で呼び出す
        """
        {"name": "aws_sts_get_caller_identity", "arguments": {"profile": "nosuch"}}
        """
      Then isError が true で、kind が auth-missing になる

    @system-integration
    Scenario: awscli がパラメータの検証で拒否した呼び出しは、invalid-input になる
      Given AWS の設定ファイルと環境変数のどちらにも、資格情報が無い
      When 利用者のエージェントが、MCP のクライアントから `aws_lambda_get_function_configuration` を、空の `function_name` で呼び出す
        """
        {"name": "aws_lambda_get_function_configuration", "arguments": {"function_name": "", "region": "ap-northeast-1"}}
        """
      Then isError が true で、kind が invalid-input になる

    @system-integration
    Scenario: 権限を付けていない Lambda の関数の設定を読むと、権限が無いとして拒まれる
      Given テスト用アカウントに、ロールが読む権限を持たない Lambda の関数がある
      When build した pecot-tools のサーバのツールを、MCP のクライアントから次の入力で呼ぶ
        """
        {"name": "aws_lambda_get_function_configuration", "arguments": {"profile": "pecot", "function_name": "pecot-denied-function"}}
        """
      Then isError が true になり、結果の kind が permission-denied になる

    @system-integration
    Scenario: 無効なアクセスキーのプロファイルで aws_s3_ls を呼ぶと、キーかプロファイルを確かめる案内を返す
      Given invalid のプロファイルに、AWS に存在しないアクセスキーとシークレットが直に置かれ、SSO の設定は無い
      When build した pecot-tools のサーバのツールを、MCP のクライアントから次の入力で呼ぶ
        """
        {"name": "aws_s3_ls", "arguments": {"profile": "invalid"}}
        """
      Then pecot-tools の aws_s3_ls が isError になり、アクセスキーかプロファイルを確かめるよう案内する
      And 結果の kind が auth-invalid になる

    @system-integration
    Scenario: エラーの形式が json のプロファイルでも、無効なアクセスキーの失敗は auth-invalid になる
      Given invalid のプロファイルに、AWS に存在しないアクセスキーとシークレット、リージョン、`cli_error_format = json` が設定されている
      When 利用者のエージェントが、MCP のクライアントから次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_sts_get_caller_identity", "arguments": {"profile": "invalid"}}
        {"name": "aws_logs_describe_log_groups", "arguments": {"profile": "invalid"}}
        {"name": "aws_s3_ls", "arguments": {"profile": "invalid"}}
        {"name": "aws_ec2_describe_instances", "arguments": {"profile": "invalid"}}
        """
      Then どのツールの結果も isError が true になり、アクセスキーかプロファイルを確かめるよう案内する
      Then どのツールの結果も、kind が auth-invalid になる

    @system-integration
    Scenario: 名前で資源を指定するツールに存在しない名前を渡すと、対象が無いことを示す
      Given テスト用アカウントに、ロールが操作を許された名前の前置きで、存在しない名前がある
      When 利用者のエージェントが、MCP のクライアントから、名前で資源を指定するツールを、存在しない名前の次の入力で 1 行ずつ呼ぶ
        """
        {"name": "aws_lambda_get_function_configuration", "arguments": {"function_name": "<存在しない名前>"}}
        {"name": "aws_logs_describe_log_streams", "arguments": {"log_group_name": "<存在しない名前>"}}
        {"name": "aws_sqs_get_queue_attributes", "arguments": {"queue_url": "https://sqs.<リージョン>.amazonaws.com/<アカウント>/<存在しない名前>"}}
        {"name": "aws_scheduler_get_schedule", "arguments": {"name": "<存在しない名前>"}}
        {"name": "aws_ecr_describe_images", "arguments": {"repository_name": "<存在しない名前>"}}
        {"name": "aws_rds_describe_db_instances", "arguments": {"db_instance_identifier": "<存在しない名前>"}}
        {"name": "aws_s3_ls", "arguments": {"s3_uri": "s3://<存在しない名前>-<アカウント>/"}}
        """
      Then どのツールも isError が true になり、結果の kind が resource-not-found になる

    @system-integration
    Scenario: Athena に存在しないクエリの ID を指定すると、resource-not-found のエラーになる
      Given テスト用アカウントのロールに、Athena のクエリの実行情報と結果を取得する権限がある
      Given Athena に、ID が `00000000-0000-4000-8000-000000000000` のクエリが無い
      When 利用者のエージェントが、MCP のクライアントから、Athena に存在しないクエリの ID を指定した次の入力で、ツールを 1 行ずつ呼び出す
        """
        {"name": "aws_athena_get_query_execution", "arguments": {"query_execution_id": "00000000-0000-4000-8000-000000000000"}}
        {"name": "aws_athena_get_query_results", "arguments": {"query_execution_id": "00000000-0000-4000-8000-000000000000"}}
        """
      Then どのツールも isError が true になり、結果の kind が resource-not-found になる

    @system-integration
    Scenario: 期限の切れた一時の認証情報のプロファイルで呼ぶと、ログインし直す案内を返す
      Given expired のプロファイルに、期限の切れた一時の認証情報がある
      When build した pecot-tools のサーバのツールを、MCP のクライアントから次の入力で呼ぶ
        """
        {"name": "aws_sts_get_caller_identity", "arguments": {"profile": "expired"}}
        """
      Then isError が true になり、結果の kind が auth-expired になる

  @req-pecot-tools-external-interface-012
  Rule: pecot-tools は、指定したプロファイルの資格情報で、許可した AWS の操作を呼び出し、その結果をツールの出力の形（outputSchema）に合わせて返す

    @system-integration
    Scenario: awscli の操作を呼び出すすべてのツールは、エラー無く、出力の形に合う結果を返す
      Given pecot のプロファイルに、テスト用アカウントのテストの資源だけを操作できるロールの資格情報がある
      When 利用者のエージェントが、MCP のクライアントから build した pecot-tools のサーバの awscli の操作を呼び出すすべてのツールを、次の入力で 1 行ずつ呼ぶ
        """
        {"name": "aws_sts_get_caller_identity", "arguments": {}}
        {"name": "aws_lambda_list_functions", "arguments": {"max_items": 10}}
        {"name": "aws_lambda_get_function_configuration", "arguments": {"function_name": "pecot-ci-aws-reader-function"}}
        {"name": "aws_lambda_list_event_source_mappings", "arguments": {"function_name": "pecot-ci-aws-reader-function"}}
        {"name": "aws_logs_describe_log_groups", "arguments": {"log_group_name_prefix": "pecot-ci-aws-reader-"}}
        {"name": "aws_logs_describe_log_streams", "arguments": {"log_group_name": "pecot-ci-aws-reader-logs"}}
        {"name": "aws_logs_get_log_events", "arguments": {"log_group_name": "pecot-ci-aws-reader-logs", "log_stream_name": "pecot-ci-aws-reader-stream"}}
        {"name": "aws_logs_filter_log_events", "arguments": {"log_group_name": "pecot-ci-aws-reader-logs"}}
        {"name": "aws_cloudwatch_get_metric_statistics", "arguments": {"namespace": "AWS/Lambda", "metric_name": "Invocations", "dimensions": [{"name": "FunctionName", "value": "pecot-ci-aws-reader-function"}], "start_time": "<1 時間前>", "end_time": "<今>", "period": 300, "statistics": ["Sum"]}}
        {"name": "aws_sqs_list_queues", "arguments": {"queue_name_prefix": "pecot-ci-aws-reader-"}}
        {"name": "aws_sqs_get_queue_attributes", "arguments": {"queue_url": "https://sqs.<リージョン>.amazonaws.com/<アカウント>/pecot-ci-aws-reader-queue"}}
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "SELECT 1", "work_group": "pecot-ci-aws-reader-workgroup"}}
        {"name": "aws_athena_get_query_execution", "arguments": {"query_execution_id": "<クエリの ID>"}}
        {"name": "aws_athena_get_query_results", "arguments": {"query_execution_id": "<クエリの ID>"}}
        {"name": "aws_s3_ls", "arguments": {"s3_uri": "s3://pecot-ci-aws-reader-athena-<アカウント>-<リージョン>/"}}
        {"name": "aws_rds_describe_events", "arguments": {"duration": 60}}
        {"name": "aws_rds_describe_db_clusters", "arguments": {}}
        {"name": "aws_rds_describe_db_instances", "arguments": {}}
        {"name": "aws_scheduler_list_schedules", "arguments": {"name_prefix": "pecot-ci-aws-reader-"}}
        {"name": "aws_scheduler_get_schedule", "arguments": {"name": "pecot-ci-aws-reader-schedule"}}
        {"name": "aws_ecr_describe_images", "arguments": {"repository_name": "pecot-ci-aws-reader-repository"}}
        {"name": "aws_ec2_describe_instances", "arguments": {"max_items": 10}}
        """
      Then どのツールの結果も isError が true でなく、structuredContent が tools/list のそのツールの outputSchema に合う

  @req-pecot-tools-external-interface-017
  Rule: pecot-tools は、max_items で件数を制限した結果の続きのトークンを nextToken で返す

    @component-integration
    Scenario: 続きのページがあると、max_items を指定できるツールは、nextToken を返す
      Given awscli が、`NextToken` が `eyJuZXh0IjogMX0=` の JSON を出力する
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_athena_get_query_results", "arguments": {"query_execution_id": "b1c2d3e4", "max_items": 1}}
        {"name": "aws_ec2_describe_instances", "arguments": {"max_items": 1}}
        {"name": "aws_ecr_describe_images", "arguments": {"repository_name": "order-api", "max_items": 1}}
        {"name": "aws_lambda_list_event_source_mappings", "arguments": {"max_items": 1}}
        {"name": "aws_lambda_list_functions", "arguments": {"max_items": 1}}
        {"name": "aws_logs_describe_log_groups", "arguments": {"max_items": 1}}
        {"name": "aws_logs_describe_log_streams", "arguments": {"log_group_name": "/aws/lambda/order-notifier", "max_items": 1}}
        {"name": "aws_logs_filter_log_events", "arguments": {"log_group_name": "/aws/lambda/order-notifier", "max_items": 1}}
        {"name": "aws_rds_describe_db_clusters", "arguments": {"max_items": 1}}
        {"name": "aws_rds_describe_db_instances", "arguments": {"max_items": 1}}
        {"name": "aws_rds_describe_events", "arguments": {"max_items": 1}}
        {"name": "aws_scheduler_list_schedules", "arguments": {"max_items": 1}}
        {"name": "aws_sqs_list_queues", "arguments": {"max_items": 1}}
        """
      Then どの結果も、structuredContent の `nextToken` が `eyJuZXh0IjogMX0=` になる

    @component-integration
    Scenario: 最後のページの結果には、nextToken を含めない
      Given awscli が、`NextToken` の無い JSON を出力する
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_athena_get_query_results", "arguments": {"query_execution_id": "b1c2d3e4", "max_items": 1}}
        """
      Then 結果に isError が無い
      Then 結果の structuredContent に `nextToken` が無い

    @system-integration
    Scenario: キューが 1,001 件あるとき、max_items に 1000 を指定すると、nextToken を返す
      Given SQS に、キューが 1,001 件ある
      When 利用者のエージェントが、MCP のクライアントから `aws_sqs_list_queues` を `{"max_items": 1000}` で呼び出す
        """
        {"name": "aws_sqs_list_queues", "arguments": {"max_items": 1000}}
        """
      Then 結果の structuredContent の `QueueUrls` が、先頭の 1,000 件のキューの URL になる
      Then 結果の structuredContent に `nextToken` がある

    @system-integration
    Scenario: nextToken を starting_token に指定すると、残りのキューの URL を返す
      Given SQS に、キューが 1,001 件ある
      Given 利用者のエージェントが、`aws_sqs_list_queues` を `{"max_items": 1000}` で呼び出した結果の `nextToken` を保存している
      When 利用者のエージェントが、その値を `starting_token` に、`1000` を `max_items` に指定して `aws_sqs_list_queues` を呼び出す
        """
        {"name": "aws_sqs_list_queues", "arguments": {"max_items": 1000, "starting_token": "<nextToken の値>"}}
        """
      Then 結果の structuredContent の `QueueUrls` が、残りの 1 件のキューの URL になる
      Then 結果の structuredContent に `nextToken` が無い

  @req-pecot-tools-external-interface-018
  Rule: pecot-tools は、失敗の種別ごとに対処方法を案内する

    @component-integration
    Scenario: awscli のエラーの種別に対応する対処方法を案内する
      Given awscli が、次の表のエラーのどれかを出力して終了する
        | awscli のエラー | kind | 対処方法 |
        | You must specify a region | region-missing | `region` の指定か、プロファイルのリージョンの設定 |
        | ThrottlingException | throttled | 時間を空けた再実行 |
        | TooManyRequestsException | throttled | 時間を空けた再実行 |
        | RequestLimitExceeded | throttled | 時間を空けた再実行 |
        | SlowDown | throttled | 時間を空けた再実行 |
        | Could not connect to the endpoint URL | connection-failed | ネットワーク・プロキシ・リージョンの確認 |
        | Connect timeout on endpoint URL | connection-failed | ネットワーク・プロキシ・リージョンの確認 |
        | Connection was closed before we received a valid response | connection-failed | ネットワーク・プロキシ・リージョンの確認 |
        | Failed to connect to proxy URL | connection-failed | ネットワーク・プロキシ・リージョンの確認 |
        | SSL validation failed | connection-failed | ネットワーク・プロキシ・リージョンの確認と、CA 証明書（`AWS_CA_BUNDLE`）の設定 |
        | Read timeout on endpoint URL | timeout | 範囲を狭めた再実行と、ネットワークの確認 |
      When クライアントが、エラーごとに `aws_logs_describe_log_groups` を `{}` で呼び出す
        """
        {"name": "aws_logs_describe_log_groups", "arguments": {}}
        """
      Then どの結果も isError が true で、kind が表の値になる
      Then どの結果の detail も、表の対処方法を案内する

    @system-integration
    Scenario: リージョンを設定していないと、リージョンの指定を案内する
      Given AWS の設定ファイルに認証情報があり、リージョンは設定ファイルと環境変数のどちらにも無い
      When 利用者のエージェントが、MCP のクライアントから `aws_logs_describe_log_groups` を `{}` で呼び出す
        """
        {"name": "aws_logs_describe_log_groups", "arguments": {}}
        """
      Then isError が true で、kind が region-missing になる
      Then 結果の detail が、`region` の指定か、プロファイルのリージョンの設定を案内する

    @system-integration
    Scenario: AWS の呼び出し回数の制限を超えると、エラーの形式が json でも、しばらく待ってから再実行するよう案内する
      Given AWS が、CloudWatch Logs の呼び出しに ThrottlingException を返す
      Given awscli のエラーの形式（`cli_error_format`）が `enhanced` のプロファイルと、`json` のプロファイルがある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_logs_describe_log_groups", "arguments": {"profile": "enhanced"}}
        {"name": "aws_logs_describe_log_groups", "arguments": {"profile": "json"}}
        """
      Then どの結果も isError が true で、kind が throttled になる
      Then どの結果の detail も、時間を空けた再実行を案内する

    @system-integration
    Scenario: 存在しないリージョンの指定で AWS に接続できないと、ネットワークとリージョンの確認を案内する
      Given AWS の設定ファイルに認証情報があり、リージョンは設定ファイルと環境変数のどちらにも無い
      When 利用者のエージェントが、MCP のクライアントから `aws_logs_describe_log_groups` を `{"region": "ap-northeast-9"}` で呼び出す
        """
        {"name": "aws_logs_describe_log_groups", "arguments": {"region": "ap-northeast-9"}}
        """
      Then isError が true で、kind が connection-failed になる
      Then 結果の detail が、ネットワーク・プロキシ・リージョンの確認を案内する

    @component-integration
    Scenario: awscli の実行がタイムアウトすると、ネットワークの確認も案内する
      Given awscli が、応答を返さず、終了もしない
      When クライアントが、`aws_sts_get_caller_identity` を呼び出し、120 秒が過ぎる
        """
        {"name": "aws_sts_get_caller_identity", "arguments": {}}
        """
      Then isError が true で、kind が timeout になる
      Then 結果の detail が、範囲を狭めた再実行と、ネットワークの確認を案内する

    @system
    Scenario: Athena がクエリの未完了のエラーを返すと、クエリの完了の確認を案内する
      Given Athena が、結果の取得に、クエリが完了していないことを示すエラーを返す
      When クライアントが、`aws_athena_get_query_results` を呼び出す
        """
        {"name": "aws_athena_get_query_results", "arguments": {"query_execution_id": "b1c2d3e4-f5a6-4b7c-8d9e-0f1a2b3c4d5e"}}
        """
      Then isError が true で、kind が query-not-finished になる
      Then 結果の detail が、クエリの完了の確認と、その後の結果の取得を案内する

    @system-integration
    Scenario: 完了していない Athena のクエリの結果を取得すると、クエリの完了の確認を案内する
      Given Athena に、完了していないクエリがある
      When 利用者のエージェントが、MCP のクライアントから `aws_athena_get_query_results` を、そのクエリの ID で呼び出す
        """
        {"name": "aws_athena_get_query_results", "arguments": {"query_execution_id": "<クエリの ID>"}}
        """
      Then isError が true になり、結果の kind が query-not-finished になる
      Then `aws_athena_get_query_execution` でクエリの完了を確認してから、結果をもう一度取得するよう案内する

    @component-integration
    Scenario: SSO のログインで AWS に接続できないと、ネットワークと sso_region の確認を案内する
      Given awscli の `sso login` が、Could not connect to the endpoint URL のエラーで終了する
      When クライアントが、`aws_sso_login` を `{}` で呼び出す
        """
        {"name": "aws_sso_login", "arguments": {}}
        """
      Then isError が true で、kind が connection-failed になる
      Then 結果の detail が、ネットワーク・プロキシ・`sso_region` の確認を案内する

    @component-integration
    Scenario: SSO のログインで承認の URL を取得できずにタイムアウトすると、ネットワークの確認も案内する
      Given awscli の `sso login` が、15 秒以内に承認の URL を出力せず、終了もしない
      When クライアントが、`aws_sso_login` を `{}` で呼び出す
        """
        {"name": "aws_sso_login", "arguments": {}}
        """
      Then isError が true で、kind が timeout になる
      Then 結果の detail が、`aws_sso_login` の再実行を案内する
      Then 結果の detail が、ネットワーク・プロキシ・`sso_region` の確認を案内する

  @req-pecot-tools-external-interface-019
  Rule: pecot-tools は、出力が上限を超えると、出力の量を制限する方法として、そのツールにある入力だけを案内する

    @component-integration
    Scenario: max_items を指定できないツールの出力が 256 KiB を超えると、そのツールにある入力を案内する
      Given awscli が、256 KiB を超える出力を返す
      When クライアントが、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_logs_get_log_events", "arguments": {"log_group_name": "app", "log_stream_name": "main"}}
        {"name": "aws_cloudwatch_get_metric_statistics", "arguments": {"namespace": "AWS/Lambda", "metric_name": "Errors", "start_time": "2026-12-01T00:00:00Z", "end_time": "2026-12-02T00:00:00Z", "period": 60, "statistics": ["Sum"]}}
        {"name": "aws_s3_ls", "arguments": {"s3_uri": "s3://logs/"}}
        {"name": "aws_sqs_get_queue_attributes", "arguments": {"queue_url": "https://sqs.ap-northeast-1.amazonaws.com/123456789012/orders"}}
        {"name": "aws_scheduler_get_schedule", "arguments": {"name": "nightly"}}
        """
      Then どの結果も truncated が true になる
      Then content の 1 つ目の text が、ツールごとに次の表の内容を案内する
        | ツール | 案内 |
        | aws_logs_get_log_events | `limit` を小さくするか、`start_time` と `end_time` の範囲を狭める。続きは `next_token` に指定する |
        | aws_cloudwatch_get_metric_statistics | `start_time` と `end_time` の範囲を狭めるか、`period` を大きくする |
        | aws_s3_ls | `s3_uri` のプレフィックスを長くする |
        | aws_sqs_get_queue_attributes | `attribute_names` に、必要な属性だけを指定する |
        | aws_scheduler_get_schedule | 出力の量を制限する入力は無い |
      Then どの結果の content の 1 つ目の text も、`max_items` と `starting_token` を含まない

  @req-pecot-tools-external-interface-020
  Rule: pecot-tools は、同時に指定できない入力の組み合わせを拒否する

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

    @component-integration
    Scenario: log_stream_names と log_stream_name_prefix を同時に指定すると、invalid-input になる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_logs_filter_log_events", "arguments": {"log_group_name": "/aws/lambda/order-api", "log_stream_names": ["a"], "log_stream_name_prefix": "2026/09"}}
        """
      Then isError が true で、kind が invalid-input になる
      Then 結果の detail が、`log_stream_names` と `log_stream_name_prefix` の両方の名前を含む
      Then awscli は起動されない

    @component-integration
    Scenario: start_time か end_time を duration と同時に指定すると、invalid-input になる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_rds_describe_events", "arguments": {"start_time": "2026-09-01T00:00:00Z", "duration": 60}}
        {"name": "aws_rds_describe_events", "arguments": {"end_time": "2026-09-01T01:00:00Z", "duration": 60}}
        """
      Then どの結果も isError が true で、kind が invalid-input になる
      Then どの結果の detail も、同時に指定した 2 つの入力の名前を含む
      Then awscli は起動されない

  @req-pecot-tools-external-interface-021
  Rule: pecot-tools は、各ツールが読み取り専用かを、MCP のクライアントに通知する

    @component-integration
    Scenario: tools/list は、aws_sso_login と aws_athena_start_query_execution 以外のツールを、読み取り専用のツールとして返す
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When クライアントが `tools/list` を呼び出す
        """
        tools/list
        """
      Then `aws_sso_login` と `aws_athena_start_query_execution` の `readOnlyHint` が false になる
      Then ほかのすべてのツールの `readOnlyHint` が true になる

  @req-pecot-tools-external-interface-022
  Rule: pecot-tools は、リージョンごとの資源について、region に指定したリージョンの情報を返す

    @system-integration
    Scenario: region を指定すると、指定したリージョンのキューだけを返す
      Given SQS に、リージョン `ap-northeast-1` のキュー `order-queue` と、リージョン `us-east-1` のキュー `billing-queue` がある
      Given プロファイル `dev` の設定のリージョンが、`ap-northeast-1` になっている
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを呼び出す
        """
        {"name": "aws_sqs_list_queues", "arguments": {"profile": "dev", "region": "us-east-1"}}
        """
      Then 結果の `QueueUrls` が、`billing-queue` の URL だけになる
