#!/usr/bin/env node
// file: process/cli.mjs
// A small command-line tool: node process/cli.mjs report --month 2026-11 --format csv < orders.txt
import { parseArgs, styleText } from 'node:util';
import { text } from 'node:stream/consumers';

const USAGE = 'usage: cli.mjs report --month YYYY-MM [--format csv|table] [-v] < input';
let args;
try {
  args = parseArgs({
    allowPositionals: true,
    options: {
      month: { type: 'string', short: 'm' },
      format: { type: 'string', default: 'table' },
      verbose: { type: 'boolean', short: 'v', default: false },
    },
  });
} catch (err) {                                    // unknown option, missing value
  console.error(styleText('red', err.message.split('.')[0]));
}
const { values, positionals } = args ?? { values: {}, positionals: [] };
if (positionals[0] !== 'report' || !/^\d{4}-\d{2}$/.test(values.month ?? '')) {
  console.error(USAGE);
  process.exitCode = 2;                             // 2 = wrong usage, by convention
} else {
  const input = process.stdin.isTTY ? '' : await text(process.stdin);
  const lines = input.split('\n').filter((l) => l.startsWith(values.month));
  if (values.verbose) console.error(`read ${input.length} bytes`);        // diagnostics go to stderr
  console.log(values.format === 'csv' ? lines.join('\n') : `${lines.length} orders in ${values.month}`);
}
