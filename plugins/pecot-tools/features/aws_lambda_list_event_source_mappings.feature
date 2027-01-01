Feature: aws_lambda_list_event_source_mappings

  Lambda の関数と、イベントソースの対応を一覧にするツールです。エージェントが、関数を起動するキューやストリームを調べるときに使用します。

  @req-aws_lambda_list_event_source_mappings-001
  Rule: aws_lambda_list_event_source_mappings は、イベントソースと関数のマッピングの一覧を返す

    @component-integration @scenario-aws_lambda_list_event_source_mappings-001
    Scenario: 関数を起動するキューの一覧を取得すると、2 組のキューと関数をすべて返す
      Given Lambda に、キュー order-events が関数 order-notifier を起動する設定がある
      Given Lambda に、キュー refund-events が関数 refund-notifier を起動する設定がある
      When エージェントが、関数を起動するイベントソースの一覧を取得する
      Then 操作が成功する
      Then イベントソースと関数の組が、2 件返る
      Then どの組のキューと関数も、Lambda の設定と一致する
