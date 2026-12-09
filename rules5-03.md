# 案 3: 例を 1 段落の文で

## Rules

### Rule 1. --format csv を指定すると、一覧を CSV で書き出す

**Example 1. カンマと改行を含む値を、1 つのセルに書き出す**（テストレベル: e2e）: devcontainer の端末で mytool を使っている、流す先は手元、カンマと改行を含む値を持つ行があるとき、`mytool export --format csv > out.csv` を打つと、out.csv の 1 行目が `mytool list` と同じ列の見出しになる、カンマと改行を含む値が 1 つのセルに戻る。

### Rule 2. 形式の名前は csv か json に限る

**Example 2. xml を指定すると、書き出さずに止まる**（テストレベル: unit）: 行が 1 つ以上あるとき、export を形式 xml で呼び出すと、「csv か json を指定してください」で止まり、ファイルを書かない。

### Rule 3. --format を省くと、今までどおり JSON を書き出す

**Example 3. 変更前と同じ JSON を書き出す**（テストレベル: e2e）: devcontainer の端末で mytool を使っている、流す先は手元、変更前のブランチで書き出した JSON があるとき、`mytool export > out.json` を打つと、out.json が変更前の JSON と同じ内容になる。
