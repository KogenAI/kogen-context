#!/bin/sh
# Run each command argument, showing only failures before the final summary.
work=$(mktemp -d) || exit 1
trap 'rm -rf "$work"' EXIT
trap 'exit 1' HUP INT TERM

status=0
for command do
    if sh -c "$command" > "$work/output" 2>&1; then
        printf 'PASS %s\n' "$command" >> "$work/summary"
    else
        status=1
        printf '== FAIL %s\n' "$command"
        cat "$work/output"
        printf '\n'
        printf 'FAIL %s\n' "$command" >> "$work/summary"
    fi
done

printf 'check summary:\n'
cat "$work/summary"
exit "$status"
