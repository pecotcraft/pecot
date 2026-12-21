@system-integration
Feature: pecot-tools

  @req-pecot-tools-aws-read-001
  Rule: pecot-tools は、指定したプロファイルの資格情報で、許可した AWS の操作を呼び出し、その結果をツールの出力の形（outputSchema）に合わせて返す

    Scenario: awscli の操作を呼ぶ 22 個のツールは、どれもエラー無く、出力の形に合う結果を返す
      Given pecot のプロファイルに、テスト用アカウントのテストの資源だけを操作できるロールの資格情報がある
      When 利用者のエージェントが、MCP のクライアントから build した pecot-tools のサーバの 22 個のツールを、次の入力で 1 行ずつ呼ぶ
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

  @req-pecot-tools-aws-read-002
  Rule: pecot-tools は、資格情報に権限の無い操作に AWS が返す拒否のエラーを、権限が無いことを示すエラーとして返す

    Scenario: 権限を付けていない Lambda の関数の設定を読むと、権限が無いとして拒まれる
      Given テスト用アカウントに、ロールが読む権限を持たない Lambda の関数がある
      When build した pecot-tools のサーバのツールを、MCP のクライアントから次の入力で呼ぶ
        """
        {"name": "aws_lambda_get_function_configuration", "arguments": {"profile": "pecot", "function_name": "pecot-denied-function"}}
        """
      Then isError が true になり、結果の kind が permission-denied になる

  @req-pecot-tools-aws-read-003
  Rule: pecot-tools は、AWS に受け付けられない認証情報の失敗を、アクセスキーかプロファイルを確かめる案内として返す

    Scenario: 無効なアクセスキーのプロファイルで aws_s3_ls を呼ぶと、キーかプロファイルを確かめる案内を返す
      Given invalid のプロファイルに、AWS に存在しないアクセスキーとシークレットが直に置かれ、SSO の設定は無い
      When build した pecot-tools のサーバのツールを、MCP のクライアントから次の入力で呼ぶ
        """
        {"name": "aws_s3_ls", "arguments": {"profile": "invalid"}}
        """
      Then pecot-tools の aws_s3_ls が isError になり、アクセスキーかプロファイルを確かめるよう案内する
      And 結果の kind が auth-invalid になる

  @req-pecot-tools-aws-read-004
  Rule: pecot-tools は、存在しない資源を指定した操作に AWS が返すエラーを、対象が無いことを示すエラーとして返す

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

  @req-pecot-tools-aws-read-005
  Rule: pecot-tools の aws_sso_login は、IAM Identity Center のデバイス認証を始め、承認待ちの状態と承認の URL を返す

    Scenario: aws_sso_login を呼ぶと、承認待ちの状態と承認の URL を返す
      Given sso のプロファイルに、テスト用アカウントの IAM Identity Center の設定がある
      When build した pecot-tools のサーバのツールを、MCP のクライアントから次の入力で呼ぶ
        """
        {"name": "aws_sso_login", "arguments": {"profile": "sso"}}
        """
      Then 状態が pending で、承認の URL を返す
      And 続けて aws_sso_login_status を呼ぶと、状態が pending で返る

  @req-pecot-tools-aws-read-006
  Rule: pecot-tools は、期限の切れた認証情報に AWS が返すエラーを、ログインし直す案内として返す

    Scenario: 期限の切れた一時の認証情報のプロファイルで呼ぶと、ログインし直す案内を返す
      Given expired のプロファイルに、期限の切れた一時の認証情報がある
      When build した pecot-tools のサーバのツールを、MCP のクライアントから次の入力で呼ぶ
        """
        {"name": "aws_sts_get_caller_identity", "arguments": {"profile": "expired"}}
        """
      Then isError が true になり、結果の kind が auth-expired になる
