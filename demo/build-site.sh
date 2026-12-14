#!/bin/sh
# Writes demo/dist: the club app's static/ pages with demo/shim.js in front (demo/build-site.mjs). kitshn deploy runs it
# (the `build` of the `clubdemo` app); run it yourself before `kitshn try --app clubdemo`.
set -eu
cd "$(dirname "$0")/.."
node demo/build-site.mjs
