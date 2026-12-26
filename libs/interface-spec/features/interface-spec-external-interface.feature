Feature: 外部インタフェース

  @req-interface-spec-external-interface-001
  Rule: `interface-spec validate` と `interface-spec links` の結果は、git が追跡しているリポジトリ内のファイルだけで決まる

    @system-integration
    Scenario: git に追加していないファイルの環境変数は、検査しない
      Given `targets.json` のソースの指定に一致する、git に追加していないファイルがある
      And そのファイルが、定義書に記載の無い環境変数を読み取っている
      When 開発者が `interface-spec validate --root <リポジトリ>` を実行する
        """
        pnpm exec tsx libs/interface-spec/src/cli.ts validate --root "$FIXTURE"
        """
      Then 何も出力せず、終了コードが 0 になる

    @system-integration
    Scenario: git が追跡しているファイルを作業ツリーから削除していても、検査が成功する
      Given git が追跡しているプラグインのソースのファイルを、作業ツリーから削除している
      When 開発者が `interface-spec validate --root <リポジトリ>` を実行する
        """
        pnpm exec tsx libs/interface-spec/src/cli.ts validate --root "$FIXTURE"
        """
      Then 何も出力せず、終了コードが 0 になる

    @system-integration
    Scenario: ソースに `libs/` のファイルを指定すると、そのファイルの環境変数も検査する
      Given `targets.json` のプラグインのソースに、`../../libs/core/src/*.ts` を指定している
      And git が追跡している `libs/core/src/auth.ts` が、定義書に記載の無い環境変数を読み取っている
      When 開発者が `interface-spec validate --root <リポジトリ>` を実行する
        """
        pnpm exec tsx libs/interface-spec/src/cli.ts validate --root "$FIXTURE"
        """
      Then `libs/core/src/auth.ts` とその環境変数の名前を含むエラーを出力する
      And 終了コードが 1 になる

    @system-integration
    Scenario: git に追加していないテストのファイルの ID は、定義書の ID と比較しない
      Given `targets.json` のテストの指定に一致する、git に追加していないファイルがある
      And そのファイルに、定義書に記載の無い ID がある
      When 開発者が `interface-spec links --root <リポジトリ>` を実行する
        """
        pnpm exec tsx libs/interface-spec/src/cli.ts links --root "$FIXTURE"
        """
      Then 何も出力せず、終了コードが 0 になる

  @req-interface-spec-external-interface-002
  Rule: `interface-spec validate` と `interface-spec links` は、検査できない場合は、成功と指摘のどちらにもせず、エラーとして終了する

    @system-integration
    Scenario: ソースにリポジトリの外部のファイルを指定すると、終了コード 2 で終了する
      Given `targets.json` のプラグインのソースに、`../../../outside/*.ts` を指定している
      When 開発者が `interface-spec validate --root <リポジトリ>` を実行する
        """
        pnpm exec tsx libs/interface-spec/src/cli.ts validate --root "$FIXTURE"
        """
      Then ソースの指定がリポジトリの外部であるというエラーを出力する
      And 終了コードが 2 になる

    @system-integration
    Scenario: git のリポジトリでないディレクトリを指定すると、終了コード 2 で終了する
      Given git のリポジトリでないディレクトリに、`targets.json` でソースを指定したプラグインと定義書がある
      When 開発者が `interface-spec validate --root <ディレクトリ>` を実行する
        """
        pnpm exec tsx libs/interface-spec/src/cli.ts validate --root "$FIXTURE"
        """
      Then git からファイルの一覧を取得できないというエラーを出力する
      And 終了コードが 2 になる

    @system-integration
    Scenario: git のリポジトリでないディレクトリで `interface-spec links` を実行すると、終了コード 2 で終了する
      Given git のリポジトリでないディレクトリに、`targets.json` でテストを指定したプラグインと定義書がある
      When 開発者が `interface-spec links --root <ディレクトリ>` を実行する
        """
        pnpm exec tsx libs/interface-spec/src/cli.ts links --root "$FIXTURE"
        """
      Then git からファイルの一覧を取得できないというエラーを出力する
      And 終了コードが 2 になる
