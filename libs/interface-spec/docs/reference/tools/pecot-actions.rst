pecot-actions
=============

pecot-actions は、利用者のリポのワークフローが ``uses:`` で呼ぶ、pecot の GitHub Actions の action です。雛形は pecot-workflow の MCP ツール ``workflow_install`` で置き、置いた後の設定は ``workflow_doctor`` で確かめます。雛形ごとに要る secret と variable は、雛形の先頭のコメントにあります。

- :doc:`共通仕様 <pecot-actions-common>`
- :doc:`action 一覧 <pecot-actions-tools>`

.. toctree::
   :hidden:

   pecot-actions-common
   pecot-actions-tools

版の上げ方
----------

action のリリースのタグは ``pecot-actions/v<版>`` です。

- ``workflow_install`` は、雛形の ``uses:`` の行をタグの commit の SHA で固定し、末尾のコメントにタグを書く
- ``.github/dependabot.yml`` に ``github-actions`` の ecosystem があれば、Dependabot が SHA とコメントの版を一緒に上げる
- 雛形そのものの新しい版は、``workflow_install`` を ``force: true`` で呼んで取り込む。``workflow_doctor`` が ``outdated`` を返したときも同じ

github-ops の操作
-----------------

スキルが、公式の GitHub の MCP の ``actions_run_trigger`` で ``pecot-github-ops.yml`` を起動します。``operation`` で操作を選び、操作ごとの値を ``params`` に JSON で渡します。

.. list-table::
   :header-rows: 1

   * - operation
     - params
     - result
     - token
   * - ``link-branch``
     - ``issue``・``branch``・``base`` （省くと既定のブランチ）
     - ``issue``・``branch``・``base``・``sha``
     - ``GITHUB_TOKEN``
   * - ``stack-register``
     - ``pr``・``parent_pr``
     - ``change`` （``created``・``added``・``unchanged``）・``number``・``pull_requests``
     - ``GITHUB_TOKEN``
   * - ``project-fields``
     - ``project``・``changes`` （``create``・``rename``・``delete``・``set-options`` の並び）
     - ``project``・``applied``・``fields`` （欄と選択肢の ID）
     - App（Organization projects: write）
   * - ``project-view``
     - ``project``・``name``・``column``・``row``
     - ``created``・``number``・``url``
     - App（Organization projects: write）
   * - ``project-link``
     - ``project``・``repo`` （省くとこのリポ）
     - ``project``・``repo``・``status`` （``linked``・``already_linked``）
     - App（Organization projects: write・Contents: write）
   * - ``repo-settings``
     - なし
     - ``delete_branch_on_merge``・``default_branch``・``owner_type``
     - ``GITHUB_TOKEN``
   * - ``workflow-doctor``
     - ``project`` （省ける。ボードの番号）
     - ``secrets``・``variables`` （名前と ``complete``）・``workflows`` （置いた雛形の目印）・``trigger_label``・``auto_project``。``project`` を渡すと、``project_workflows`` （既定の自動化の ``name``・``enabled``）か、読めなかった理由の ``project_workflows_error``
     - App（Secrets: read・Variables: read。``project`` を渡すと Organization projects: write も）
   * - ``release-create``
     - ``tag``・``sha``・``body``・``name`` （省くとタグ）・``prerelease``
     - ``id``・``tag``・``url``
     - App（Contents: write）
   * - ``pr-attach``
     - ``pr``・``branch`` （``pecot-attach/<ID>``）
     - ``pr``・``files``・``deleted_branches``
     - fine-grained PAT と ``GITHUB_TOKEN``
   * - ``markdown-render``
     - ``branch`` （``pecot-render/<ID>``）
     - ``branch``・``sha``・``files`` （``markdown``・``html`` の組）・``deleted_branches``
     - ``GITHUB_TOKEN`` （Contents: write）

- 結果は、job のログの ``PECOT_RESULT {"operation","request_id","ok","result"}`` の 1 行に出ます。失敗したときは ``result`` の代わりに ``error`` （``kind``・``message``）が入り、job も失敗になります
- 呼び出し元は、``request_id`` に自分で決めた ID を渡し、実行の名前（``pecot github-ops <operation> <request_id>``）で自分の実行を探します
- ボードは、リポと同じ組織のものだけを扱います
- ``pr-attach`` は、一時ブランチ ``pecot-attach/<ID>`` の画像を PR の本文に載せ、ブランチを消します。``GITHUB_TOKEN`` と App の token では画像を上げられないので、secret ``PECOT_ATTACH_TOKEN`` に fine-grained PAT を置きます
- ``markdown-render`` は、一時ブランチ ``pecot-render/<ID>`` の直下の ``.md`` を GitHub の描画で HTML にし、``<名前>.html`` を足した commit を同じブランチに積みます
- 24 時間より古い ``pecot-attach/*``・``pecot-render/*`` は、次の ``pr-attach`` か ``markdown-render`` が消します
