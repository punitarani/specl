#!/usr/bin/env node
import { text } from 'node:stream/consumers';
import { main } from './cli/main.ts';

process.exitCode = await main(process.argv.slice(2), {
  stdout: (output) => console.log(output),
  stderr: (output) => console.error(output),
  stdin: () => text(process.stdin),
});
