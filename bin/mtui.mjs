#!/usr/bin/env node
// The kit for any shell script: `mtui input`, `choose`, `confirm`, `run`, `progress`, `box` (README.md).
// Plain JavaScript from dist/: stdin and the exit code stay the script's.
const { runUi } = await import('../dist/script.js')
process.exit(await runUi(process.argv.slice(2)))
