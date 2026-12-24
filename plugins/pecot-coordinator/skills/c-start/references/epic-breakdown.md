# Epic の分解のスレッド

Step 5 で、利用者が名指しした Issue が Epic のときに読む。

利用者が名指しした Epic ごとに、新しいスレッドを立て、次の順に作業するよう指示する。スレッドの題には Epic の `<owner/repo>#<番号>` を含める。

1. `/pecot-w:w-breakdown` で Epic を分解する
2. w-breakdown の案内に利用者が PR を作成すると答えたら、`/pecot-w:w-pr` で分解の PR を作成する
3. 分解の PR のマージの後に、同じスレッドで `/pecot-w:w-issueize` を実行し、各フェーズを Issue としてボードに登録する

w-breakdown が集約リポジトリで分解の成果物を作成できるよう、スレッドのセッションへつなぐリポは `aggregation_repo` のリポにする。`aggregation_repo` が null なら Epic のリポにする。

同じ Epic の分解のスレッドが重ならないよう、スレッドを立てる前に、分解のスレッドを探す。`list_threads` で状態が `done` でないスレッドのうち、題に Epic の `<owner/repo>#<番号>` を含むものを `read_thread` で読む。最初の指示に `/pecot-w:w-breakdown` とその Epic があるスレッドには、新しいスレッドを立てずに、利用者の発言を添えて送る。
