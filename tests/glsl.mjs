// Validate every shader with glslangValidator (GLSL ES 1.00).  usage: node tests/glsl.mjs
import * as S from '../engine/shaders.js';
import { writeFileSync, mkdtempSync } from 'fs';
import { execSync } from 'child_process';
import { join } from 'path';
import { tmpdir } from 'os';
const dir = mkdtempSync(join(tmpdir(), 'nephele-glsl-'));
let bad = 0;
for (const [name, src] of Object.entries(S)) {
  const ext = name === 'VERT' || name.endsWith('_VS') ? 'vert' : 'frag';
  const f = join(dir, `${name}.${ext}`);
  writeFileSync(f, '#version 100\n' + src);
  try { execSync(`glslangValidator ${f}`, { stdio: 'pipe' }); console.log('ok  ', name); }
  catch (e) { bad++; console.log('FAIL', name, '\n' + e.stdout.toString()); }
}
process.exit(bad ? 1 : 0);
