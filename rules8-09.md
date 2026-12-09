# 案 9: Example Mapping のカードのように、例を 1 行で

## Rules

### Rule 1. --format csv を指定すると、一覧を CSV で書き出す

- **Example**（テストレベル: e2e）: カンマと改行を含む値を持つ行があるとき、`mytool export --format csv > out.csv` を打つ → out.csv の 1 行目が `mytool list` と同じ列の見出しになる、カンマと改行を含む値が 1 つのセルに戻る

### Rule 2. 形式の名前は csv か json に限る

- **Example**（テストレベル: unit）: 行が 1 つ以上あるとき、export を形式 xml で呼び出す → 「csv か json を指定してください」で止まり、ファイルを書かない

### Rule 3. --format を省くと、今までどおり JSON を書き出す

- **Example**（テストレベル: e2e）: 変更前のブランチで書き出した JSON があるとき、`mytool export > out.json` を打つ → out.json が変更前の JSON と同じ内容になる
