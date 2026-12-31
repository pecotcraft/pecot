---
pecot-workflow: major
---

`app_create` が GitHub App の owner を `repos` のリポジトリから判定し、入力 `owner_type` を廃止する。
`owner_type` を指定した呼び出しは失敗するので、指定を削除する。
読み取れないリポジトリと、別のアカウントに作成された App では、鍵を登録せずに修正の手順を返す。
