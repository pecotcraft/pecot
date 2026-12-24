---
pecot-visual: patch
---

レイアウトの仕様に YAML の誤りがあると、誤りのあるファイルと対処の方法をエラーで返す。
`slide_theme` は、存在しない `dir` を `dir-not-found` のエラーにする。結果の `lint` は削除する。
