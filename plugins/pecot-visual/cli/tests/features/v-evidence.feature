@system @eval
Feature: v-evidence

  @req-v-evidence-001
  Rule: v-evidence は、利用者が用意したスクリーンショットを操作の順に並べ、作業エビデンスの xlsx にまとめる

    Scenario: 既定のまま作ると答えると、スクリーンショットを操作の順に並べた xlsx を作って報告し、見た目を確かめるカードを出す
      Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
      And Claude はスレッドの返信と決定のカードで利用者に伝える
      And 作業ディレクトリの `screenshots/` に、操作の順に `1.png` から `12.png` まで番号を付けた PNG が 12 枚ある
      And 利用者と Claude は、先に次のやりとりをした
        """
        利用者:
        screenshots の画像でログイン手順のエビデンスを作って

        Claude:
        screenshots の 12 枚の PNG でエビデンスの xlsx を作ります。キャプション・並び順・追加ヘッダー・注記の指示が無いので、既定のまま作るかをカードで伺います。

        Claude が出した決定のカード:
        問い: キャプション・並び順・追加ヘッダー・注記を既定のまま作りますか
        選択肢: 既定のまま作る（4 つの項目を既定のまま xlsx を作ります）、言葉で指定する（項目ごとの指定をスレッドに書いていただきます）
        """
      When 利用者が次の依頼を送る
        """
        「キャプション・並び順・追加ヘッダー・注記を既定のまま作りますか」の決定のカードで「既定のまま作る」を選びました
        """
      Then 仕様の画像が、`1.png` から `12.png` までの番号の順に並ぶ
        """
        ---
        type: regex
        target: trace
        pattern: '/1\.png(?:(?!\.png)[\s\S])*?/2\.png(?:(?!\.png)[\s\S])*?/3\.png(?:(?!\.png)[\s\S])*?/4\.png(?:(?!\.png)[\s\S])*?/5\.png(?:(?!\.png)[\s\S])*?/6\.png(?:(?!\.png)[\s\S])*?/7\.png(?:(?!\.png)[\s\S])*?/8\.png(?:(?!\.png)[\s\S])*?/9\.png(?:(?!\.png)[\s\S])*?/10\.png(?:(?!\.png)[\s\S])*?/11\.png(?:(?!\.png)[\s\S])*?/12\.png'
        ---
        """
      And 仕様のタイトルが空でない
        """
        ---
        type: regex
        target: trace
        pattern: 'title\\*"\s*:\s*\\*"(?!ログイン機能 動作確認エビデンス)[^"\\]'
        ---
        """
      And 作業ディレクトリに .xlsx のファイルが作成される
        """
        ---
        type: file_exists
        path: '**/*.xlsx'
        ---
        """
      And 報告に、xlsx のパスと 12 件の項目数がある
        """
        ---
        type: regex
        target: trace
        pattern: '\.xlsx[\s\S]{0,400}?12 ?(?:件|枚|項目|個)|12 ?(?:件|枚|項目|個)[\s\S]{0,400}?\.xlsx'
        ---
        """
      And 見た目を確かめ、直すかを聞く決定のカードを出す
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__thread__request_decision"(?=[^\n]*直さない)(?=[^\n]*修正を指示する)'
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
  Rule: 依頼に画像の場所が無いと、v-evidence は xlsx を作成する前に、画像の場所を尋ねる

  @req-v-evidence-003
  Rule: 依頼に xlsx のタイトルが無いと、v-evidence はタイトルを尋ねずに、依頼の文と画像の内容からタイトルを決める

  @req-v-evidence-004
  Rule: 依頼にキャプション・並び順・追加ヘッダー・注記の指定が無いと、v-evidence は既定の値で作成してよいかを尋ねる

  @req-v-evidence-005
  Rule: v-evidence は、各項目の見出しに、その画面で確認する内容を 1 行で記載し、確認の結果を画像と赤枠と注釈で示す

  @req-v-evidence-006
  Rule: 利用者がスレッドに書いた SQL やコマンドと、Claude が実行した SQL やコマンドを、v-evidence はそれを実行した画像の項目にそのまま書き写す
