# 案 10: 日本語のキーワードの Gherkin（ファイルにそのまま写す）

## Rules

### Rule 1. --format csv を指定すると、一覧を CSV で書き出す

```gherkin
シナリオ: Example 1. カンマと改行を含む値を、1 つのセルに書き出す
  前提 devcontainer の端末で mytool を使っている
  かつ 流す先は手元
  かつ カンマと改行を含む値を持つ行がある
  もし mytool export --format csv > out.csv を打つ
  ならば out.csv の 1 行目が mytool list と同じ列の見出しになる
  かつ カンマと改行を含む値が 1 つのセルに戻る
```

テストレベル: e2e

### Rule 2. 形式の名前は csv か json に限る

```gherkin
シナリオ: Example 2. xml を指定すると、書き出さずに止まる
  前提 行が 1 つ以上ある
  もし export を形式 xml で呼び出す
  ならば 「csv か json を指定してください」で止まり、ファイルを書かない
```

テストレベル: unit

### Rule 3. --format を省くと、今までどおり JSON を書き出す

```gherkin
シナリオ: Example 3. 変更前と同じ JSON を書き出す
  前提 devcontainer の端末で mytool を使っている
  かつ 流す先は手元
  かつ 変更前のブランチで書き出した JSON がある
  もし mytool export > out.json を打つ
  ならば out.json が変更前の JSON と同じ内容になる
```

テストレベル: e2e
