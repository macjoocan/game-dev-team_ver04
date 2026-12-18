#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { readPNG } from '../../../scripts/lib-png-read.mjs';

let staging;
try {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) {
    console.log('usage: node export-aseprite.mjs <file.aseprite|file.ase> --out <new-dir>');
  } else {
    const [input] = positionals;
    if (positionals.length !== 1 || !/\.(aseprite|ase)$/i.test(input) || !values.out) {
      throw new Error('Aseprite 원본과 --out 출력 폴더가 필요하다.');
    }
    const source = path.resolve(input);
    if (!fs.statSync(source).isFile()) throw new Error(`원본 파일을 읽을 수 없다: ${source}`);
    const output = path.resolve(values.out);
    if (fs.existsSync(output)) throw new Error(`새 출력 폴더를 지정한다: ${output}`);
    fs.mkdirSync(path.dirname(output), { recursive: true });
    staging = fs.mkdtempSync(path.join(path.dirname(output), '.aseprite-export-'));

    const executable = process.env.ASEPRITE_PATH || 'aseprite';
    const args = ['-b', '--list-tags', '--list-slices', '--list-layers', source,
      '--sheet-type', 'horizontal', '--format', 'json-array',
      '--sheet', 'sheet.png', '--data', 'sheet.json'];
    const result = spawnSync(executable, args, { cwd: staging, encoding: 'utf8' });
    if (result.error) throw result.error;
    if (result.status !== 0) {
      throw new Error(`Aseprite 내보내기 실패 (${result.signal ?? result.status}): ${result.stderr || result.stdout}`);
    }

    const data = JSON.parse(fs.readFileSync(path.join(staging, 'sheet.json'), 'utf8'));
    const sheet = readPNG(path.join(staging, 'sheet.png'));
    if (!Array.isArray(data.frames) || !data.frames.length) throw new Error('내보낸 프레임이 없다.');
    const width = sheet.width / data.frames.length;
    if (width < 1 || !Number.isInteger(width) || data.frames.some(({ frame, duration }, index) =>
      frame?.x !== index * width || frame?.y !== 0 || frame?.w !== width ||
      frame?.h !== sheet.height || !Number.isFinite(duration) || duration <= 0)) {
      throw new Error('고정 크기 가로 시트와 프레임 메타데이터가 일치하지 않는다.');
    }

    fs.renameSync(staging, output);
    staging = undefined;
    console.log(JSON.stringify({
      sheet: path.join(output, 'sheet.png'),
      metadata: path.join(output, 'sheet.json'),
      frames: data.frames.length,
      tags: data.meta?.frameTags?.length ?? 0,
      slices: data.meta?.slices?.length ?? 0,
    }, null, 2));
  }
} catch (error) {
  console.error(`측정 불가: ${error.message}`);
  process.exitCode = 3;
} finally {
  if (staging) fs.rmSync(staging, { recursive: true, force: true });
}
