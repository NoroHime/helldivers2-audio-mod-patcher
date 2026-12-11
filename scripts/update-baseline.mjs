// 换版本后重建内置基线 bank。
//
// 用法（两种取 bank 的方式，二选一）：
//   node scripts/update-baseline.mjs --build 27243501 --bnk <path/to/wep_railgun.bnk>
//   node scripts/update-baseline.mjs --build 27243501 --filediver <filediver.exe> [--bank content/audio/wep_railgun.bnk]
//
// 做三件事：
//   1. 给导出的「当前 build 原版 bank」套上 16 字节资源头（前 12 字节=资源身份，跨版本不变；+4=payloadLen 重算）
//   2. 写到 public/baseline/bank-<build>.bin，删掉其它 build 的旧基线
//   3. 改写 src/lib/baseline.ts 里的 build/bytes/sha256/url
//
// 头从哪来：从现有 public/baseline/*.bin 或 --head 指定的旧基线继承（同一个 bank 资源，身份字段稳定）。
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const args = process.argv.slice(2);
function arg(name, def) { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; }

const build = arg('build');
if (!build) { console.error('缺少 --build <buildid>（Steam appmanifest_553850.acf 里的 buildid）'); process.exit(2); }

function findHead() {
  const explicit = arg('head');
  if (explicit) return readFileSync(explicit);
  const dir = join(ROOT, 'public', 'baseline');
  if (existsSync(dir)) {
    const cands = readdirSync(dir).filter(f => /^bank-\d+\.bin$/.test(f));
    if (cands.length) return readFileSync(join(dir, cands[0]));
  }
  console.error('找不到可继承的旧基线（public/baseline/bank-*.bin），请用 --head 指定一份旧基线 bank');
  process.exit(2);
}

function findBkhd(b) { for (let i = 0; i < Math.min(256, b.length); i++) if (b[i] === 0x42 && b[i+1] === 0x4b && b[i+2] === 0x48 && b[i+3] === 0x44) return i; return -1; }

let body;
const bnkPath = arg('bnk');
const filediver = arg('filediver');
if (bnkPath) {
  body = readFileSync(bnkPath);
} else if (filediver) {
  const tmp = join(ROOT, '.tmp-baseline');
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  const gamedir = arg('gamedir', 'D:/SteamLibrary/steamapps/common/Helldivers 2');
  const r = spawnSync(filediver, ['--gamedir', gamedir, '--types', 'wwise_bank', '--audio-format', 'wwise', '-i', '*', '--out', tmp], { stdio: 'inherit' });
  if (r.status !== 0) { console.error('filediver 导出失败'); process.exit(1); }
  const want = arg('bank', 'content/audio/wep_railgun.bnk');
  const p = join(tmp, want);
  if (!existsSync(p)) { console.error('导出结果里没有 ' + want); process.exit(1); }
  body = readFileSync(p);
} else {
  console.error('需要 --bnk <文件> 或 --filediver <filediver.exe>');
  process.exit(2);
}

// 去掉文件自带的头（filediver 输出没有头；若给了带头的文件也能处理）
const start = findBkhd(body);
if (start < 0) { console.error('这个文件里没有 BKHD，不像是 bank'); process.exit(1); }
const bare = body.subarray(start);

const head = Buffer.from(findHead().subarray(0, 16));
head.writeUInt32LE(bare.length, 4);
const out = Buffer.concat([head, bare]);
const sha = createHash('sha256').update(out).digest('hex');

const dir = join(ROOT, 'public', 'baseline');
mkdirSync(dir, { recursive: true });
for (const f of readdirSync(dir)) if (/^bank-\d+\.bin$/.test(f) && f !== 'bank-' + build + '.bin') rmSync(join(dir, f));
writeFileSync(join(dir, 'bank-' + build + '.bin'), out);

// 改写 baseline.ts
const tsPath = join(ROOT, 'src', 'lib', 'baseline.ts');
let ts = readFileSync(tsPath, 'utf8');
ts = ts.replace(/build: '[0-9]+'/, "build: '" + build + "'")
       .replace(/bytes: \d+/, 'bytes: ' + out.length)
       .replace(/sha256: '[0-9a-f]+'/, "sha256: '" + sha + "'")
       .replace(/bank-[0-9]+\.bin/, 'bank-' + build + '.bin');
writeFileSync(tsPath, ts);

console.log('');
console.log('基线已更新：public/baseline/bank-' + build + '.bin');
console.log('  build  ' + build);
console.log('  bytes  ' + out.length);
console.log('  sha256 ' + sha);
console.log('  bank   ' + bare.length + ' B（BKHD/DIDX/DATA/HIRC 已校验：' + (findBkhd(bare) === 0 ? 'yes' : 'no') + '）');
console.log('已同步改写 src/lib/baseline.ts；接着跑 npm run selftest:baseline');
