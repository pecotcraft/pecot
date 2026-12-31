---
pecot-workflow: patch
---

`app_create` は、GitHub への変更の要求の間隔を 1 秒以上にする。
要求の間に待機するので、`app_create` の時間は鍵の登録先 1 件につき最大 2 秒長くなる。
