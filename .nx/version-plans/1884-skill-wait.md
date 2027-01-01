---
pecot-workflow: patch
---

w-active・w-pr・w-backlog・w-breakdown は、GitHub Actions の実行の完了を待つ間、30 秒以上の間隔で状態を読み取る。
実行がレート制限で停止すると、起動し直さずに、再実行できる時刻を報告する。
w-pr は、添付が停止した画像の参照を PR の本文から削除せず、再開を依頼されると残りの画像だけを添付する。
