// Fastest Top-10 Word Frequency Sprint in Node — entry program.
//
// Contract (kit RULES): run once per case as `node main.ts` on Node 22,
// standard library only. Read the case text from the only file in the
// input directory (/input/<id>.in; MAKEFUN_INPUT_DIR stands in for /input
// under the process driver) and write the answer to /output/<id>.out
// (MAKEFUN_OUTPUT_DIR likewise). The input holds lowercase words a-z
// separated by spaces, tabs, LFs and CRs, and no other byte. The answer
// is the ten most frequent words as '<word> <count>', count descending,
// then word ascending byte by byte (a word that begins another first).
//
// Design: one pass over the raw bytes, no string allocated per word
// occurrence. While scanning a word its letters fold into an exact
// base-32 packed key: starting from 1, pack = pack*32 + (letter value
// 1..26). Ten letters stay below 2^51, exact in a double, so packed-key
// equality is word equality for words up to 10 letters. A rolling
// low-32 copy of the pack (h32) indexes the table with Fibonacci
// hashing, so no float division is paid per word. An 11th letter seeds
// a 32-bit multiply-xor hash from the packed prefix; hashing continues
// to 48 letters, and longer words hash a sample (first letters, a
// stride, last letters) at flush time. Counts live in an
// open-addressing table over one Float64Array, [key, count] per slot:
// short words key on the positive pack, long words on
// -(hash*4096+len). Long words match only after a full byte compare,
// so no hash collision can merge two different words. If the input
// proves distinct-heavy (over 30% distinct among the first 32768
// words), counting restarts with a radix sort over per-occurrence
// keys, whose sequential passes beat random probes when most words are
// new. The top ten are selected by (count desc, word asc); short-word
// order uses a lexicographic key (base-32 digits left-aligned in 50
// bits) whose numeric order is exactly byte-wise word order.

import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const GOLD = 2654435761; // 0x9E3779B1
// POW32[k] = 32^k = 2^(5k): the sentinel a packed key carries at length k.
const POW32 = [1, 32, 1024, 32768, 1048576, 33554432, 1073741824,
  34359738368, 1099511627776, 35184372088832, 1125899906842624];

// Hash of a word longer than 48 letters, from a sample of its bytes:
// the packed first ten letters seed it, then letters 10..25, every 64th
// letter, and the last 16. Exactness never rests on this hash: table
// matches still compare every byte.
function sampledHash(buf, start, len, pack) {
  const hi = Math.floor(pack / 4294967296);
  const lo = pack - hi * 4294967296;
  let h = (lo ^ Math.imul(hi, GOLD)) >>> 0;
  const end = start + len;
  for (let k = start + 10; k < start + 26; k++) h = Math.imul(h ^ buf[k], GOLD);
  for (let k = start + 26; k < end - 16; k += 64) h = Math.imul(h ^ buf[k], GOLD);
  for (let k = end - 16; k < end; k++) h = Math.imul(h ^ buf[k], GOLD);
  return h >>> 0;
}

// Radix-sort counting for distinct-heavy inputs: one (keyHi, keyLo, off)
// per word occurrence, six 11-bit LSD passes group equal keys, runs are
// counted (long-word groups split by byte equality), top ten selected.
function countRadix(buf) {
  const n = buf.length;
  let capW = 65536;
  let kA = new Uint32Array(capW), kB = new Uint32Array(capW), off = new Uint32Array(capW);
  let W = 0;
  let start = 0, len = 0, pack = 1, hash = 0;
  for (let i = 0; i < n; i++) {
    const c = buf[i];
    if (c > 96) {
      if (len < 10) { pack = pack * 32 + (c - 96); len++; }
      else if (len === 10) {
        const hi = Math.floor(pack / 4294967296);
        const lo = pack - hi * 4294967296;
        hash = Math.imul(((lo ^ Math.imul(hi, GOLD)) >>> 0) ^ c, GOLD);
        len = 11;
      } else if (len < 48) { hash = Math.imul(hash ^ c, GOLD); len++; }
      else len++;
    } else {
      if (len > 0) {
        if (W === capW) {
          capW <<= 1;
          const nA = new Uint32Array(capW), nB = new Uint32Array(capW), nO = new Uint32Array(capW);
          nA.set(kA); nB.set(kB); nO.set(off);
          kA = nA; kB = nB; off = nO;
        }
        if (len <= 10) {
          const hi = Math.floor(pack / 4294967296);
          kA[W] = pack - hi * 4294967296;
          kB[W] = hi;
        } else {
          kA[W] = len <= 48 ? hash >>> 0 : sampledHash(buf, start, len, pack);
          kB[W] = (0x80000000 | len) >>> 0;
        }
        off[W] = start;
        W++;
        len = 0; pack = 1;
      }
      start = i + 1;
    }
  }
  if (len > 0) {
    if (W === capW) {
      capW <<= 1;
      const nA = new Uint32Array(capW), nB = new Uint32Array(capW), nO = new Uint32Array(capW);
      nA.set(kA); nB.set(kB); nO.set(off);
      kA = nA; kB = nB; off = nO;
    }
    if (len <= 10) {
      const hi = Math.floor(pack / 4294967296);
      kA[W] = pack - hi * 4294967296;
      kB[W] = hi;
    } else {
      kA[W] = len <= 48 ? hash >>> 0 : sampledHash(buf, start, len, pack);
      kB[W] = (0x80000000 | len) >>> 0;
    }
    off[W] = start;
    W++;
  }
  if (W === 0) return '';

  let dA = new Uint32Array(capW), dB = new Uint32Array(capW), dO = new Uint32Array(capW);
  const cnt = new Uint32Array(2048);
  for (let pass = 0; pass < 6; pass++) {
    cnt.fill(0);
    if (pass === 0) { for (let j = 0; j < W; j++) cnt[kA[j] & 2047]++; }
    else if (pass === 1) { for (let j = 0; j < W; j++) cnt[(kA[j] >>> 11) & 2047]++; }
    else if (pass === 2) { for (let j = 0; j < W; j++) cnt[((kA[j] >>> 22) | (kB[j] << 10)) & 2047]++; }
    else if (pass === 3) { for (let j = 0; j < W; j++) cnt[(kB[j] >>> 1) & 2047]++; }
    else if (pass === 4) { for (let j = 0; j < W; j++) cnt[(kB[j] >>> 12) & 2047]++; }
    else { for (let j = 0; j < W; j++) cnt[(kB[j] >>> 23) & 2047]++; }
    let sum = 0;
    for (let j = 0; j < 2048; j++) { const t = cnt[j]; cnt[j] = sum; sum += t; }
    if (pass === 0) { for (let j = 0; j < W; j++) { const p = cnt[kA[j] & 2047]++; dA[p] = kA[j]; dB[p] = kB[j]; dO[p] = off[j]; } }
    else if (pass === 1) { for (let j = 0; j < W; j++) { const p = cnt[(kA[j] >>> 11) & 2047]++; dA[p] = kA[j]; dB[p] = kB[j]; dO[p] = off[j]; } }
    else if (pass === 2) { for (let j = 0; j < W; j++) { const p = cnt[((kA[j] >>> 22) | (kB[j] << 10)) & 2047]++; dA[p] = kA[j]; dB[p] = kB[j]; dO[p] = off[j]; } }
    else if (pass === 3) { for (let j = 0; j < W; j++) { const p = cnt[(kB[j] >>> 1) & 2047]++; dA[p] = kA[j]; dB[p] = kB[j]; dO[p] = off[j]; } }
    else if (pass === 4) { for (let j = 0; j < W; j++) { const p = cnt[(kB[j] >>> 12) & 2047]++; dA[p] = kA[j]; dB[p] = kB[j]; dO[p] = off[j]; } }
    else { for (let j = 0; j < W; j++) { const p = cnt[(kB[j] >>> 23) & 2047]++; dA[p] = kA[j]; dB[p] = kB[j]; dO[p] = off[j]; } }
    const tA = kA, tB = kB, tO = off;
    kA = dA; kB = dB; off = dO;
    dA = tA; dB = tB; dO = tO;
  }

  const topCnt = new Uint32Array(10);
  const topOff = new Uint32Array(10);
  const topLen = new Uint32Array(10);
  const topLex = new Float64Array(10);
  let topN = 0;
  let j = 0;
  while (j < W) {
    const a = kA[j], b = kB[j];
    let e = j + 1;
    while (e < W && kA[e] === a && kB[e] === b) e++;
    if (b < 0x80000000) {
      const bl = b > 0 ? 64 - Math.clz32(b) : 32 - Math.clz32(a);
      const l = (bl - 1) / 5;
      const lex = (b * 4294967296 + a - POW32[l]) * POW32[10 - l];
      const cntW = e - j, o = off[j];
      if (!(topN === 10 && (cntW < topCnt[9] || (cntW === topCnt[9] && !(l <= 10 && topLen[9] <= 10 ? lex < topLex[9] : buf.compare(buf, topOff[9], topOff[9] + topLen[9], o, o + l) < 0))))) {
        let pos = topN;
        while (pos > 0) {
          const oc = topCnt[pos - 1];
          if (cntW > oc) { pos--; continue; }
          if (cntW === oc) {
            const less = l <= 10 && topLen[pos - 1] <= 10 ? lex < topLex[pos - 1] : buf.compare(buf, topOff[pos - 1], topOff[pos - 1] + topLen[pos - 1], o, o + l) < 0;
            if (less) { pos--; continue; }
          }
          break;
        }
        const lim = topN < 10 ? topN : 9;
        for (let q = lim; q > pos; q--) {
          topCnt[q] = topCnt[q - 1]; topOff[q] = topOff[q - 1];
          topLen[q] = topLen[q - 1]; topLex[q] = topLex[q - 1];
        }
        topCnt[pos] = cntW; topOff[pos] = o; topLen[pos] = l; topLex[pos] = lex;
        if (topN < 10) topN++;
      }
    } else {
      const l = b & 0x7fffffff;
      const repOff = [];
      const repCnt = [];
      for (let q = j; q < e; q++) {
        const o = off[q];
        let found = -1;
        for (let r = 0; r < repOff.length; r++) {
          if (buf.compare(buf, o, o + l, repOff[r], repOff[r] + l) === 0) { found = r; break; }
        }
        if (found >= 0) repCnt[found]++;
        else { repOff.push(o); repCnt.push(1); }
      }
      for (let r = 0; r < repOff.length; r++) {
        const cntW = repCnt[r], o = repOff[r];
        if (topN === 10 && (cntW < topCnt[9] || (cntW === topCnt[9] && !(buf.compare(buf, topOff[9], topOff[9] + topLen[9], o, o + l) < 0)))) continue;
        let pos = topN;
        while (pos > 0) {
          const oc = topCnt[pos - 1];
          if (cntW > oc) { pos--; continue; }
          if (cntW === oc && buf.compare(buf, topOff[pos - 1], topOff[pos - 1] + topLen[pos - 1], o, o + l) < 0) { pos--; continue; }
          break;
        }
        const lim = topN < 10 ? topN : 9;
        for (let q = lim; q > pos; q--) {
          topCnt[q] = topCnt[q - 1]; topOff[q] = topOff[q - 1];
          topLen[q] = topLen[q - 1]; topLex[q] = topLex[q - 1];
        }
        topCnt[pos] = cntW; topOff[pos] = o; topLen[pos] = l; topLex[pos] = 0;
        if (topN < 10) topN++;
      }
    }
    j = e;
  }

  let out = '';
  for (let t = 0; t < topN; t++) {
    out += buf.toString('latin1', topOff[t], topOff[t] + topLen[t]) + ' ' + topCnt[t] + '\n';
  }
  return out;
}

function run() {
  const inDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

  const names = readdirSync(inDir);
  let inName = '';
  for (let i = 0; i < names.length; i++) {
    if (names[i].endsWith('.in')) { inName = names[i]; break; }
  }
  if (inName === '' && names.length > 0) inName = names[0];
  const caseId = inName.endsWith('.in') ? inName.slice(0, -3) : inName;

  const buf = readFileSync(inDir + '/' + inName);
  const n = buf.length;

  // --- counting table -----------------------------------------------------
  let cap = 8192;
  while (cap < n / 12 && cap < 262144) cap <<= 1;
  let shift = 32 - (31 - Math.clz32(cap));
  let P = new Float64Array(cap * 2); // [key, count] per slot; key 0 = empty
  let tOff = new Uint32Array(cap);
  let distinct = new Int32Array(cap);
  let dCount = 0;
  let words = 0;
  let out = null;

  // Input bytes are only a-z (97..122) and whitespace (9, 10, 13, 32),
  // so c > 96 identifies a letter. `start` always holds the offset just
  // past the last whitespace byte, i.e. the current word's first letter.
  let start = 0, len = 0, pack = 1, h32 = 1, hash = 0;
  for (let i = 0; i < n; i++) {
    const c = buf[i];
    if (c > 96) {
      if (len < 10) {
        const d = c - 96;
        pack = pack * 32 + d;
        h32 = (h32 << 5) | d;
        len++;
      } else if (len === 10) {
        const hi = Math.floor(pack / 4294967296);
        const lo = pack - hi * 4294967296;
        hash = Math.imul(((lo ^ Math.imul(hi, GOLD)) >>> 0) ^ c, GOLD);
        len = 11;
      } else if (len < 48) { hash = Math.imul(hash ^ c, GOLD); len++; }
      else len++;
    } else {
      if (len > 0) {
        words++;
        if (words === 32768 && dCount > 9830) { out = countRadix(buf); break; }
        let key, idx;
        if (len <= 10) {
          key = pack;
          idx = Math.imul(h32, GOLD) >>> shift;
        } else {
          const hu = len <= 48 ? hash >>> 0 : sampledHash(buf, start, len, pack);
          key = -(hu * 4096 + len);
          idx = Math.imul((hu ^ Math.imul(len, GOLD)) >>> 0, GOLD) >>> shift;
        }
        for (;;) {
          const b = idx * 2;
          const k = P[b];
          if (k === 0) {
            P[b] = key; P[b + 1] = 1;
            tOff[idx] = start;
            distinct[dCount++] = idx;
            if (dCount * 20 > cap * 13) {
              const oldP = P, oldOff = tOff, oldDistinct = distinct, oldCount = dCount;
              cap <<= 1; shift--;
              P = new Float64Array(cap * 2);
              tOff = new Uint32Array(cap);
              distinct = new Int32Array(cap);
              dCount = 0;
              for (let q = 0; q < oldCount; q++) {
                const oi = oldDistinct[q], ob = oi * 2, ok = oldP[ob];
                let nidx;
                if (ok > 0) nidx = Math.imul(ok % 4294967296, GOLD) >>> shift;
                else {
                  const ak = -ok;
                  const olen = ak % 4096;
                  const hu = (ak - olen) / 4096;
                  nidx = Math.imul((hu ^ Math.imul(olen, GOLD)) >>> 0, GOLD) >>> shift;
                }
                while (P[nidx * 2] !== 0) nidx = (nidx + 1) & (cap - 1);
                P[nidx * 2] = ok;
                P[nidx * 2 + 1] = oldP[ob + 1];
                tOff[nidx] = oldOff[oi];
                distinct[dCount++] = nidx;
              }
            }
            break;
          }
          if (k === key) {
            if (len <= 10) { P[b + 1]++; break; }
            if (len <= 32) {
              const o2 = tOff[idx];
              let eq = true;
              for (let q = 0; q < len; q++) if (buf[o2 + q] !== buf[start + q]) { eq = false; break; }
              if (eq) { P[b + 1]++; break; }
            } else if (buf.compare(buf, start, start + len, tOff[idx], tOff[idx] + len) === 0) {
              P[b + 1]++; break;
            }
          }
          idx = (idx + 1) & (cap - 1);
        }
        len = 0; pack = 1; h32 = 1;
      }
      start = i + 1;
    }
  }

  if (out === null) {
    // A word at end of input with no whitespace after it.
    if (len > 0) {
      let key, idx;
      if (len <= 10) {
        key = pack;
        idx = Math.imul(h32, GOLD) >>> shift;
      } else {
        const hu = len <= 48 ? hash >>> 0 : sampledHash(buf, start, len, pack);
        key = -(hu * 4096 + len);
        idx = Math.imul((hu ^ Math.imul(len, GOLD)) >>> 0, GOLD) >>> shift;
      }
      for (;;) {
        const b = idx * 2;
        const k = P[b];
        if (k === 0) {
          P[b] = key; P[b + 1] = 1;
          tOff[idx] = start;
          distinct[dCount++] = idx;
          break;
        }
        if (k === key) {
          if (len <= 10) { P[b + 1]++; break; }
          if (len <= 32) {
            const o2 = tOff[idx];
            let eq = true;
            for (let q = 0; q < len; q++) if (buf[o2 + q] !== buf[start + q]) { eq = false; break; }
            if (eq) { P[b + 1]++; break; }
          } else if (buf.compare(buf, start, start + len, tOff[idx], tOff[idx] + len) === 0) {
            P[b + 1]++; break;
          }
        }
        idx = (idx + 1) & (cap - 1);
      }
    }

    // --- top-10 selection ---------------------------------------------------
    const topCnt = new Float64Array(10);
    const topOff = new Uint32Array(10);
    const topLen = new Uint32Array(10);
    const topLex = new Float64Array(10);
    let topN = 0;
    for (let q = 0; q < dCount; q++) {
      const di = distinct[q];
      const key = P[di * 2];
      const cntW = P[di * 2 + 1];
      let l, lex;
      if (key > 0) {
        l = key >= POW32[8] ? (key >= POW32[9] ? 9 : 8) : key >= POW32[4] ? (key >= POW32[6] ? (key >= POW32[7] ? 7 : 6) : (key >= POW32[5] ? 5 : 4)) : (key >= POW32[2] ? (key >= POW32[3] ? 3 : 2) : 1);
        if (key >= POW32[10]) l = 10;
        lex = (key - POW32[l]) * POW32[10 - l];
      } else {
        l = (-key) % 4096;
        lex = 0;
      }
      const o = tOff[di];
      if (topN === 10) {
        const wc = topCnt[9];
        if (cntW < wc) continue;
        if (cntW === wc) {
          const less = l <= 10 && topLen[9] <= 10 ? lex < topLex[9] : buf.compare(buf, topOff[9], topOff[9] + topLen[9], o, o + l) < 0;
          if (!less) continue;
        }
      }
      let pos = topN;
      while (pos > 0) {
        const oc = topCnt[pos - 1];
        if (cntW > oc) { pos--; continue; }
        if (cntW === oc) {
          const less = l <= 10 && topLen[pos - 1] <= 10 ? lex < topLex[pos - 1] : buf.compare(buf, topOff[pos - 1], topOff[pos - 1] + topLen[pos - 1], o, o + l) < 0;
          if (less) { pos--; continue; }
        }
        break;
      }
      const lim = topN < 10 ? topN : 9;
      for (let t = lim; t > pos; t--) {
        topCnt[t] = topCnt[t - 1]; topOff[t] = topOff[t - 1];
        topLen[t] = topLen[t - 1]; topLex[t] = topLex[t - 1];
      }
      topCnt[pos] = cntW; topOff[pos] = o; topLen[pos] = l; topLex[pos] = lex;
      if (topN < 10) topN++;
    }

    out = '';
    for (let t = 0; t < topN; t++) {
      out += buf.toString('latin1', topOff[t], topOff[t] + topLen[t]) + ' ' + topCnt[t] + '\n';
    }
  }

  const outPath = outDir + '/' + caseId + '.out';
  try {
    writeFileSync(outPath, out);
  } catch {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(outPath, out);
  }
}

run();
