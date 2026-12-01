# 着手のカード

- ボードの `pecot-status` が `Ready` の開いた Issue のうち、まだ割り振っていないものに、Issue ごとに決定のカードを 1 枚出す
  - 問いは `<owner/repo>#<Issue の番号> <Issue の題> の作業を始めますか` の形にする
- 次のどれかに当たる Issue は、割り振り済みとする。ブランチと PR は、その Issue のリポで調べる
  - `list_branches` で、名前が `/<Issue の番号>` で終わるブランチがある
  - `list_pull_requests` で、その Issue を閉じる開いた PR がある
  - `list_threads` で、その Issue の作業をしているスレッドがある
  - プロジェクトのチャット（`read_project_chat`）に、問いの `<owner/repo>#<Issue の番号>` が同じカードがある
- 利用者が Issue を名指しして作業を頼んだら、その発言を承認とし、[スレッドを立てる](thread.md)
