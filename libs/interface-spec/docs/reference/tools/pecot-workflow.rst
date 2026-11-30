pecot-workflow
==============

pecot-workflow は、Issue・PR・リリースの運用を管理するためのプラグインです。プラグイン名は ``pecot-w`` です。
GitHub Projects のボードと連携し、Issue の起票から実装・PR・リリースまでの流れを、Claude Code と GitHub Copilot CLI のスキルで進めます。
複数のリポジトリを 1 つのボードで管理し、git worktree を使った並行開発に対応します。

- :doc:`共通仕様 <pecot-workflow-common>`
- :doc:`ツール一覧 <pecot-workflow-tools>`
- :doc:`リソース一覧 <pecot-workflow-resources>`

.. toctree::
   :hidden:

   pecot-workflow-common
   pecot-workflow-tools
   pecot-workflow-resources

動作要件
--------

- Claude Code 2.1.141 以上、または GitHub Copilot CLI 1.0.106 以上
- `gh CLI <https://cli.github.com/>`__ — w-pr が CI の待ち受けと画像の添付に使う
- Node.js 24 系は 24.22.1 以上、26 系は 26.12.1 以上と、同梱の ``npx`` — MCP のサーバの起動に使う

入れ方は :doc:`../../installation` にあります。

設定
----

.. list-table::
   :header-rows: 1

   * - 環境変数
     - 内容
   * - ``CONTEXT7_API_KEY``
     - Claude Code が ``context7`` に ``Authorization: Bearer`` で渡す Context7 の API キーです。Claude Code を起動する環境に置きます。キーが無いときはキー無しでつながりますが、接続元の IP ごとの小さい上限で止まります。GitHub Copilot CLI は読まず、つなぐときに Context7 へのサインインを求めます
   * - ``XDG_DATA_HOME``
     - プラグインを入れずにサーバを起動したとき、データを ``$XDG_DATA_HOME/pecot/pecot-workflow`` に置きます（未設定か絶対パスでなければ ``~/.local/share/pecot/pecot-workflow``）。プラグインとして入れたときは、クライアントのデータ置き場を使います

