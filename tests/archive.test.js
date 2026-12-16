'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const yazl = require('yazl');
const { extractTestcaseArchive } = require('../archive');

function makeZip(entries) {
  return new Promise((resolve, reject) => {
    const zip = new yazl.ZipFile();
    const chunks = [];
    zip.outputStream.on('data', (chunk) => chunks.push(chunk));
    zip.outputStream.on('error', reject);
    zip.outputStream.on('end', () => resolve(Buffer.concat(chunks)));
    for (const [name, contents] of entries) zip.addBuffer(Buffer.from(contents), name);
    zip.end();
  });
}

test('archive validator extracts complete root-level testcase pairs', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oj-mini-zip-'));
  try {
    const archive = await makeZip([['1.in', '1 2'], ['1.out', '3'], ['2.in', '2 3'], ['2.out', '5']]);
    const result = await extractTestcaseArchive(archive, root, '1000');
    assert.equal(result.testCount, 2);
    assert.equal(await fs.readFile(path.join(root, '1000', '2.out'), 'utf8'), '5');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('archive validator rejects nested paths and leaves the existing set intact', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oj-mini-zip-'));
  try {
    await fs.mkdir(path.join(root, '1000'));
    await fs.writeFile(path.join(root, '1000', '1.in'), 'old input');
    const archive = await makeZip([['../escape.in', 'bad'], ['1.out', 'bad']]);
    await assert.rejects(extractTestcaseArchive(archive, root, '1000'), /root-level/);
    assert.equal(await fs.readFile(path.join(root, '1000', '1.in'), 'utf8'), 'old input');
    assert.equal(await fs.readFile(path.join(root, 'escape.in'), 'utf8').catch(() => ''), '');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('archive validator enforces compressed, per-file, and total extracted size caps', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oj-mini-zip-'));
  try {
    const archive = await makeZip([['1.in', '1234'], ['1.out', '5678']]);
    await assert.rejects(
      extractTestcaseArchive(archive, root, '1000', { fileBytes: 3 }),
      /per-file size limit/
    );
    await assert.rejects(
      extractTestcaseArchive(archive, root, '1000', { totalBytes: 6 }),
      /total extracted size/
    );
    await assert.rejects(
      extractTestcaseArchive(archive, root, '1000', { archiveBytes: 4 }),
      /compressed size limit/
    );
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('archive validator rejects non-ZIP and malformed ZIP content', async () => {
  await assert.rejects(extractTestcaseArchive(Buffer.from('not zip'), os.tmpdir(), '1000'), /ZIP/);
  await assert.rejects(
    extractTestcaseArchive(Buffer.concat([Buffer.from([0x50, 0x4b]), Buffer.alloc(20)]), os.tmpdir(), '1000'),
    /end of central directory|ZIP/i
  );
});
