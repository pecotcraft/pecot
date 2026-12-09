## Rules

### Rule 1. --format csv を指定すると、一覧を CSV で書き出す

#### Example: 値にカンマと改行を含む行も、CSV の 1 つのセルに収まる（テストレベル: e2e）

- **Given**
  - 一覧に、値にカンマと改行を含む行がある
- **When**
  - 利用者が `mytool export --format csv > out.csv` を実行する
- **Then**
  - out.csv の見出しの行が、`mytool list` の列と同じになる
  - カンマと改行を含む値が、1 つのセルに収まる

### Rule 2. 形式は csv と json だけを受け付ける

#### Example: xml を指定すると、ファイルを出力せずにエラーになる（テストレベル: unit）

- **Given**
  - 一覧に行が 1 つ以上ある
- **When**
  - 利用者が `mytool export --format xml` を実行する
- **Then**
  - 「csv か json を指定してください」と表示される
  - ファイルは出力されない

### Rule 3. --format を省くと、これまでどおり JSON で書き出す

#### Example: --format を省くと、変更前と同じ JSON を出力する（テストレベル: e2e）

- **Given**
  - 変更前の版の `mytool export` の出力が、before.json に保存されている
- **When**
  - 利用者が `mytool export > out.json` を実行する
- **Then**
  - out.json の中身が、before.json と一致する
