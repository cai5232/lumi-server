#!/bin/sh
# 换版本号：js、data、字体任何一个改了就跑一次（手机隔着 Cloudflare 会把旧文件存四个小时）
cd "$(dirname "$0")/.." && n=$(grep -o 'data-v="r[0-9]*"' index.html | grep -o '[0-9]*') && sed -i '' "s/\([\"=]\)r$n\([\"&]\)/\1r$((n+1))\2/g" index.html && echo "版本号 r$n → r$((n+1))"
