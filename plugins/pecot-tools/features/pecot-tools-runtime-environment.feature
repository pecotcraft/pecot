Feature: 情報システム稼働環境

  @req-pecot-tools-runtime-environment-001
  Rule: awscli が見つからないか、版が 2.22 未満のときは、awscli-missing の失敗を返す

    @component-integration
    Scenario: awscli が導入されていない環境でツールを呼び出すと、awscli-missing になる
      Given PATH に `aws` が無い
      When クライアントが、`aws_sts_get_caller_identity` を呼び出す
        """
        {"name": "aws_sts_get_caller_identity", "arguments": {}}
        """
      Then isError が true で、kind が awscli-missing になる

    @component-integration
    Scenario: awscli の版が 2.15.0 だと、aws sso login を起動せずに、awscli-missing になる
      Given PATH の `aws` の版が、2.15.0 になっている
      When クライアントが、`aws_sso_login` を呼び出す
        """
        {"name": "aws_sso_login", "arguments": {}}
        """
      Then isError が true で、kind が awscli-missing になる
      Then `aws sso login` は起動されない
