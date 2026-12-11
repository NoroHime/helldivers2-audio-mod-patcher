// Baseline bank fetch + integrity check. The bank is the current build's original
// Wwise sound bank; we never modify it, we only use its structure and untouched media.
//
// 换版本时：node scripts/update-baseline.mjs --build <buildid> --bnk <导出的 .bnk>
// 该脚本会重写 public/baseline/bank-<build>.bin 并把下面四个值打印出来。
export const BASELINE = {
  build: '27243501',
  bytes: 4424354,
  sha256: '1a845536912661a7c913586b0fb3673cdd6c347eab7376ac53be28ab9fe5d329',
  url: new URL('baseline/bank-27243501.bin', document.baseURI).href,
};

export interface FetchProgress { loaded: number; total: number }

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const ab = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(ab).set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', ab);
  return Array.from(new Uint8Array(digest)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
}

export async function fetchBaseline(onProgress: (p: FetchProgress) => void): Promise<{ bytes: Uint8Array; sha: string }> {
  const res = await fetch(BASELINE.url);
  if (!res.ok) throw new Error('下载失败：HTTP ' + res.status + '（Release 资产可能还没发布）');
  const total = Number(res.headers.get('content-length') || BASELINE.bytes);
  const reader = res.body!.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const step = await reader.read();
    if (step.done) break;
    chunks.push(step.value);
    loaded += step.value.length;
    onProgress({ loaded: loaded, total: total });
  }
  let n = 0;
  for (const c of chunks) n += c.length;
  const bytes = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) { bytes.set(c, o); o += c.length; }
  if (BASELINE.bytes && bytes.length !== BASELINE.bytes) {
    throw new Error('大小不符：期望 ' + BASELINE.bytes + ' 字节，实际 ' + bytes.length);
  }
  const sha = await sha256Hex(bytes);
  if (BASELINE.sha256 && sha !== BASELINE.sha256) throw new Error('校验和不符，拒绝使用该文件：' + sha.slice(0, 16));
  return { bytes: bytes, sha: sha };
}