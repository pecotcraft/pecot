:notoc: true

pecot-coordinator
=================

pecot-coordinator は、claude.ai のプロジェクトの coordinator が、ボードの Issue を作業場所に割り振り、スレッドを起こすためのプラグインです。プラグイン名は ``pecot-c`` で、スキル ``/pecot-c:c-coordinate`` を持ちます。

動作要件は次のとおりです。入れ方は :doc:`../../installation` にあります。

- claude.ai のプロジェクト
- pecot-w のプラグイン。スレッドが使う
- GitHub 公式の MCP のコネクタ ``GitHub-projects``
- 扱うリポに、pecot の action の雛形 ``pecot-github-ops.yml`` があること。pecot-workflow の MCP ツール ``workflow_install`` （``name: "github-ops"``）で置く
