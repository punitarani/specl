#!/usr/bin/env node
import { text } from 'node:stream/consumers';
import { main } from './cli/main.ts';

// process.stdout.write, not console.log: Bun 1.2 cuts console.log output to a pipe at 64 KiB.
process.exitCode = await main(process.argv.slice(2), {
  stdout: (output) => {
    process.stdout.write(`${output}\n`);
  },
  stderr: (output) => {
    process.stderr.write(`${output}\n`);
  },
  stdin: () => text(process.stdin),
});
