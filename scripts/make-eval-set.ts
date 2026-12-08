/** Writes a starter labeled eval set to data/eval/labeled.json. Replace with your own hand-labeled calls. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { generateCall } from './generator';

const n = Number(process.argv[2] ?? 50);
const set = Array.from({ length: n }, (_, i) => generateCall(1000 + i));
mkdirSync('data/eval', { recursive: true });
writeFileSync('data/eval/labeled.json', JSON.stringify(set, null, 2));
console.log(`wrote ${n} labeled calls to data/eval/labeled.json`);
