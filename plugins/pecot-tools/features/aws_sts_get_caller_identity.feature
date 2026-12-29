Feature: aws_sts_get_caller_identity

  使用している AWS の認証情報の、アカウントと ARN を返すツールです。エージェントが、認証の成功と、操作するアカウントを確認するときに使用します。

  @req-aws_sts_get_caller_identity-001
  Rule: aws_sts_get_caller_identity は、使用した認証情報のアカウント・ユーザー ID・ARN を返す

    @component-integration
    Scenario: IAM ユーザーの認証情報で呼び出すと、その IAM ユーザーの情報を返す
      Given 既定のプロファイルに、アカウント `123456789012` の IAM ユーザー `dev`（ユーザー ID は `AIDAEXAMPLEUSERID`）の認証情報がある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_sts_get_caller_identity", "arguments": {}}
        """
      Then 結果に isError が無い
      Then 結果の structuredContent の `Account` が `123456789012` になる
      Then 結果の structuredContent の `UserId` が `AIDAEXAMPLEUSERID` になる
      Then 結果の structuredContent の `Arn` が `arn:aws:iam::123456789012:user/dev` になる
