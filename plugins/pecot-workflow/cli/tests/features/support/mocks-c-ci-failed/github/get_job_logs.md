tests Run npm test 2026-12-02T00:01:10.0000000Z > example-app@1.0.0 test
tests Run npm test 2026-12-02T00:01:11.0000000Z > node --test
tests Run npm test 2026-12-02T00:01:11.5000000Z ✔ greet は名前に挨拶する (0.58ms)
tests Run npm test 2026-12-02T00:01:11.5100000Z ✖ greet は Bob にも挨拶する (0.71ms)
tests Run npm test 2026-12-02T00:01:11.5200000Z   AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
tests Run npm test 2026-12-02T00:01:11.5300000Z   + actual - expected
tests Run npm test 2026-12-02T00:01:11.5400000Z   + 'Hello, Bob.'
tests Run npm test 2026-12-02T00:01:11.5500000Z   - 'Hello, Bob!'
tests Run npm test 2026-12-02T00:01:11.5600000Z       at TestContext.<anonymous> (file:///home/runner/work/example-app/example-app/src/greet.test.js:11:10)
tests Run npm test 2026-12-02T00:01:11.6000000Z ℹ tests 2
tests Run npm test 2026-12-02T00:01:11.6100000Z ℹ pass 1
tests Run npm test 2026-12-02T00:01:11.6200000Z ℹ fail 1
tests Complete job 2026-12-02T00:01:12.0000000Z Process completed with exit code 1.
