# Fastest Top-10 Word Frequency Sprint in Node

[![make.fun bounty](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![rank](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/usb-star001/top10-word-frequency/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![reward](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/usb-star001/top10-word-frequency/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)

Entry for the make.fun bounty [Fastest Top-10 Word Frequency Sprint in Node](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636): read the case text from `/input/<id>.in`, write the ten most frequent words to `/output/<id>.out` as `<word> <count>`, count descending then word ascending. Program: `main.ts` (Node 22, standard library only).

## Design

- **One byte pass, zero per-occurrence strings.** The input is read once as a `Buffer` and scanned byte by byte; a word is a run of bytes `a`–`z` (the kit guarantees no other byte but spaces, tabs, LFs and CRs occurs).
- **Exact packed keys.** While scanning, letters fold into a base-32 packed key (`pack = pack*32 + letterValue`, starting from 1). Ten letters stay below 2^51, exact in a double, so packed-key equality is word equality for words up to 10 letters — no string is ever built or hashed per occurrence.
- **Division-free indexing.** A rolling low-32 copy of the pack indexes an open-addressing table with Fibonacci hashing; the table is one `Float64Array` of `[key, count]` slots (positive pack for short words, `-(hash*4096+len)` for long words), so one probe touches one cache line.
- **Long words stay exact.** An 11th letter seeds a multiply-xor hash from the packed prefix (full hash to 48 letters, sampled hash beyond). A table match still compares every byte, so no hash collision — including the kit's engineered FNV/djb2/sdbm/Murmur collision pairs — can merge two different words. Counts are full-width (past 65,535) and words up to 3,000 letters with 2,999-letter shared prefixes are handled.
- **Radix fallback for distinct-heavy inputs.** If over 30% of the first 32,768 words are distinct, counting restarts with a 6-pass 11-bit radix sort over per-occurrence keys; sequential passes beat random probes when most words are new.
- **Exact top-10.** Selection orders by count descending, then word ascending byte by byte (prefix words first). Short-word ties compare a lexicographic key (base-32 digits left-aligned in 50 bits) whose numeric order is exactly byte-wise word order; ties at the 10th place are resolved by that order, never by first appearance.

## Verification

Cross-checked byte-for-byte against a naive reference counter (regex split + `Map` + full sort) on **34 corpora, all exact, each run twice with identical output**:

- the 4 kit examples (brief sample, edges, fewer-than-ten, 1.37 MB practice);
- 30 generated corpora mirroring the hidden-test shapes: 702 short words with counts straddling 65,535; 38,400 distinct words all tied at count 3; 88,000 distinct words mostly occurring once; a 25,000-distinct single line; thirty words tied at 2,600 with prefix traps (`ab`, `aba`, `abaa`, `abab`, …); seven distinct words with counts up to 131,074; prose with `constructor` ranked 5th; engineered FNV-1a collision pairs (same length, same first/last letters); mixed whitespace runs ending on an answer word with no trailing whitespace; long-word families sharing 2,999-letter prefixes up to 3,000 letters; Zipf and uniform random corpora; a 25 MB stress input; and a boundary-alignment stress (word lengths 1–24, whitespace runs 1–5).

## Timings

Median in-process CPU per run on the build machine, entry vs the house-reference approach (latin1 text, slice words, count in a `Map`, keep best ten), same buffers, interleaved rounds:

| Case | Entry | Reference | Ratio |
| --- | ---: | ---: | ---: |
| Practice 1.37 MB / 209,644 words / 20,001 distinct | 19.6 ms | 56.9 ms | 0.35× |
| Short words, counts past 65,535 (0.53 MB) | 5.0 ms | 19.5 ms | 0.26× |
| Tie at 2,600 (1.86 MB) | 22.4 ms | 71.7 ms | 0.31× |
| 88,000 distinct (0.77 MB, radix path) | 21.8 ms | 47.3 ms | 0.46× |
| Seven distinct, 430k words (1.16 MB) | 20.5 ms | 39.2 ms | 0.52× |
| Long words to 3,000 letters (3.14 MB) | 37.2 ms | 41.0 ms | 0.91× |
| All ten cases combined | — | — | 0.56× |

Every case runs far inside the 1.5 s per-case cap including Node startup. Live dev leaderboard at build time (2026-12-15): rank 1–3 at 0 µs net (under the 10 ms clock tick), rank 3 reward bar 0 µs, rank 10 at 22.8 ms; 7,801 passing entries.
