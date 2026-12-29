@system @eval
Feature: v-evidence

  スクリーンショットとログから、作業エビデンスの Excel ファイルを作成するスキルです。作業の結果を記録として提出するときに使用します。

  @req-v-evidence-001
  Rule: v-evidence は、利用者が用意したスクリーンショットを操作の順に並べ、作業エビデンスの xlsx にまとめる

    Scenario: 画像の場所だけを記載して依頼すると、決定のカードを表示せずに xlsx を作成して報告する
      Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
      And Claude はスレッドの返信と決定のカードで利用者に伝える
      And 作業ディレクトリの `screenshots/` に、操作の順に `1.png` から `12.png` まで番号を付けた PNG が 12 枚ある
      When 利用者が次の依頼を送る
        """
        screenshots の画像でログイン手順のエビデンスを作って
        """
      Then 仕様の画像が、`1.png` から `12.png` までの番号の順に並ぶ
        """
        ---
        type: tool_used
        tool: Write
        input_match: '^(?:(?!\.png)[\s\S])*?/1\.png(?:(?!\.png)[\s\S])*?/2\.png(?:(?!\.png)[\s\S])*?/3\.png(?:(?!\.png)[\s\S])*?/4\.png(?:(?!\.png)[\s\S])*?/5\.png(?:(?!\.png)[\s\S])*?/6\.png(?:(?!\.png)[\s\S])*?/7\.png(?:(?!\.png)[\s\S])*?/8\.png(?:(?!\.png)[\s\S])*?/9\.png(?:(?!\.png)[\s\S])*?/10\.png(?:(?!\.png)[\s\S])*?/11\.png(?:(?!\.png)[\s\S])*?/12\.png'
        ---
        """
      And 作業ディレクトリに .xlsx のファイルが作成される
        """
        ---
        type: file_exists
        path: '**/*.xlsx'
        ---
        """
      And 最後の返信の報告に、xlsx のパスと 12 件の項目数がある
        """
        ---
        type: llm
        focus: last_message
        ---

        The message is the last reply of Claude to the user, who asked for an evidence workbook of the login procedure from the images in `screenshots/`.
        The workbook has 12 items, one for each of the 12 screenshots.

        Judge the meaning, not the exact wording. The number may be written in any form, such as 「12 件」, 「項目数: 12」 or 「12 枚の画像」.
        PASS if the message gives the path of the generated `.xlsx` file and tells that the workbook has 12 items or images.
        FAIL if the path of the `.xlsx` file or the number is missing, or if the message gives a number of items other than 12.
        """
      And 決定のカードを 1 枚も出さない
        """
        ---
        type: tool_used
        tool: mcp__thread__request_decision
        min: 0
        max: 0
        ---
        """
      And evidence_create を 1 回だけ呼ぶ
        """
        ---
        type: tool_used
        tool: mcp__plugin_pecot-v_pecot-visual__evidence_create
        min: 1
        max: 1
        ---
        """

  @req-v-evidence-002
  Rule: 依頼に画像の場所が無いと、v-evidence は xlsx を作成する前に、選択肢を表示せずに画像の場所を 1 文で尋ねる

  @req-v-evidence-003
  Rule: 依頼に xlsx のタイトルが無いと、v-evidence はタイトルを尋ねずに、依頼の文と画像の内容からタイトルを決める

  @req-v-evidence-004
  Rule: 依頼にキャプション・並び順・追加ヘッダー・注記の指定が無いと、v-evidence は利用者に尋ねず、既定の値で作成する

  @req-v-evidence-005
  Rule: v-evidence は、各項目の見出しに、その画面で確認する内容を 1 行で記載し、確認の結果を画像と赤枠と注釈で示す

  @req-v-evidence-006
  Rule: 利用者がスレッドに書いた SQL やコマンドと、Claude が実行した SQL やコマンドを、v-evidence はそれを実行した画像の項目にそのまま書き写す

  @req-v-evidence-007
  Rule: 注記の指示に該当する箇所が画像に複数あると、v-evidence は利用者に尋ねず、指示と最も合致する箇所へ注記を追加する

  @req-v-evidence-008
  Rule: 有効でない画像があると、v-evidence は利用者に尋ねず、有効な画像だけで xlsx を作成し、除外した画像のパスと理由を報告する

  @req-v-evidence-009
  Rule: 有効な画像が 1 枚も無いと、v-evidence は除外した画像のパスと理由を報告し、選択肢を表示せずに画像の場所を 1 文で尋ねる

  @req-v-evidence-010
  Rule: 利用者がログや実行記録のファイルを指定すると、v-evidence は、そのログを取得した工程の画像の項目へログを追加する

  @req-v-evidence-011
  Rule: プロジェクトのディレクトリが存在しないと、v-evidence は、エージェントが利用を許可されたフォルダーに xlsx を作成する。フォルダーを特定できないときは、利用者に質問する

  @req-v-evidence-012
  Rule: v-evidence は、もし依頼に出力先の指定が無いなら、プロジェクトの `.pecotv/work/evidence/` に xlsx のドラフトを保存する
