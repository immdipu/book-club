import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { it } from 'node:test';
import { gzipSync } from 'node:zlib';
import { download, readBytes } from '../../src/find/download.ts';

const file = Uint8Array.from({ length: 3_000_000 }, (_, index) => index % 251);
const signal = new AbortController().signal;

/** Starts a server for `test` that cuts its first `cuts` answers in the middle. */
async function withServer(
  { cuts, knowsRanges }: { cuts: number; knowsRanges: boolean },
  test: (url: string, asked: string[]) => Promise<void>,
) {
  const asked: string[] = [];
  const server = createServer((request, response) => {
    const range = request.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    asked.push(request.headers.range ?? 'all');
    const from = knowsRanges && range ? Number(range[1]) : 0;
    const to = knowsRanges && range?.[2] ? Number(range[2]) + 1 : file.length;
    const part = file.subarray(from, to);
    response.writeHead(knowsRanges && range ? 206 : 200, { 'content-length': part.length });
    if (asked.length > cuts) response.end(part);
    else response.write(part.subarray(0, 1_200_000), () => response.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  try {
    await test(`http://localhost:${(server.address() as AddressInfo).port}`, asked);
  } finally {
    server.close();
  }
}

it('goes on where it stopped when the line breaks', async () => {
  await withServer({ cuts: 1, knowsRanges: true }, async (url, asked) => {
    const blob = await download(url, { signal });
    assert.deepEqual(await readBytes(blob), file);
    assert.equal(asked.length, 2);
    assert.match(asked[1], /^bytes=\d{7}-$/);
  });
});

it('downloads one part of a file', async () => {
  await withServer({ cuts: 0, knowsRanges: true }, async (url, asked) => {
    const blob = await download(url, { signal, range: [1000, 1500] });
    assert.deepEqual(await readBytes(blob), file.slice(1000, 1500));
    assert.deepEqual(asked, ['bytes=1000-1499']);
  });
});

it('refuses the whole file in place of a part', async () => {
  await withServer({ cuts: 0, knowsRanges: false }, async (url) => {
    await assert.rejects(download(url, { signal, range: [1000, 1500] }), /answered 200/);
  });
});

it('takes a file that became larger when the server packed it', async () => {
  const small = crypto.getRandomValues(new Uint8Array(20_000));
  const packed = gzipSync(small);
  assert.ok(packed.length > small.length);
  const server = createServer((_, response) => {
    response.writeHead(200, { 'content-encoding': 'gzip', 'content-length': packed.length });
    response.end(packed);
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  try {
    const url = `http://localhost:${(server.address() as AddressInfo).port}`;
    assert.deepEqual(await readBytes(await download(url, { signal })), small);
  } finally {
    server.close();
  }
});
