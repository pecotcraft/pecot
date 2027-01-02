Feature: aws_sts_get_caller_identity

  使用している AWS の認証情報の、アカウントと ARN を返すツールです。エージェントが、認証の成功と、操作するアカウントを確認するときに使用します。

  @PT-MCP-AWS_STS_GET_CALLER_IDENTITY-001
  Rule: aws_sts_get_caller_identity は、使用した認証情報のアカウント・ユーザー ID・ARN を返す

    @component-integration @PT-MCP-AWS_STS_GET_CALLER_IDENTITY-001-001
    Scenario: IAM ユーザー dev の認証情報でアカウントを確認すると、アカウント 123456789012 と IAM ユーザー dev の情報を返す
      Given 既定のプロファイルに、アカウント 123456789012 の IAM ユーザー dev の認証情報がある
      When エージェントが、アカウントを確認する
      Then 操作が成功する
      Then アカウントが、123456789012 になる
      Then ユーザー ID が、IAM ユーザー dev の ID になる
      Then ARN が、IAM ユーザー dev の ARN になる
