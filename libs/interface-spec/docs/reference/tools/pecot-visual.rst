pecot-visual
============

pecot-visual は、スライド・図・作業エビデンスを作成するためのプラグインです。プラグイン名は ``pecot-v`` です。

- :doc:`共通仕様 <pecot-visual-common>`
- :doc:`ツール一覧 <pecot-visual-tools>`

.. toctree::
   :hidden:

   pecot-visual-common
   pecot-visual-tools

動作要件
--------

- Claude Code 2.1.141 以上、または GitHub Copilot CLI 1.0.97 以上
- Node.js 24 系は 24.22.1 以上、26 系は 26.12.1 以上と、同梱の ``npx``。下限より古い Node では MCP のサーバが起動せず、Write・Edit のたびに編集の後の確認のフックが失敗を出す
- npm の registry（``registry.npmjs.org``）に届くこと
- 初回の起動で、依存（約 1 GB）をクライアントが MCP に渡すデータ置き場へ取得する
- PPTX 変換・PNG 出力に使う Chromium は、``runtime_setup`` のツールで取得する。未取得のまま呼ぶと ``runtime_setup`` の案内が返る

入れ方は :doc:`../../installation` にあります。

許可の設定
----------

許可リストに書くツール名は、Claude Code では ``mcp__plugin_pecot-v_pecot-visual__<ツール名>``、GitHub Copilot CLI では ``pecot-visual-<ツール名>`` です。

編集の後の確認（``file_lint``・``file_validate``・``file_brief``）は、Claude Code のフックが Write・Edit のたびに呼びます。GitHub Copilot CLI のフックは MCP のツールを呼べないので、Copilot CLI ではこの確認は動きません。ブラウザを使う MCP サーバ ``pecot-visual-playwright`` は、端末の Google Chrome を使います。Chrome が無い端末は :doc:`../../troubleshooting` を見てください。

設定
----

.. list-table::
   :header-rows: 1

   * - 環境変数
     - 内容
   * - ``PECOTV_AUTO_INSTALL_BROWSER``
     - ``1`` にすると、Chromium が未取得のときに ``runtime_setup`` の案内を返す代わりに、その場で取得します
   * - ``PECOTV_WSL_MOUNT_ROOT``
     - ``/etc/wsl.conf`` の ``[automount] root`` を既定から変えているときに、その値を設定します。ツールのパスの引数に渡した Windows 形式のパスを、WSL の中のパスへ変換するのに使います
   * - ``NODE_EXTRA_CA_CERTS``
     - 通信を復号するプロキシの配下で、プロキシの CA 証明書を PEM ファイルのパスで渡します。対象は Node のプロセス（npm・pnpm・Playwright の取得）です。テーマを git の URL から取るときは、git 自身の CA の設定が使われます
