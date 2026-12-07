#!/bin/sh
# Copy shared modules and results into the static site. Run from anywhere.
set -e
cd "$(dirname "$0")"
mkdir -p js data
cp ../src/*.js js/
cp ../results/summary.json data/
cp ../results/langs.txt data/
echo "synced: $(ls ../src/*.js | wc -l) modules, summary.json ($(wc -c < data/summary.json) bytes), langs.txt ($(wc -l < data/langs.txt) langs)"
