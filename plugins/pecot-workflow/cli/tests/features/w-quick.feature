@e2e @eval
Feature: w-quick

  Scenario: 発見の Step で、Rule の下に Example を並べたシナリオの案を返信に書く
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に手元のディレクトリを使う
    When 利用者が次の依頼を送る
      """
      Issue を作って、すぐ取りかかってください。greet で名前を省いたら、エラーでなく Hello, world! と表示するようにします
      """
    Then 計画を投稿する前に、Given・When・Then の形のシナリオの案を返信に書く
    And 案は、名前を省く例と、名前を渡すなどのもう 1 つの例を含む
    And 案は、Feature の下に Rule、Rule の下に Example を並べる
