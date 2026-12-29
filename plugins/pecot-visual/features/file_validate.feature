Feature: file_validate

  編集したレイアウトの仕様の YAML を検証し、誤りをエージェントに通知するツールです。エージェントがファイルを編集した後に、hook が使用します。

  @req-file_validate-001
  Rule: file_validate は、テーマか Slidev のプロジェクトの参照の YAML を編集すると、同じディレクトリのすべての参照の YAML をスキーマで検証し、違反を返す

    @system
    Scenario: 参照の YAML がスキーマに違反すると、編集していない YAML の違反も含めて、ファイルの名前と違反の内容を返す
      Given テーマの `references/cover.yaml` に、スキーマの違反がある
      When エージェントが、テーマの `references/plain.yaml` から必須の項目 `category` を削除し、フックが次の入力で `file_validate` を実行する
        """
        {"file_path": "<Slidev のプロジェクト>/node_modules/<テーマ>/references/plain.yaml", "cwd": "<Slidev のプロジェクト>"}
        """
      Then 結果の `hookSpecificOutput.additionalContext` に、`plain.yaml` と、`category` が必須であることが記載される
      And 編集していない `cover.yaml` の違反も記載される
      And `file_validate` は、`references/` のどの YAML の内容も変更しない

    @component-integration
    Scenario: 参照の YAML に構文の誤りがあると、違反として返す
      Given テーマの `references/` の YAML に、スキーマの違反は無い
      When エージェントが、引用符を閉じていない行をテーマの `references/plain.yaml` に追加し、フックが次の入力で `file_validate` を実行する
        """
        {"file_path": "<Slidev のプロジェクト>/node_modules/<テーマ>/references/plain.yaml", "cwd": "<Slidev のプロジェクト>"}
        """
      Then 結果の `additionalContext` に、`references schema violations` と、`plain.yaml` と、`YAML parse error` が記載される

    @component-integration
    Scenario: テーマが参照のディレクトリの名前を変更していても、違反を返す
      Given テーマの `pecot-theme.json` は、`layouts.references` に `specs` を指定している
      When エージェントが、テーマの `specs/plain.yaml` から必須の項目 `category` を削除し、フックが次の入力で `file_validate` を実行する
        """
        {"file_path": "<Slidev のプロジェクト>/node_modules/<テーマ>/specs/plain.yaml", "cwd": "<Slidev のプロジェクト>"}
        """
      Then 結果の `additionalContext` に、`plain.yaml` と、`category` が必須であることが記載される

  @req-file_validate-002
  Rule: file_validate は、参照の YAML から違反を検出しないか、編集したファイルが参照の YAML でないと、空のオブジェクトを返す

    @component-integration
    Scenario: テーマの参照の YAML から違反を検出しないと、空のオブジェクトを返す
      Given テーマの `references/` の YAML に、スキーマの違反は無い
      When エージェントが、テーマの `references/plain.yaml` の `description` の文を変更し、フックが次の入力で `file_validate` を実行する
        """
        {"file_path": "<Slidev のプロジェクト>/node_modules/<テーマ>/references/plain.yaml", "cwd": "<Slidev のプロジェクト>"}
        """
      Then 結果の `isError` が `true` にならず、`structuredContent` が `{}` になる

    @component-integration
    Scenario: Slidev のプロジェクトの参照の YAML がテーマの _common.yaml を includes で参照していても、空のオブジェクトを返す
      Given テーマの `references/` に `_common.yaml` があり、Slidev のプロジェクトの `references/` には無い
      When エージェントが、Slidev のプロジェクトに、`_common` を参照する正しい `references/plain.yaml` を作成し、フックが次の入力で `file_validate` を実行する
        """
        {"file_path": "<Slidev のプロジェクト>/references/plain.yaml", "cwd": "<Slidev のプロジェクト>"}
        """
      Then 結果の `isError` が `true` にならず、`structuredContent` が `{}` になる

    @component-integration
    Scenario: 参照のディレクトリの外の YAML を編集すると、空のオブジェクトを返す
      Given テーマの `layouts.references` に、`data` は指定されていない
      When エージェントが、参照の YAML のスキーマに違反する `data/sales.yaml` を Slidev のプロジェクトに作成し、フックが次の入力で `file_validate` を実行する
        """
        {"file_path": "<Slidev のプロジェクト>/data/sales.yaml", "cwd": "<Slidev のプロジェクト>"}
        """
      Then 結果の `isError` が `true` にならず、`structuredContent` が `{}` になる

  @req-file_validate-003
  Rule: file_validate は、検証を完了できないと、エラーにせず、参照の YAML を検証していないことと理由を返す

    @component-integration
    Scenario: テーマが node_modules に無い Slidev のプロジェクトの参照の YAML を編集すると、YAML を検証していないことと、slide_sync の実行の案内を返す
      Given Slidev のプロジェクトの `node_modules` に、`slides.md` の `theme` に指定したテーマは無い
      When エージェントが Slidev のプロジェクトの `references/plain.yaml` を編集し、フックが次の入力で `file_validate` を実行する
        """
        {"file_path": "<Slidev のプロジェクト>/references/plain.yaml", "cwd": "<Slidev のプロジェクト>"}
        """
      Then 結果の `isError` が `true` にならない
      And 結果の `additionalContext` に、`references validation not run`・理由 `theme-unlinked`・`slide_sync` の実行の案内が記載される

  @req-file_validate-004
  Rule: file_validate は、検証の結果を 3000 バイトまで返し、省略した違反の件数を知らせる

    @component-integration
    Scenario: 検証の結果が 3000 バイトを超えると、上限までの結果と、省略した違反の件数を返す
      Given テーマの `references/` に、違反が 1 件ずつある YAML が 99 個ある
      When エージェントが、違反が 1 件ある 100 個目の YAML `references/many-99.yaml` をテーマに作成し、フックが次の入力で `file_validate` を実行する
        """
        {"file_path": "<Slidev のプロジェクト>/node_modules/<テーマ>/references/many-99.yaml", "cwd": "<Slidev のプロジェクト>"}
        """
      Then 結果の `additionalContext` に、3000 バイトに収まる行までの検証の結果が記載される
      And 最後の行に、省略した違反の件数が記載され、記載された違反の件数との合計が 100 になる
