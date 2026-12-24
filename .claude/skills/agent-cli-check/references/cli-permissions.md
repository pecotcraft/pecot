# 子の CLI の権限と環境

Step 3 で子の CLI を起動する前に読む。

## 権限

- `-p` は、承認が要る呼び出しを止まらずに拒否する。拒否は stream-json の `permission_denied` に出る
- 要るツールは、`--allowedTools` か `--permission-mode` で許可する
- `--permission-mode auto` では、`--allowedTools` に書いた素の `Bash` が捨てられる

## --bare

`--bare` は、フックを動かさず、OAuth のログインも読まない。フックとスキルの確認は、`--bare` を付けずに行う。

## claude plugin eval

`claude plugin eval` で Bash を許すと、OS のサンドボックス（bubblewrap・socat）が要る。
