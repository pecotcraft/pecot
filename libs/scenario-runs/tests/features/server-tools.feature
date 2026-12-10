@component
Feature: サーバの接続の確かめ

  Scenario: 読み込んだ版の定義書に無いツールは、作業ツリーの定義書にあっても欠けたツールに数えない
    Given 版 13.1.1 の定義書に、pecot-workflow のツールが board_check・board_show の 2 つ並ぶ
    And 作業ツリーの定義書に、pecot-workflow のツールが board_check・board_show・app_create の 3 つ並ぶ
    And system/init の tools に、pecot-workflow の board_check・board_show が並ぶ
    When サーバの接続の確かめの step が、次の plugins の項目を持つ system/init を読む
      """
      {"name": "pecot-w", "path": "/home/user/pecot/plugins/pecot-workflow", "version": "13.1.1"}
      """
    Then step が成功する

  Scenario: 読み込んだ版の定義書のツールが system/init に欠けると、欠けたツールの名前で失敗する
    Given 版 13.1.1 の定義書に、pecot-workflow のツールが board_check・board_show の 2 つ並ぶ
    And system/init の tools に、pecot-workflow の board_show だけが並ぶ
    When サーバの接続の確かめの step が、次の plugins の項目を持つ system/init を読む
      """
      {"name": "pecot-w", "path": "/home/user/pecot/plugins/pecot-workflow", "version": "13.1.1"}
      """
    Then step が失敗し、欠けたツールに board_check が並ぶ

  Scenario: pecot-tools の読み込んだ版の定義書に無いツールは、作業ツリーの定義書にあっても欠けたツールに数えない
    Given 版 4.0.3 の定義書に、pecot-tools のツールが aws_sts_get_caller_identity・aws_s3_ls の 2 つ並ぶ
    And 作業ツリーの定義書に、pecot-tools のツールが aws_sts_get_caller_identity・aws_s3_ls・aws_ec2_describe_vpcs の 3 つ並ぶ
    And system/init の tools に、pecot-tools の aws_sts_get_caller_identity・aws_s3_ls が並ぶ
    When サーバの接続の確かめの step が、次の plugins の項目を持つ system/init を読む
      """
      {"name": "pecot-t", "path": "/home/user/pecot/plugins/pecot-tools", "version": "4.0.3"}
      """
    Then step が成功する

  Scenario: pecot-tools の読み込んだ版の定義書のツールが system/init に欠けると、欠けたツールの名前で失敗する
    Given 版 4.0.3 の定義書に、pecot-tools のツールが aws_sts_get_caller_identity・aws_s3_ls の 2 つ並ぶ
    And system/init の tools に、pecot-tools の aws_s3_ls だけが並ぶ
    When サーバの接続の確かめの step が、次の plugins の項目を持つ system/init を読む
      """
      {"name": "pecot-t", "path": "/home/user/pecot/plugins/pecot-tools", "version": "4.0.3"}
      """
    Then step が失敗し、欠けたツールに aws_sts_get_caller_identity が並ぶ
