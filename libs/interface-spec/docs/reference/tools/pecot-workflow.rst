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

許可の設定
----------

許可リストに書くツール名は、Claude Code では ``mcp__plugin_pecot-w_pecot-workflow__<ツール名>``、GitHub Copilot CLI では ``pecot-workflow-<ツール名>`` です。

w-pr は、CI 待ちとマージの待ち受けが終わるたびに、自分を呼び直して続けます。Claude Code の既定の権限では、呼び直しのたびにスキルを使うかの確認が出ます。出さないようにするには、``.claude/settings.json`` の ``permissions.allow`` に ``Skill(pecot-w:w-pr)`` と ``Skill(pecot-w:w-pr *)`` を書きます。

hooks とエージェントは、Claude Code と GitHub Copilot CLI でだけ動きます。ブラウザを使う MCP サーバ ``pecot-workflow-playwright`` は、端末の Google Chrome を使います。Chrome が無い端末は :doc:`../../troubleshooting` を見てください。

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

フックの設定
------------

フックごとの有効・無効は、``.pecot/config/hooks-config.json`` で決めます。``.pecot`` を初めて作るときに、``hooks-config.json.sample`` を写して置きます。値が ``true`` なら動き、``false`` なら動きません。キーが無いときは既定の値で動きます。

.. list-table::
   :header-rows: 1

   * - キー
     - 内容
     - 既定
   * - ``claude-bash-guards``
     - Bash のコマンドを実行する前に、下の 6 つのガードを順に動かす
     - ``true``
   * - ``gh-pr-create-check``
     - ``gh pr create`` を止め、``pr_check`` に通してから公式の MCP の ``create_pull_request`` で作るよう案内する
     - ``true``
   * - ``gh-issue-create-check``
     - ``gh issue create`` を止め、``issue_check`` に通してから公式の MCP の ``issue_write`` で作るよう案内する
     - ``true``
   * - ``gh-stack-check``
     - gh stack を止め、``pr_check``・``pr_restack`` と github-ops の ``stack-register`` を案内する
     - ``true``
   * - ``git-no-verify-check``
     - ``--no-verify`` など、git のフックを飛ばす形を止める
     - ``false``
   * - ``git-worktree-branch-check``
     - ``wt*`` のブランチへの直接の commit・push を止める
     - ``true``
   * - ``reviewer-clone-allow``
     - w-plan-reviewer の決まった形の ``git clone`` を、確認なしで許す
     - ``true``
   * - ``session-start-common``
     - セッションの開始で、``.pecot`` の準備と下の処理を動かす
     - ``true``
   * - ``session-title``
     - Claude Code のセッションの名前を、作業中の Issue の番号と題にする
     - ``true``
   * - ``git-sync``
     - セッションの開始で、未コミットの変更が無ければ ``git pull`` する
     - ``false``
   * - ``worktree-setup``
     - Claude Code が作る worktree で、最初のセッションの開始に ``worktree-config.json`` の ``setup_command`` を流す
     - ``true``
   * - ``tmp-path-warner``
     - Bash のコマンドの ``/tmp/<X>`` を見つけ、``.pecot/work/<タスクID>/<X>`` に置き換えるよう促す
     - ``true``

Claude Code が作る worktree（``claude --worktree``）には ``hooks-config.json`` がありません。最初のセッションから同じ設定で動かすには、リポのルートの ``.worktreeinclude`` に ``.pecot/config/hooks-config.json`` の行を書きます。
