---
pecot-workflow: patch
workflow-core: patch
pecot-actions: patch
---

テンプレートの検証が、コードブロックを GitHub と同じ形で見つけるようにした。
4 個以上の空白かタブで字下げした ```` ``` ```` の行を、フェンスの開きや閉じとして読まない。
引用の中のフェンス、インデントのコードブロック、改行が CRLF の本文のフェンスも、中身を検証しない。
PR の本文の `Closes #N` も、同じ範囲をコードとして除いて探す。
リストの項目や引用が終わって閉じたフェンスは、閉じのフェンスが無いので `code fence is not closed` になる。
