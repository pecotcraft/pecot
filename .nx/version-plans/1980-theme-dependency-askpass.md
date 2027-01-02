---
pecot-visual: patch
---

Slidev のテーマの依存の取得で、askpass のプログラムを起動しない。
依存の認証に失敗したら、git の認証情報の設定を案内する。
askpass だけで認証をしている環境では、`gh auth setup-git` か、`ssh-add` での鍵の登録が必要になる。
