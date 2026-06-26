#!/usr/bin/env node
'use strict';

/**
 * Fetch all danmaku (弹幕) from a B站 video and convert to the
 * system's timestamped format for hot-word analysis.
 *
 * B站 danmaku API is public — no login required.
 *
 * Usage:
 *   node scripts/fetch-bilibili.js <bilibili-url> [--output path]
 *
 * Examples:
 *   node scripts/fetch-bilibili.js "https://www.bilibili.com/video/BV1xx411c7mD"
 *   node scripts/fetch-bilibili.js "https://b23.tv/xxxxx" --output data/input/my_video.txt
 */

const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// ═══════════════════════════════════════════════════════════
// Minimal protobuf wire-format decoder for B站 danmaku
// Schema: DmSegMobileReply { elems: repeated DmItem }
//   DmItem: id(1), progress(7), mode(2), fontsize(3), color(4),
//           midHash(5), content(8), ctime(9), weight(10), action(11), pool(6)
// ═══════════════════════════════════════════════════════════

function decodeProtobufDanmaku(buf) {
  const results = [];
  let pos = 0;

  function readVarint() {
    let val = 0n, shift = 0n;
    while (pos < buf.length) {
      const b = BigInt(buf[pos++]);
      val |= (b & 0x7fn) << shift;
      if ((b & 0x80n) === 0n) break;
      shift += 7n;
    }
    return val;
  }

  function readBytes(len) {
    const slice = buf.slice(pos, pos + len);
    pos += len;
    return slice;
  }

  while (pos < buf.length) {
    const tag = readVarint();
    const fieldNum = Number(tag >> 3n);
    const wireType = Number(tag & 0x7n);

    if (fieldNum === 1 && wireType === 2) {
      // Nested DmItem message
      const msgLen = Number(readVarint());
      const msgEnd = pos + msgLen;
      const item = {};
      while (pos < msgEnd) {
        const innerTag = readVarint();
        const innerField = Number(innerTag >> 3n);
        const innerWire = Number(innerTag & 0x7n);

        switch (innerField) {
          case 2: // progress (milliseconds)
            item.timeMs = Number(readVarint());
            break;
          case 7: // content (string)
            if (innerWire === 2) {
              const slen = Number(readVarint());
              item.text = readBytes(slen).toString('utf-8');
            }
            break;
          default:
            // Skip unknown fields
            if (innerWire === 0) readVarint(); // varint
            else if (innerWire === 2) { const l = Number(readVarint()); pos += l; } // length-delimited
            else if (innerWire === 5) pos += 4; // 32-bit
            else break;
        }
      }
      if (item.text && item.text.trim().length > 0) {
        results.push({ timeSec: (item.timeMs || 0) / 1000, text: item.text.trim() });
      }
    } else {
      // Skip top-level unknown fields
      if (wireType === 0) readVarint();
      else if (wireType === 2) { const l = Number(readVarint()); pos += l; }
      else if (wireType === 5) pos += 4;
      else break;
    }
  }
  return results;
}

// ═══════════════════════════════════════════════════════════
// URL parsing
// ═══════════════════════════════════════════════════════════

function extractVideoId(url) {
  // BV号: BV1xx411c7mD (10 chars starting with BV)
  let m = url.match(/BV[a-zA-Z0-9]{10}/);
  if (m) return { type: 'bvid', id: m[0] };

  // AV号: av123456
  m = url.match(/av(\d+)/i);
  if (m) return { type: 'aid', id: m[1] };

  // Short link b23.tv — need to follow redirect
  if (url.includes('b23.tv')) return { type: 'short', id: url };

  throw new Error('无法从链接中提取视频ID。请提供包含 BV 号或 AV 号的完整链接。');
}

// ═══════════════════════════════════════════════════════════
// HTTP helpers
// ═══════════════════════════════════════════════════════════

function httpGet(url, opts) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https') ? https : http;
    const u = new URL(url);
    const options = {
      hostname: u.hostname,
      path: u.pathname + u.search,
      headers: Object.assign({
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Referer': 'https://www.bilibili.com/',
        'Accept': 'application/json, text/plain, */*',
        'Accept-Language': 'zh-CN,zh;q=0.9',
      }, opts || {}),
    };
    const req = mod.request(options, (res) => {
      if ([301, 302, 307, 308].includes(res.statusCode)) {
        httpGet(res.headers.location, opts).then(resolve).catch(reject);
        return;
      }
      const chunks = [];
      res.on('data', (d) => chunks.push(d));
      res.on('end', () => {
        let buf = Buffer.concat(chunks);
        // Auto-detect gzip magic bytes (B站 returns gzip regardless of Accept-Encoding)
        if (buf[0] === 0x1f && buf[1] === 0x8b) {
          try { buf = zlib.gunzipSync(buf); } catch (e) {
            try { buf = zlib.inflateSync(buf); } catch (e2) { /* keep raw */ }
          }
        }
        const body = buf.toString('utf-8');
        if (res.statusCode >= 400) {
          reject(new Error('HTTP ' + res.statusCode + ': ' + body.substring(0, 200)));
          return;
        }
        resolve(body);
      });
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(15000, () => { req.destroy(); reject(new Error('Timeout')); });
    req.end();
  });
}

// ═══════════════════════════════════════════════════════════
// Bilibili API
// ═══════════════════════════════════════════════════════════

async function getVideoInfo(bvid) {
  const url = `https://api.bilibili.com/x/web-interface/view?bvid=${bvid}`;
  const raw = await httpGet(url);
  const data = JSON.parse(raw);
  if (data.code !== 0) throw new Error(`B站API错误: ${data.message}`);
  return {
    title: data.data.title,
    cid: data.data.cid,
    duration: data.data.duration, // seconds
    aid: data.data.aid,
    bvid: data.data.bvid,
    view: data.data.stat ? data.data.stat.view : 0,
    danmaku: data.data.stat ? data.data.stat.danmaku : 0,
  };
}

async function getDanmakuProtobuf(cid) {
  // B站 segmented protobuf API (6 min per segment, type=1 for video danmaku)
  const allEntries = [];
  let segment = 1;
  const maxSegments = 200;
  while (segment <= maxSegments) {
    const url = `https://api.bilibili.com/x/v2/dm/web/seg.so?oid=${cid}&segment_index=${segment}&type=1`;
    const buf = await httpGetRaw(url);
    if (buf.length < 10) break;
    const entries = decodeProtobufDanmaku(buf);
    if (entries.length === 0) break;
    allEntries.push(...entries);
    segment++;
  }
  return allEntries;
}

function httpGetRaw(url) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https') ? https : http;
    const u = new URL(url);
    const options = {
      hostname: u.hostname,
      path: u.pathname + u.search,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Referer': 'https://www.bilibili.com/',
      },
    };
    mod.get(options, (res) => {
      if ([301, 302, 307, 308].includes(res.statusCode)) {
        httpGetRaw(res.headers.location).then(resolve).catch(reject);
        return;
      }
      const chunks = [];
      res.on('data', (d) => chunks.push(d));
      res.on('end', () => {
        let buf = Buffer.concat(chunks);
        // Auto-detect gzip
        if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
          try { buf = zlib.gunzipSync(buf); } catch (e) { /* keep raw */ }
        }
        resolve(buf);
      });
      res.on('error', reject);
    }).on('error', reject);
  });
}

// ═══════════════════════════════════════════════════════════
// Core function — callable from CLI or API
// ═══════════════════════════════════════════════════════════

function formatTimestamp(totalSec) {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = Math.floor(totalSec % 60);
  return `[${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}]`;
}

/**
 * Fetch danmaku from a B站 video URL and save to file.
 * @param {string} url - B站视频链接 (BV or AV format)
 * @param {object} [opts]
 * @param {string} [opts.outputPath] - output file path
 * @param {boolean} [opts.silent=false] - suppress console output
 * @returns {Promise<{file:string, title:string, bvid:string, duration:number, danmakuCount:number}|null>}
 */
async function fetchBilibiliDanmaku(url, opts) {
  opts = opts || {};
  const log = opts.silent ? function () {} : console.log;

  log('🔍 解析视频链接...');
  const vid = extractVideoId(url);
  log(`  视频ID: ${vid.type}=${vid.id}`);

  // Get video info
  const bvid = vid.type === 'bvid' ? vid.id : null;
  if (!bvid) throw new Error('暂仅支持 BV 号格式的视频链接。');

  log('📡 获取视频信息...');
  const info = await getVideoInfo(bvid);
  log(`  标题: ${info.title}`);
  log(`  时长: ${Math.floor(info.duration / 60)}分${info.duration % 60}秒`);
  log(`  弹幕数: ${info.danmaku.toLocaleString()}`);

  log('💬 下载弹幕 (protobuf 分段)...');
  const entries = await getDanmakuProtobuf(info.cid);
  log(`  解析到 ${entries.length} 条弹幕`);

  if (entries.length === 0) {
    log('⚠️ 该视频没有弹幕数据。');
    return null;
  }

  // Sort by time
  entries.sort((a, b) => a.timeSec - b.timeSec);

  // Write output
  const outFile = opts.outputPath || path.join(__dirname, '..', 'data', 'input', `${info.bvid}.txt`);
  const outDir = path.dirname(outFile);
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  const stream = fs.createWriteStream(outFile, { encoding: 'utf-8' });
  for (const e of entries) {
    stream.write(`${formatTimestamp(e.timeSec)} ${e.text}\n`);
  }

  await new Promise((resolve, reject) => {
    stream.end();
    stream.on('finish', resolve);
    stream.on('error', reject);
  });

  const fileSize = fs.statSync(outFile).size;
  log(`✅ 已保存: ${outFile}`);
  log(`   文件大小: ${(fileSize / 1024).toFixed(1)} KB`);

  return {
    file: outFile,
    title: info.title,
    bvid: info.bvid,
    duration: info.duration,
    danmakuCount: entries.length,
  };
}

// ═══════════════════════════════════════════════════════════
// CLI entry
// ═══════════════════════════════════════════════════════════

async function cliMain(args) {
  const url = args._ ? (args._[args._.length - 1] || args[0]) : args[0];
  if (!url || url === '--output' || url === '-o') {
    console.log('用法: node scripts/fetch-bilibili.js <B站视频链接> [--output 输出路径]');
    console.log('示例: node scripts/fetch-bilibili.js "https://www.bilibili.com/video/BV1xx411c7mD"');
    process.exit(1);
  }

  let outputPath = null;
  const outIdx = args.indexOf('--output') !== -1 ? args.indexOf('--output') : args.indexOf('-o');
  if (outIdx !== -1 && outIdx + 1 < args.length) {
    outputPath = args[outIdx + 1];
  }

  await fetchBilibiliDanmaku(url, { outputPath });
}

// Run as CLI
if (require.main === module) {
  cliMain(process.argv.slice(2)).catch((err) => {
    console.error('❌ 错误:', err.message);
    process.exit(1);
  });
}

module.exports = { fetchBilibiliDanmaku };
