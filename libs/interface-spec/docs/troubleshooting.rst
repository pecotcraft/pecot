トラブルシューティング
======================

MCP サーバにつながらないとき
----------------------------

Claude Code は、プラグインの stdio のサーバの起動の失敗を 15 分覚えます。その間に始めたセッションは、15 分が過ぎても、そのセッションの中では試し直しません。症状は、``Skipping connection (recent failure cached`` で始まる文言です。

直し方は、次のどちらかです。

- ``/mcp`` でサーバを選んで Reconnect する
- 15 分たってから新しいセッションを始める

npm のパッケージで登録したサーバが ``EBADDEVENGINES`` で止まるときは、``args`` に ``--prefix=/`` がありません。登録の例は :doc:`installation` にあります。

Chrome が無い端末
-----------------

pecot-workflow と pecot-visual は、ブラウザ操作用に Playwright の MCP サーバを登録します。ブラウザは、端末に入っている Google Chrome を使います。Chrome が無い端末では、次のコマンドで入れます。

.. code-block:: bash

   npx -y playwright@1.64.1 install chrome

このコマンドは、Linux では sudo が要ります。使えるのは、Ubuntu・Debian の x86_64 だけです。

それ以外の端末（arm64 の Linux など）では、環境変数 ``PLAYWRIGHT_MCP_BROWSER=chromium`` を設定してから、次のコマンドで Chromium を取得します。Playwright の MCP サーバは、この環境変数でブラウザを選びます。

.. code-block:: bash

   npx -y @playwright/mcp@0.0.83 install-browser chromium
