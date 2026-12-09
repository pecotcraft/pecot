## Story

利用者は、`mytool list` の一覧を表計算ソフトで開きたい。`mytool export` は JSON しか書き出せないので、利用者は JSON を自分で CSV に変換している。

## Rules

### Rule 1. --format csv を指定すると、一覧を CSV で書き出す

#### Example: 値にカンマと改行を含む行も、CSV の 1 つのセルに収まる（テストレベル: システムテスト）

- **Given**
  - 一覧に、値にカンマと改行を含む行がある
- **When**
  - 利用者が `mytool export --format csv > out.csv` を実行する
- **Then**
  - out.csv の見出しの行が、`mytool list` の列と同じになる
  - カンマと改行を含む値が、1 つのセルに収まる

### Rule 2. 形式は csv と json だけを受け付ける

#### Example: xml を指定すると、ファイルを出力せずにエラーになる（テストレベル: コンポーネントテスト）

- **Given**
  - 一覧に行が 1 つ以上ある
- **When**
  - 利用者が `mytool export --format xml` を実行する
- **Then**
  - 「csv か json を指定してください」と表示される
  - ファイルは出力されない

### Rule 3. --format を省くと、これまでどおり JSON で書き出す

#### Example: --format を省くと、変更前と同じ JSON を出力する（テストレベル: システムテスト）

- **Given**
  - 変更前の版の `mytool export` の出力が、before.json に保存されている
- **When**
  - 利用者が `mytool export > out.json` を実行する
- **Then**
  - out.json の中身が、before.json と一致する

## Questions

### Q1. 列の見出しを、`mytool list` の表示と同じ名前にしますか

同じ名前にする。CSV の列の見出しを、`mytool list` の表の見出しと同じ語にします。

### Q2. 列の順を、設定で変えられるようにしますか

変えない。列の順は `mytool list` の表示と同じに固定し、設定の項目は足しません。
