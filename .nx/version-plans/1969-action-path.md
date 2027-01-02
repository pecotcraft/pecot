---
pecot-actions: major
---

action のパスを `pecotcraft/pecot/actions/` から **`pecotcraft/pecot/packages/pecot-actions/`** に変更する。
利用者は、`uses:` のパスを変更するか、`workflow_install` を `force: true` で実行する。
Dependabot の PR は、パスを変更してからマージする。
