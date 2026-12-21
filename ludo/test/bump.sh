#!/bin/sh
# Bump the cache version of every ludo file: sh ludo/test/bump.sh 7
V=$1; D=$(dirname "$0")/..
sed -i -E "s/(style\.css|app\.js)(\?v=[0-9]+)?/\1?v=$V/g" "$D/index.html"
sed -i -E "s#from '\./([a-z0-9]+)\.js(\?v=[0-9]+)?'#from './\1.js?v=$V'#g" "$D"/src/*.js
sed -i -E "s/\?v=[0-9]+/?v=$V/g" "$D/admin/index.html" "$D/admin/admin.js" "$D/admin/i18n.js" "$D/src/cloud.js"
sed -i -E "s#(lang/[a-z]+\.js)\?v=[0-9]+#\1?v=$V#g" "$D/src/i18n.js"
