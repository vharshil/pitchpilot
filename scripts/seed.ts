/**
 * Uploads N synthetic calls through the public API (so it exercises the real pipeline).
 * Usage: npm run seed -- 50    (API must be running; default API_URL http://localhost:3000)
 */
import { generateCall } from './generator';

const API = process.env.API_URL ?? 'http://localhost:3000';
const count = Number(process.argv[2] ?? 30);

async function main() {
  let ok = 0;
  for (let i = 0; i < count; i++) {
    const { labels: _labels, ...call } = generateCall(i);
    const res = await fetch(`${API}/api/calls`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(call),
    });
    if (res.status === 429) {
      console.log('rate limited, waiting 60s...');
      await new Promise((r) => setTimeout(r, 60_000));
      i--;
      continue;
    }
    if (!res.ok) throw new Error(`upload ${i} failed: ${res.status} ${await res.text()}`);
    ok++;
  }
  console.log(`uploaded ${ok} calls to ${API}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
