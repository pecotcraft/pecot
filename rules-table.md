## Story

利用者は、`mytool list` の一覧を表計算ソフトで開きたい。`mytool export` は JSON しか書き出せないので、利用者は JSON を自分で CSV に変換している。

## Rules

### R1. --format csv を指定すると、一覧を CSV で書き出す

#### E1. カンマと改行を含む値を、1 つのセルに書き出す `@e2e`

| 手順 | 内容 |
|:--|:--|
| **Given** | 利用者が devcontainer の端末で mytool を使っている |
| **And** | 流す先は手元である |
| **And** | カンマと改行を含む値を持つ行がある |
| **When** | 利用者が `mytool export --format csv > out.csv` を打つ |
| **Then** | out.csv の 1 行目が `mytool list` と同じ列の見出しになる |
| **And** | カンマと改行を含む値が 1 つのセルに戻る |

### R2. 形式の名前は csv か json に限る

#### E2. xml を指定すると、書き出さずに止まる `@unit`

| 手順 | 内容 |
|:--|:--|
| **Given** | 行が 1 つ以上ある |
| **When** | export を形式 xml で呼び出す |
| **Then** | 「csv か json を指定してください」で止まり、ファイルを書かない |

### R3. --format を省くと、今までどおり JSON を書き出す

#### E3. 変更前と同じ JSON を書き出す `@e2e`

| 手順 | 内容 |
|:--|:--|
| **Given** | 利用者が devcontainer の端末で mytool を使っている |
| **And** | 流す先は手元である |
| **And** | 変更前のブランチで書き出した JSON がある |
| **When** | 利用者が `mytool export > out.json` を打つ |
| **Then** | out.json が変更前の JSON と同じ内容になる |

## Questions

### Q1. 列の見出しは、`mytool list` の表示と同じ名前にしますか

同じ名前にする。利用者が一覧と見比べるため。

### Q2. 列の順を、設定で変えられるようにしますか

変えない。利用者が 2 つの順を覚えることになるため。
