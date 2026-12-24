Feature: 情報システム稼働環境

  @req-pecot-visual-runtime-environment-001
  Rule: ツールは、Windows 形式のパスを、対応する WSL のパスに変換して処理し、変換できないパスにはエラーを返す

    @system
    Scenario: Windows 形式のパスを指定すると、対応する WSL のパスのファイルを読み書きする
      Given Windows の MCP クライアントが、WSL のディストリビューション `Ubuntu` の MCP サーバに接続している
      And WSL の `/home/me/spec.json` に、`evidence_create` の仕様 JSON が保存され、仕様 JSON に記載した画像も保存されている
      And Windows に、ディレクトリ `C:\work` がある
      When エージェントが `evidence_create` を次の入力で呼び出す
        """
        {"input_path": "\\\\wsl.localhost\\Ubuntu\\home\\me\\spec.json", "out_path": "C:\\work\\evidence.xlsx"}
        """
      Then WSL の `/mnt/c/work/evidence.xlsx` が作成される

    @system
    Scenario: MCP サーバを実行していないディストリビューションのパスを指定すると、invalid-path のエラーを返す
      Given Windows の MCP クライアントが、WSL のディストリビューション `Ubuntu` の MCP サーバに接続している
      When エージェントが `evidence_create` を次の入力で呼び出す
        """
        {"input_path": "\\\\wsl.localhost\\Debian\\home\\me\\spec.json", "out_path": "C:\\work\\evidence.xlsx"}
        """
      Then 結果の `isError` が `true`、`kind` が `invalid-path` になる
      And WSL の `/mnt/c/work/evidence.xlsx` は作成されない
