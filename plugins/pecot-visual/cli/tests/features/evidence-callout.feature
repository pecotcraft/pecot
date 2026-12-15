@component
Feature: エビデンスの xlsx の吹き出しの注記

  Rule: 吹き出しの注記は、画像の右の余白に配置する

    Scenario: 注記の枠は画像の右端より右にあり、画像に重ならない
      Given 表示幅 960px の画像に、指し先 (0.44, 0.33) の吹き出しの注記が 1 つある
      When xlsx の配置を決める
        """
        buildEvidenceLayout
        """
      Then 注記の枠の左端は画像の右端より右にあり、枠の縦の中心は指し先の高さにそろう

    Scenario: 長い文言は枠の幅で折り返し、枠の高さが行数に合わせて増える
      Given 枠の幅に 1 行で収まらない文言の注記がある
      When xlsx の配置を決める
        """
        buildEvidenceLayout
        """
      Then 枠の幅は変わらず、枠の高さが 2 行以上の文言を収める高さになる

  Rule: 注記の枠から指し先へ矢印を描画する

    Scenario: 矢印は注記の枠の左辺から出て、矢尻が指し先にある
      Given 指し先 (0.44, 0.33) の吹き出しの注記がある
      When xlsx を生成する
        """
        buildEvidenceLayout と buildDrawingXml
        """
      Then 枠の左辺の中点から指し先へ向かう矢尻付きの線が描画される

  Rule: 同じ画像の複数の注記は、余白の中で重ならない

    Scenario: 指し先の高さが近い 3 つの注記は、指し先の上からの順に間隔を空けて縦に並ぶ
      Given 1 枚の画像に、指し先の高さが近い吹き出しの注記が 3 つある
      When xlsx の配置を決める
        """
        buildEvidenceLayout
        """
      Then 3 つの枠は互いに重ならず、指し先の高さの順に上から並ぶ

    Scenario: 最後の注記の枠の下端が画像の下端より下にあるときは、次の項目が注記より下から始まる
      Given 画像の下端の近くを指す吹き出しの注記が並び、最後の枠の下端が画像の下端より下にある
      When xlsx の配置を決める
        """
        buildEvidenceLayout
        """
      Then 次の項目のキャプションの行は、最後の枠の下端より下にある

  Rule: 吹き出しの注記の位置と寸法は、ツールが決める

    Scenario: 吹き出しの注記に box を記述した仕様は、検証エラーになる
      Given 吹き出しの注記に box を記述した仕様 JSON がある
      When evidence_create を実行する
        """
        executeEvidenceCreate
        """
      Then invalid-spec になり、items[0].annotations[0].box が未知のキーとして列挙される
