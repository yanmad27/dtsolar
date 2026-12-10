#!/bin/zsh
label=$1; shift
s=$(date +%s)
"$@" > /tmp/e2ef/$label.log 2>&1
rc=$?
e=$(date +%s)
echo "$label | $* | exit=$rc | $((e-s))s" | tee -a /tmp/e2ef/commands.txt
