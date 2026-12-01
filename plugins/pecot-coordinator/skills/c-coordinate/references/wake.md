# 起きたときの手順

巡回の通知が届いたときと、利用者が書き込んだときに、次の 1〜6 を順に行う。もう出したかどうかは、プロジェクトのチャットで判断する。

1. [リポとボード](board.md) を決め、ボードごとに `projects_list`（`list_project_items`）で 1 回読む。開いた Issue のうち、`Ready` の Issue と、`Active` で `Needs Attention` の Issue を集める
2. `read_project_chat` を新しい順に読む。1 で集めた Issue のうち一番古いものの作成時刻より前の投稿まで、cursor で続きを読む
3. 開いた PR を `list_pull_requests`（`state: open`）で集め、[止まったスレッドと PR](stalled.md) のとおり `dirty` の PR を直させる
4. [計画の承認](plan-approval.md) を投稿する
5. [着手のカード](start-card.md) を出す
6. [止まったスレッドと PR](stalled.md) のとおり、止まったスレッドを再開させる

利用者が書き込んだときは、1 の後に [準備の確認](setup.md) を行い、直す必要のあるものを返事の中で伝えてから、2〜6 を行う。
