#!/bin/sh
set -eu
cd "$(dirname "$0")"

# Pages publishes the entire output directory. Reject unexpected files.
mkdir -p dist
for file in dist/* dist/.[!.]* dist/..?*; do
    if [ ! -e "$file" ] && [ ! -L "$file" ]; then continue; fi
    case "$file" in
        dist/index.html|dist/radio-capture.js|dist/_headers) [ -f "$file" ] && [ ! -L "$file" ] && continue ;;
    esac
    echo "Unexpected Pages output: $file" >&2
    exit 1
done
cp index.html radio-capture.js _headers dist/
