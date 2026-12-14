#!/usr/bin/env bash
# common.sh の後に source する。レビューのワークフローと同じく PR #14 の head を checkout した状態にし、diff のファイルを置く

git switch -q -c example-user/review-14
mkdir -p docs
cat > docs/usage.md <<'EOF'
# example-app の使い方

`example-app greet <name>` は、名前に挨拶します。

```
$ example-app greet Alice
Hello, Alice!
```
EOF
git add --all
git commit -q -m 'docs: 使い方の文書を足す'
git push -q -u origin example-user/review-14
mkdir -p .pecot/work/review
cat > .pecot/work/review/pr-14.diff <<'EOF'
diff --git a/docs/usage.md b/docs/usage.md
new file mode 100644
index 0000000..1111111
--- /dev/null
+++ b/docs/usage.md
@@ -0,0 +1,8 @@
+# example-app の使い方
+
+`example-app greet <name>` は、名前に挨拶します。
+
+```
+$ example-app greet Alice
+Hello, Alice!
+```
EOF
