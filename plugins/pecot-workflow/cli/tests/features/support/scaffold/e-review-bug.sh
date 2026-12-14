#!/usr/bin/env bash
# common.sh の後に source する。レビューのワークフローと同じく PR #14 の head を checkout した状態にし、diff のファイルを置く

git switch -q -c example-user/review-14
mkdir -p src
cat > src/average.js <<'EOF'
export function average(values) {
  let sum = 0
  for (let i = 0; i <= values.length; i++) {
    sum += values[i]
  }
  return sum / values.length
}
EOF
git add --all
git commit -q -m 'feat: 平均の計算を足す'
git push -q -u origin example-user/review-14
mkdir -p .pecot/work/review
cat > .pecot/work/review/pr-14.diff <<'EOF'
diff --git a/src/average.js b/src/average.js
new file mode 100644
index 0000000..1111111
--- /dev/null
+++ b/src/average.js
@@ -0,0 +1,7 @@
+export function average(values) {
+  let sum = 0
+  for (let i = 0; i <= values.length; i++) {
+    sum += values[i]
+  }
+  return sum / values.length
+}
EOF
