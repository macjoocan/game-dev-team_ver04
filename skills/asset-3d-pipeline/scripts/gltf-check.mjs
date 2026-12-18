#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

try {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { help: { type: 'boolean' } },
  });
  if (values.help) {
    console.log('usage: node gltf-check.mjs <file.gltf|file.glb> > gltf-report.json');
  } else {
    const [input] = positionals;
    if (positionals.length !== 1 || !/\.(glb|gltf)$/i.test(input)) {
      throw new Error('검사할 .gltf 또는 .glb 파일 하나가 필요하다.');
    }
    const source = path.resolve(input);
    const bytes = await fs.readFile(source);
    // Resolve from the calling project so the installed plugin needs no bundled dependency.
    const require = createRequire(path.join(process.cwd(), 'package.json'));
    let validator;
    try {
      validator = require('gltf-validator');
    } catch (error) {
      throw new Error(`gltf-validator 로드 실패 (${error.message}). 프로젝트에서 npm install --no-save --no-package-lock gltf-validator@2.0.0-dev.3.10 실행.`);
    }

    const report = await validator.validateBytes(bytes, {
      uri: path.basename(source),
      format: path.extname(source).slice(1).toLowerCase(),
      writeTimestamp: false,
      externalResourceFunction: async (uri) => {
        // The validator handles embedded data. Resolve external resources as local files only.
        if (/^[a-z][a-z\d+.-]*:|^[/\\]/i.test(uri)) {
          throw new Error(`로컬 상대 경로만 지원한다: ${uri}`);
        }
        return fs.readFile(fileURLToPath(new URL(uri, pathToFileURL(source))));
      },
    });

    console.log(JSON.stringify({
      sourceSha256: createHash('sha256').update(bytes).digest('hex'),
      ...report,
    }, null, 2));
    process.exitCode = report.issues.numErrors > 0 ? 1 : 0;
  }
} catch (error) {
  console.log(JSON.stringify({ verdict: '측정 불가', error: error instanceof Error ? error.message : String(error) }, null, 2));
  process.exitCode = 3;
}
