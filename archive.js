'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const yauzl = require('yauzl');

const DEFAULT_LIMITS = Object.freeze({
  archiveBytes: 10 * 1024 * 1024,
  totalBytes: 64 * 1024 * 1024,
  fileBytes: 8 * 1024 * 1024,
  files: 1000
});

function openZip(buffer) {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, {
      lazyEntries: true,
      autoClose: true,
      decodeStrings: true,
      validateEntrySizes: true
    }, (error, zipFile) => error ? reject(error) : resolve(zipFile));
  });
}

function extractTestcaseArchive(buffer, testcaseRoot, problemId, limits = {}) {
  const caps = { ...DEFAULT_LIMITS, ...limits };
  const id = String(problemId);
  if (!/^\d{1,8}$/.test(id)) return Promise.reject(new Error('Invalid problem id'));
  if (!Buffer.isBuffer(buffer) || buffer.length < 4 || buffer.length > caps.archiveBytes) {
    return Promise.reject(new Error('Archive is empty or exceeds the compressed size limit'));
  }
  if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    return Promise.reject(new Error('Upload is not a ZIP archive'));
  }

  const root = path.resolve(testcaseRoot);
  const destination = path.join(root, id);
  const uploadToken = randomUUID();
  const staging = path.join(root, `.upload-${id}-${uploadToken}`);
  const backup = `${destination}.backup-${uploadToken}`;

  return (async () => {
    await fsp.mkdir(root, { recursive: true });
    await fsp.mkdir(staging, { recursive: false });
    let zipFile;
    let totalBytes = 0;
    let fileCount = 0;
    const members = new Map();
    try {
      zipFile = await openZip(buffer);
      await new Promise((resolve, reject) => {
        let settled = false;
        const fail = (error) => {
          if (settled) return;
          settled = true;
          try { zipFile.close(); } catch {}
          reject(error);
        };
        zipFile.on('error', fail);
        zipFile.on('end', () => {
          if (!settled) {
            settled = true;
            resolve();
          }
        });
        zipFile.on('entry', async (entry) => {
          try {
            const name = entry.fileName;
            if (!/^[1-9]\d{0,3}\.(?:in|out)$/.test(name)) {
              throw new Error('ZIP entries must be numbered .in/.out files at the archive root');
            }
            const mode = (entry.externalFileAttributes >>> 16) & 0xF000;
            if ((mode !== 0 && mode !== 0x8000) || (entry.generalPurposeBitFlag & 1) !== 0) {
              throw new Error('ZIP contains an unsupported file type or encrypted entry');
            }
            if (members.has(name)) throw new Error(`ZIP contains duplicate entry: ${name}`);
            if (entry.uncompressedSize > caps.fileBytes) throw new Error(`${name} exceeds the per-file size limit`);
            totalBytes += entry.uncompressedSize;
            fileCount += 1;
            if (totalBytes > caps.totalBytes || fileCount > caps.files) {
              throw new Error('ZIP exceeds the total extracted size or file-count limit');
            }

            const outputPath = path.join(staging, name);
            const output = fs.createWriteStream(outputPath, { flags: 'wx', mode: 0o600 });
            const input = await new Promise((resolveStream, rejectStream) => {
              zipFile.openReadStream(entry, (error, stream) => error ? rejectStream(error) : resolveStream(stream));
            });
            await pipeline(input, output);
            const actualSize = (await fsp.stat(outputPath)).size;
            if (actualSize !== entry.uncompressedSize || actualSize > caps.fileBytes) {
              throw new Error(`${name} does not match the declared ZIP size`);
            }
            members.set(name, actualSize);
            zipFile.readEntry();
          } catch (error) {
            fail(error);
          }
        });
        zipFile.readEntry();
      });

      const indices = new Set([...members.keys()].map((name) => Number(name.split('.')[0])));
      if (indices.size === 0) throw new Error('ZIP must include at least one input/output pair');
      const maxIndex = Math.max(...indices);
      if (indices.size !== maxIndex) throw new Error('Testcase pairs must be numbered consecutively from 1');
      for (let index = 1; index <= maxIndex; index += 1) {
        if (!members.has(`${index}.in`) || !members.has(`${index}.out`)) {
          throw new Error(`Test ${index} must have both .in and .out files`);
        }
      }

      let movedOld = false;
      try {
        await fsp.rename(destination, backup);
        movedOld = true;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      try {
        await fsp.rename(staging, destination);
      } catch (error) {
        if (movedOld) await fsp.rename(backup, destination);
        throw error;
      }
      if (movedOld) await fsp.rm(backup, { recursive: true, force: true });
      return { testCount: maxIndex, totalBytes };
    } finally {
      if (zipFile) {
        try { zipFile.close(); } catch {}
      }
      await fsp.rm(staging, { recursive: true, force: true });
    }
  })();
}

module.exports = { DEFAULT_LIMITS, extractTestcaseArchive };
