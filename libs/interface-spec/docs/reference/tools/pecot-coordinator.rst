pecot-coordinator
=================

pecot-coordinator は、claude.ai のプロジェクトの coordinator が、ボードの Issue を作業場所に割り振り、スレッドを起こすためのプラグインです。プラグイン名は ``pecot-c`` で、スキル ``/pecot-c:c-coordinate`` を持ちます。入れ方は :doc:`../../installation` にあります。

動作要件
--------

- claude.ai のプロジェクト
- pecot-w のプラグイン。スレッドが使う
- GitHub 公式の MCP のコネクタ ``GitHub-projects``
- 扱うリポに、pecot の action の雛形 ``pecot-github-ops.yml`` があること。pecot-workflow の MCP ツール ``workflow_install`` （``name: "github-ops"``）で置く

利用者が用意するもの
--------------------

``c-coordinate`` は、リポ・ボード・RC の作業場所を次の出どころから読みます。プロジェクト指示に値を書く必要はありません。

.. list-table::
   :header-rows: 1

   * - 値
     - 読む先
   * - リポ
     - claude.ai のプロジェクトにつないだリポ
   * - ボード
     - 各リポの既定のブランチの ``.pecot/config/projects/*.json`` のうち、``repositories`` にそのリポがあるもの
   * - RC の作業場所
     - 利用者の端末の一覧のうち、フォルダの名前がリポの名前と同じもの

利用者が用意するのは、次の 2 つです。

- 扱うリポを、claude.ai のプロジェクトの設定でプロジェクトにつなぐ
- 扱うリポの既定のブランチに、pecot-w の ``w-onboarding`` が作るボードの設定の JSON を入れる

プロジェクト指示は、利用者がそのプロジェクトでの方針と好みを書く場所です。スキルとプロジェクト指示が食い違うときは、プロジェクト指示が優先されます。
