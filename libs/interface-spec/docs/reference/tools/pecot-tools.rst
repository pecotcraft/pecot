pecot-tools
===========

pecot-tools は、許可リストで限定した AWS CLI のコマンドを、MCP ツールとして提供するプラグインです。プラグイン名は ``pecot-t`` です。

- :doc:`共通仕様 <pecot-tools-common>`
- :doc:`ツール一覧 <pecot-tools-tools>`

.. toctree::
   :hidden:

   pecot-tools-common
   pecot-tools-tools

動作要件
--------

- Claude Code 2.1.141 以上、または GitHub Copilot CLI 1.0.97 以上
- Node.js 24 系は 24.22.1 以上、26 系は 26.12.1 以上と、同梱の ``npx``
- npm の registry（``registry.npmjs.org``）に届くこと
- awscli v2（2.22 以上）が PATH にあること。それより古いと ``awscli-missing`` で断る

入れ方は :doc:`../../installation` にあります。

許可の設定
----------

許可リストに書くツール名は、Claude Code では ``mcp__plugin_pecot-t_pecot-tools__<ツール名>``、GitHub Copilot CLI では ``pecot-tools-<ツール名>`` です。
