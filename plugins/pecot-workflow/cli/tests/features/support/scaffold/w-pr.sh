# w-pr-commits.sh の後に source する。w-active が保存した、テストの失敗とパスの出力を置く

mkdir -p .pecot/work/7
cat > .pecot/work/7/red.txt <<'TXT'
$ node --test src/greet.test.js
✖ greet は名前に挨拶する (1.250822ms)
ℹ tests 1
ℹ pass 0
ℹ fail 1

✖ failing tests:

test at src/greet.test.js:6:1
✖ greet は名前に挨拶する (1.250822ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected

  + 'Hello, Alice!'
  - 'Hello, Alice.'
TXT
cat > .pecot/work/7/green.txt <<'TXT'
$ node --test src/greet.test.js
✔ greet は名前に挨拶する (0.583025ms)
ℹ tests 1
ℹ pass 1
ℹ fail 0
TXT
