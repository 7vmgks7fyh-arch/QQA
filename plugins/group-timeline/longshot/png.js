// plugins/group-timeline/longshot/png.js
// ─────────────────────────────────────────────────────────────────────────────
// 极简 PNG 编码器（纯 JS，只用 node:zlib）。
//
// 为什么自己写而不装依赖：插件要能直接上架（zip ≤ 8MB）、别人装上就能用，
// 不能要求用户 npm install 一个 canvas/sharp。PNG 的最小可用编码其实很短：
//   IHDR + IDAT(deflate 后的扫描线) + IEND，色彩类型 6（RGBA8）。
//
// 输出规格：8 位 RGBA、无隔行、filter 固定 0（None）。
// 长图宽度在 1000px 上下、高度几千像素，文件通常 1~3MB，够用。
// ─────────────────────────────────────────────────────────────────────────────
import { deflateSync } from 'node:zlib';

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

/**
 * 把 RGBA 像素缓冲编码成 PNG。
 * @param {Buffer|Uint8Array} rgba 长度必须 = width*height*4
 * @param {number} width
 * @param {number} height
 * @param {object} [opts] { level } deflate 压缩级别，默认 9
 */
export function encodePNG(rgba, width, height, { level = 9 } = {}) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (rgba.length < w * h * 4) throw new Error(`像素数据不足：需要 ${w * h * 4} 字节，实际 ${rgba.length}`);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;    // bit depth
  ihdr[9] = 6;    // color type: RGBA
  ihdr[10] = 0;   // compression
  ihdr[11] = 0;   // filter
  ihdr[12] = 0;   // interlace

  // 每行前面加一个 filter 字节（0 = None）
  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y += 1) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgba.buffer ?? rgba, rgba.byteOffset ?? 0, rgba.length)
      .copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }

  const idat = deflateSync(raw, { level });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0))
  ]);
}
