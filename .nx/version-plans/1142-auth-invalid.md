---
pecot-tools: minor
---

失敗の種別に `auth-invalid` を追加した。AWS が認証情報を受け付けないときの失敗（`InvalidClientTokenId`・`UnrecognizedClientException`・`InvalidAccessKeyId`・`AuthFailure`）を、この種別で返す。
案内は、アクセスキー・プロファイル・リージョンの確認を推奨し、`aws_sso_login` は SSO のプロファイルのときだけ推奨する。
これまで `InvalidClientTokenId` は `auth-expired` として返し、ほかの 3 つは `other` として返していた。
