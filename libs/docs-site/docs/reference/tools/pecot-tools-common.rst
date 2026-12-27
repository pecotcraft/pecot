.. _iface-common-pecot-tools:

共通仕様
========

pecot-tools は、MCP サーバを提供するプラグインです。

MCP サーバは、許可リストで限定した `AWS CLI <https://docs.aws.amazon.com/cli/>`__ のコマンドを、`MCP <https://modelcontextprotocol.io/>`__ のツールとして提供します。MCP プロトコルリビジョン `2026-07-28 <https://modelcontextprotocol.io/specification/2026-07-28>`__ と `2025-11-25 <https://modelcontextprotocol.io/specification/2025-11-25>`__ をサポートしています。`stdio <https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio>`__ サーバとして、マシン上でローカルプロセスとして実行されます。

使用例
------

各ツールのページの使用例は、`tools/call <https://modelcontextprotocol.io/specification/2026-07-28/server/tools#calling-tools>`__ の要求の ``params`` のうち、``name`` と ``arguments`` だけを示します。2026-07-28 版の要求が必須とする ``_meta`` は省いています。

.. _iface-common-output-pecot-tools:

出力
----

ツールの実行に失敗した場合や、警告がある場合に、実行結果に含まれる項目です。

.. iface-common-output:: pecot-tools

ツールごとの項目とエラー名については、:doc:`ツール <pecot-tools-tools>` にある各ツールのページを参照してください。

.. iface-defs:: pecot-tools common
