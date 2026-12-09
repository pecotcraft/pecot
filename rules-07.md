# 案 7: 例を引用のカードで

## Rules

### R1. --format csv を指定すると、一覧を CSV で書き出す

> **E1. カンマと改行を含む値を、1 つのセルに書き出す**（テスト: e2e）
>
> 前提: devcontainer の端末で mytool を使っている、流す先は手元、カンマと改行を含む値を持つ行がある
>
> 操作: `mytool export --format csv > out.csv` を打つ
>
> 結果: out.csv の 1 行目が `mytool list` と同じ列の見出しになる、カンマと改行を含む値が 1 つのセルに戻る

### R2. 形式の名前は csv か json に限る

> **E2. xml を指定すると、書き出さずに止まる**（テスト: unit）
>
> 前提: 行が 1 つ以上ある
>
> 操作: export を形式 xml で呼び出す
>
> 結果: 「csv か json を指定してください」で止まり、ファイルを書かない

### R3. --format を省くと、今までどおり JSON を書き出す

> **E3. 変更前と同じ JSON を書き出す**（テスト: e2e）
>
> 前提: devcontainer の端末で mytool を使っている、流す先は手元、変更前のブランチで書き出した JSON がある
>
> 操作: `mytool export > out.json` を打つ
>
> 結果: out.json が変更前の JSON と同じ内容になる
