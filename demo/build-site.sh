#!/bin/sh
# Writes demo/dist: the demo pages plus the club's stylesheet and icons, so the demo looks like the app without a copy
# in demo/. kitshn deploy runs it (the `build` of the `demo` app); run it yourself before `kitshn try --app demo`.
set -eu
cd "$(dirname "$0")/.."
rm -rf demo/dist
mkdir -p demo/dist/static
cp -R demo/site/. demo/dist/
cp -R static/css static/favicon demo/dist/static/
