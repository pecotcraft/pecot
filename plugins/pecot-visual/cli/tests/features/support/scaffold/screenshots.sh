git init -q
mkdir -p screenshots
for number in $(seq 1 12); do cp "$sample_png" "screenshots/$number.png"; done
