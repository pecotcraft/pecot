.. _iface-common-pecot-workflow:

共通仕様
========

pecot-workflow のすべてのツールに共通する引数・使用例・出力と、プラグイン全体の要件を掲載しています。

コネクターは、`MCP <https://modelcontextprotocol.io/>`__ のプロトコルリビジョン `2026-07-28 <https://modelcontextprotocol.io/specification/2026-07-28>`__ と `2025-11-25 <https://modelcontextprotocol.io/specification/2025-11-25>`__ に対応しています。利用者のコンピューターで起動し、Claude Code と `stdio <https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio>`__ で通信します。

引数
----

どのツールも、各ツールのページの引数に加えて、引数 ``repo`` を受けます。``owner/repo`` の形で、対象のリポジトリを渡します。省いたときの扱いは、各ツールのページの説明にあります。

使用例
------

各ツールのページの使用例は、`tools/call <https://modelcontextprotocol.io/specification/2026-07-28/server/tools#calling-tools>`__ の要求の ``params`` のうち、``name`` と ``arguments`` だけを示します。2026-07-28 版の要求が必須とする ``_meta`` は省いています。

.. _iface-common-output-pecot-workflow:

出力
----

ツールの実行に失敗した場合や、警告がある場合に、実行結果に含まれる項目です。

.. iface-common-output:: pecot-workflow

ツールごとの項目とエラー名については、:doc:`ツール <pecot-workflow-tools>` にある各ツールのページを参照してください。

.. iface-defs:: pecot-workflow common
