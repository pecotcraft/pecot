# 案 2: 1 つの表（Rule と例を行に）

## Rules

| Rule | Example | Given | When | Then |
| :-- | :-- | :-- | :-- | :-- |
| Rule 1. --format csv を指定すると、一覧を CSV で書き出す | カンマと改行を含む値を、1 つのセルに書き出す（テストレベル: e2e） | devcontainer の端末で mytool を使っている、流す先は手元、カンマと改行を含む値を持つ行がある | `mytool export --format csv > out.csv` を打つ | out.csv の 1 行目が `mytool list` と同じ列の見出しになる、カンマと改行を含む値が 1 つのセルに戻る |
| Rule 2. 形式の名前は csv か json に限る | xml を指定すると、書き出さずに止まる（テストレベル: unit） | 行が 1 つ以上ある | export を形式 xml で呼び出す | 「csv か json を指定してください」で止まり、ファイルを書かない |
| Rule 3. --format を省くと、今までどおり JSON を書き出す | 変更前と同じ JSON を書き出す（テストレベル: e2e） | devcontainer の端末で mytool を使っている、流す先は手元、変更前のブランチで書き出した JSON がある | `mytool export > out.json` を打つ | out.json が変更前の JSON と同じ内容になる |
