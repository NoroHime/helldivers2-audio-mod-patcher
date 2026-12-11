// 基线自检：src/lib/baseline.ts 声明的 build/bytes/sha256 必须与 public/baseline/ 里的文件完全一致。
// 换版后忘记改常量、或文件被压坏/漏传，都会在这里被抓到。
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const ts = readFileSync(join(ROOT, 'src', 'lib', 'baseline.ts'), 'utf8');
const pick = (re) => { const m = ts.match(re); return m ? m[1] : null; };
const build = pick(/build: '([0-9]+)'/);
const bytes = Number(pick(/bytes: (\d+)/));
const sha256 = pick(/sha256: '([0-9a-f]+)'/);
const urlName = pick(/baseline\/(bank-[0-9]+\.bin)/);

let fail = 0;
const bad = (msg) => { console.error('  FAIL ' + msg); fail++; };
const ok = (msg) => console.log('  ok   ' + msg);

if (!build || !bytes || !sha256 || !urlName) bad('baseline.ts 里四个常量没解析全');
if (urlName !== 'bank-' + build + '.bin') bad('url 文件名 ' + urlName + ' 与 build ' + build + ' 不一致');

const dir = join(ROOT, 'public', 'baseline');
const files = existsSync(dir) ? readdirSync(dir).filter(f => /^bank-\d+\.bin$/.test(f)) : [];
if (files.length !== 1) bad('public/baseline 里应当只有 1 份基线，实际 ' + files.length + '：' + files.join(', '));
const p = join(dir, urlName);
if (!existsSync(p)) bad('文件不存在：' + urlName);
else {
  const b = readFileSync(p);
  if (b.length !== bytes) bad('大小不符：期望 ' + bytes + '，实际 ' + b.length);
  const sha = createHash('sha256').update(b).digest('hex');
  if (sha !== sha256) bad('sha256 不符：期望 ' + sha256.slice(0, 16) + '，实际 ' + sha.slice(0, 16));
  const at = (function () { for (let i = 0; i < Math.min(256, b.length); i++) if (b[i] === 0x42 && b[i+1] === 0x4b && b[i+2] === 0x48 && b[i+3] === 0x44) return i; return -1; })();
  if (at < 0) bad('没有 BKHD');
  else {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const declared = dv.getUint32(4, true);
    if (declared !== b.length - at) bad('资源头 payloadLen ' + declared + ' != ' + (b.length - at));
    let off = at, tags = [], didxSize = -1;
    while (off + 8 <= b.length) {
      const tag = String.fromCharCode(b[off], b[off+1], b[off+2], b[off+3]);
      if (tag.charCodeAt(0) < 65 || tag.charCodeAt(0) > 90) break;
      const size = dv.getUint32(off + 4, true);
      if (off + 8 + size > b.length) break;
      if (tag === 'DIDX') didxSize = size;
      tags.push(tag + '(' + size + ')');
      off += 8 + size;
    }
    const need = ['BKHD', 'DIDX', 'DATA', 'HIRC'];
    if (!need.every(t => tags.some(x => x.startsWith(t)))) bad('chunk 缺项：' + tags.join(' '));
    else ok('bank ' + build + ' ' + b.length + ' B / ' + tags.join(' ') + ' / 媒体 ' + (didxSize / 12) + ' 条');
  }
}
if (fail) { console.error('基线自检失败 ' + fail + ' 项'); process.exit(1); }
console.log('基线自检通过：build ' + build);
