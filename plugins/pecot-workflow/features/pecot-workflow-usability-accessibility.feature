Feature: ユーザビリティ及びアクセシビリティ
  エージェントは、止められた gh のコマンドの代わりに、どのスキルの手順で進めるかを知りたい

  @req-pecot-workflow-usability-accessibility-001
  Rule: フックの案内は、手順の場所として、無くなった w-help のファイルでなくスキルを示す

    @component-integration
    Scenario: gh pr create を止めたときの案内が、手順の場所として w-pr スキルを示す
      Given pecot-w のフックが有効になっている
      When エージェントが次のコマンドを実行しようとする
        """
        gh pr create
        """
      Then 止めた案内が、手順の場所として `/pecot-w:w-pr` を示す

    @component-integration
    Scenario: gh issue create を止めたときの案内が、手順の場所として起票のスキルを示す
      Given pecot-w のフックが有効になっている
      When エージェントが次のコマンドを実行しようとする
        """
        gh issue create
        """
      Then 止めた案内が、手順の場所として `/pecot-w:w-ready` と `/pecot-w:w-quick` を示す

    @component-integration
    Scenario: gh stack を止めたときの案内が、スタックした PR を作る手順の場所として w-pr スキルを示す
      Given pecot-w のフックが有効になっている
      When エージェントが次のコマンドを実行しようとする
        """
        gh stack submit
        """
      Then 止めた案内が、スタックした PR を作る手順の場所として `/pecot-w:w-pr` を示す
