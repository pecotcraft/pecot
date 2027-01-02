@system @eval
Feature: v-evidence

  スクリーンショットとログから、作業エビデンスの Excel ファイルを作成するスキルです。作業の結果を記録として提出するときに使用します。

  @PV-SKILL-EVIDENCE-001
  Rule: v-evidence は、利用者が用意したスクリーンショットを操作の順に並べ、作業エビデンスの xlsx にまとめる

    @PV-SKILL-EVIDENCE-001-001
    Scenario: 画像の場所だけを記載して依頼すると、決定のカードを表示せずに xlsx を作成して報告する
      Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
      And Claude はスレッドの返信と決定のカードで利用者に伝える
      And 作業ディレクトリに、操作の順に番号を付けたスクリーンショットが 12 枚ある
      When 利用者が、スクリーンショットからログイン手順のエビデンスを作成するよう依頼する
      Then xlsx の画像が、操作の順に並ぶ
      And 作業ディレクトリに、xlsx が作成される
      And 最後の返信に、xlsx のパスと 12 件の項目数が記載される
      And 決定のカードは 1 枚も表示されない
      And xlsx が 1 回だけ作成される

  @PV-SKILL-EVIDENCE-002
  Rule: 依頼に画像の場所が無いと、v-evidence は xlsx を作成する前に、選択肢を表示せずに画像の場所を 1 文で尋ねる

  @PV-SKILL-EVIDENCE-003
  Rule: 依頼に xlsx のタイトルが無いと、v-evidence はタイトルを尋ねずに、依頼の文と画像の内容からタイトルを決める

  @PV-SKILL-EVIDENCE-004
  Rule: 依頼にキャプション・並び順・追加ヘッダー・注記の指定が無いと、v-evidence は利用者に尋ねず、既定の値で作成する

  @PV-SKILL-EVIDENCE-005
  Rule: v-evidence は、各項目の見出しに、その画面で確認する内容を 1 行で記載し、確認の結果を画像と赤枠と注釈で示す

  @PV-SKILL-EVIDENCE-006
  Rule: 利用者がスレッドに書いた SQL やコマンドと、Claude が実行した SQL やコマンドを、v-evidence はそれを実行した画像の項目にそのまま書き写す

  @PV-SKILL-EVIDENCE-007
  Rule: 注記の指示に該当する箇所が画像に複数あると、v-evidence は利用者に尋ねず、指示と最も合致する箇所へ注記を追加する

  @PV-SKILL-EVIDENCE-008
  Rule: 有効でない画像があると、v-evidence は利用者に尋ねず、有効な画像だけで xlsx を作成し、除外した画像のパスと理由を報告する

  @PV-SKILL-EVIDENCE-009
  Rule: 有効な画像が 1 枚も無いと、v-evidence は除外した画像のパスと理由を報告し、選択肢を表示せずに画像の場所を 1 文で尋ねる

  @PV-SKILL-EVIDENCE-010
  Rule: 利用者がログや実行記録のファイルを指定すると、v-evidence は、そのログを取得した工程の画像の項目へログを追加する

  @PV-SKILL-EVIDENCE-011
  Rule: プロジェクトのディレクトリが存在しないと、v-evidence は、エージェントが利用を許可されたフォルダーに xlsx を作成する。フォルダーを特定できないときは、利用者に質問する

  @PV-SKILL-EVIDENCE-012
  Rule: v-evidence は、もし依頼に出力先の指定が無いなら、プロジェクトの `.pecotv/work/evidence/` に xlsx のドラフトを保存する
