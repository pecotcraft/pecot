@system-integration
Feature: pecot-tools

  @req-pecot-tools-aws-read-001
  Rule: pecot-tools は、指定したプロファイルの資格情報で、許可した AWS の操作を呼び出し、その結果をツールの出力の形（outputSchema）に合わせて返す

    Scenario: awscli の操作を呼ぶ 22 個のツールは、どれもエラー無く、出力の形に合う結果を返す
      Given pecot のプロファイルに、テスト用アカウントのテストの資源だけを操作できるロールの資格情報がある
      When 利用者のエージェントが、MCP のクライアントから build した pecot-tools のサーバの 22 個のツールを、テストの資源を指定して 1 つずつ呼ぶ
        | ツール                                | 入力                                                                                                                                                                                                                           |
        | aws_sts_get_caller_identity           | {}                                                                                                                                                                                                                             |
        | aws_lambda_list_functions             | {"max_items": 10}                                                                                                                                                                                                              |
        | aws_lambda_get_function_configuration | {"function_name": "pecot-scenario-function"}                                                                                                                                                                                   |
        | aws_lambda_list_event_source_mappings | {"function_name": "pecot-scenario-function"}                                                                                                                                                                                   |
        | aws_logs_describe_log_groups          | {"log_group_name_prefix": "pecot-scenario-"}                                                                                                                                                                                   |
        | aws_logs_describe_log_streams         | {"log_group_name": "pecot-scenario-logs"}                                                                                                                                                                                      |
        | aws_logs_get_log_events               | {"log_group_name": "pecot-scenario-logs", "log_stream_name": "pecot-scenario-stream"}                                                                                                                                          |
        | aws_logs_filter_log_events            | {"log_group_name": "pecot-scenario-logs"}                                                                                                                                                                                      |
        | aws_cloudwatch_get_metric_statistics  | {"namespace": "AWS/Lambda", "metric_name": "Invocations", "dimensions": [{"name": "FunctionName", "value": "pecot-scenario-function"}], "start_time": "<1 時間前>", "end_time": "<今>", "period": 300, "statistics": ["Sum"]} |
        | aws_sqs_list_queues                   | {"queue_name_prefix": "pecot-scenario-"}                                                                                                                                                                                       |
        | aws_sqs_get_queue_attributes          | {"queue_url": "https://sqs.<リージョン>.amazonaws.com/<アカウント>/pecot-scenario-queue"}                                                                                                                                      |
        | aws_athena_start_query_execution      | {"query_string": "SELECT 1", "work_group": "pecot-scenario-workgroup"}                                                                                                                                                         |
        | aws_athena_get_query_execution        | {"query_execution_id": "<クエリの ID>"}                                                                                                                                                                                        |
        | aws_athena_get_query_results          | {"query_execution_id": "<クエリの ID>"}                                                                                                                                                                                        |
        | aws_s3_ls                             | {"s3_uri": "s3://pecot-scenario-athena-<アカウント>-<リージョン>/"}                                                                                                                                                            |
        | aws_rds_describe_events               | {"duration": 60}                                                                                                                                                                                                               |
        | aws_rds_describe_db_clusters          | {}                                                                                                                                                                                                                             |
        | aws_rds_describe_db_instances         | {}                                                                                                                                                                                                                             |
        | aws_scheduler_list_schedules          | {"name_prefix": "pecot-scenario-"}                                                                                                                                                                                             |
        | aws_scheduler_get_schedule            | {"name": "pecot-scenario-schedule"}                                                                                                                                                                                            |
        | aws_ecr_describe_images               | {"repository_name": "pecot-scenario-repository"}                                                                                                                                                                               |
        | aws_ec2_describe_instances            | {"max_items": 10}                                                                                                                                                                                                              |
      Then どのツールの結果も isError が true でなく、structuredContent が tools/list のそのツールの outputSchema に合う

  @req-pecot-tools-aws-read-002
  Rule: pecot-tools は、資格情報に権限の無い操作に AWS が返す拒否のエラーを、権限が無いことを示すエラーとして返す

    Scenario: 権限を付けていない Lambda の関数の設定を読むと、権限が無いとして拒まれる
      Given テスト用アカウントに、ロールが読む権限を持たない Lambda の関数がある
      When 利用者のエージェントが、MCP のクライアントから aws_lambda_get_function_configuration をその関数の名前で呼ぶ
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
      When 利用者のエージェントが、MCP のクライアントから、名前で資源を指定するツールを存在しない名前で 1 つずつ呼ぶ
        | ツール                                |
        | aws_lambda_get_function_configuration |
        | aws_logs_describe_log_streams         |
        | aws_sqs_get_queue_attributes          |
        | aws_scheduler_get_schedule            |
        | aws_ecr_describe_images               |
        | aws_rds_describe_db_instances         |
        | aws_s3_ls                             |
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
