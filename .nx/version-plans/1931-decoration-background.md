---
pecot-visual: patch
---

CSS の `::before` と `::after` の背景に指定した画像を、`slide_convert` が PPTX に含める。
箇条書きの項目の先頭に装飾を文字と並べると、PPTX では折り返した行の左端が、装飾の下でなく 1 行目の文字の位置にそろう。
文字と同じ行に並ぶ装飾など、PPTX に表示できない装飾は変換の結果の `errors` で位置と理由を返す。
