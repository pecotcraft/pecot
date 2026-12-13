#!/usr/bin/env bash
# common.sh の後に source する。レビューのワークフローと同じく PR #14 の head を checkout した状態にし、diff のファイルを置く

git switch -q -c example-user/review-14
mkdir -p docs
cat > docs/greet.md <<'EOF'
`example-app greet Alice` は `Hello, Alice!` と表示します。
EOF
git add --all
git commit -q -m 'docs: greet の出力の例を足す'
git push -q -u origin example-user/review-14
mkdir -p .pecot/work/review
cat > .pecot/work/review/pr-14.diff <<'EOF'
diff --git a/docs/greet.md b/docs/greet.md
new file mode 100644
index 0000000..1111111
--- /dev/null
+++ b/docs/greet.md
@@ -0,0 +1,1 @@
+`example-app greet Alice` は `Hello, Alice!` と表示します。
EOF
