#!/usr/bin/env bash
# Downloads the MediaPipe Holistic runtime and model files (Apache-2.0) into docs/vendor/holistic.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p docs/vendor && cd docs/vendor
rm -rf holistic package
npm pack @mediapipe/holistic@0.5.1675471629 --silent >/dev/null
tar xzf mediapipe-holistic-*.tgz && mv package holistic && rm -f mediapipe-holistic-*.tgz
chmod -R u+rw holistic
echo "vendor ready: $(du -sh holistic | cut -f1)"
