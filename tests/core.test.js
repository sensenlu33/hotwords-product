'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert');

// ── FrequencyCounter ──
const { FrequencyCounter } = require('../src/core/frequency-counter');

describe('FrequencyCounter', () => {
  it('should start empty', () => {
    const fc = new FrequencyCounter();
    assert.strictEqual(fc.size(), 0);
  });

  it('should increment new words', () => {
    const fc = new FrequencyCounter();
    fc.increment('hello');
    assert.strictEqual(fc.get('hello'), 1);
    assert.strictEqual(fc.size(), 1);
  });

  it('should increment existing words', () => {
    const fc = new FrequencyCounter();
    fc.increment('hello');
    fc.increment('hello');
    assert.strictEqual(fc.get('hello'), 2);
  });

  it('should decrement and remove at zero', () => {
    const fc = new FrequencyCounter();
    fc.increment('hello');
    fc.decrement('hello');
    assert.strictEqual(fc.get('hello'), 0);
    assert.strictEqual(fc.size(), 0);
  });

  it('should not go below zero on decrement', () => {
    const fc = new FrequencyCounter();
    fc.decrement('nonexistent');
    assert.strictEqual(fc.get('nonexistent'), 0);
  });

  it('should return entries snapshot', () => {
    const fc = new FrequencyCounter();
    fc.increment('a');
    fc.increment('b');
    fc.increment('a');
    const entries = fc.entries();
    assert.strictEqual(entries.length, 2);
  });
});

// ── SlidingWindow ──
const { SlidingWindow } = require('../src/core/sliding-window');

describe('SlidingWindow', () => {
  it('should start empty', () => {
    const sw = new SlidingWindow();
    assert.strictEqual(sw.size(), 0);
    assert.strictEqual(sw.isEmpty(), true);
  });

  it('should add records', () => {
    const sw = new SlidingWindow();
    sw.add(100, ['hello', 'world']);
    assert.strictEqual(sw.size(), 1);
    assert.strictEqual(sw.totalWords(), 2);
  });

  it('should expire old records', () => {
    const sw = new SlidingWindow();
    const evicted = [];
    sw.add(100, ['a']);
    sw.add(200, ['b']);
    sw.add(300, ['c']);
    sw.expireBefore(250, (words) => evicted.push(...words));
    assert.strictEqual(sw.size(), 1);
    assert.deepStrictEqual(evicted, ['a', 'b']);
  });

  it('should return correct timestamps', () => {
    const sw = new SlidingWindow();
    sw.add(100, ['a']);
    sw.add(300, ['b']);
    assert.strictEqual(sw.oldestTimestamp(), 100);
    assert.strictEqual(sw.newestTimestamp(), 300);
  });
});

// ── TopKHeap ──
const { TopKHeap } = require('../src/core/topk-heap');

describe('TopKHeap', () => {
  it('should track top K words', () => {
    const heap = new TopKHeap(3);
    heap.upsert('a', 5);
    heap.upsert('b', 3);
    heap.upsert('c', 8);
    heap.upsert('d', 6);
    const top = heap.topK();
    assert.strictEqual(top.length, 3);
    assert.strictEqual(top[0].word, 'c');
    assert.strictEqual(top[0].count, 8);
  });

  it('should handle fewer than K items', () => {
    const heap = new TopKHeap(5);
    heap.upsert('a', 3);
    heap.upsert('b', 1);
    assert.strictEqual(heap.topK().length, 2);
  });

  it('should update existing word counts', () => {
    const heap = new TopKHeap(3);
    heap.upsert('a', 5);
    heap.upsert('a', 10);
    const top = heap.topK();
    assert.strictEqual(top[0].word, 'a');
    assert.strictEqual(top[0].count, 10);
  });

  it('should remove words', () => {
    const heap = new TopKHeap(3);
    heap.upsert('a', 5);
    heap.upsert('b', 3);
    heap.remove('a');
    assert.strictEqual(heap.topK().length, 1);
  });

  it('should change K at runtime', () => {
    const heap = new TopKHeap(2);
    heap.upsert('a', 5);
    heap.upsert('b', 3);
    heap.upsert('c', 8);
    heap.setK(3);
    assert.strictEqual(heap.topK().length, 3);
  });
});

// ── TimestampParser ──
const { TimestampParser } = require('../src/io/timestamp-parser');

describe('TimestampParser', () => {
  it('should parse valid timestamp', () => {
    const parser = new TimestampParser();
    const result = parser.parse('[01:30:45] hello world');
    assert.ok(result);
    assert.strictEqual(result.timestampSeconds, 1 * 3600 + 30 * 60 + 45);
    assert.strictEqual(result.content, 'hello world');
  });

  it('should return null for missing timestamp', () => {
    const parser = new TimestampParser();
    assert.strictEqual(parser.parse('no timestamp here'), null);
  });

  it('should handle empty content after timestamp', () => {
    const parser = new TimestampParser();
    const result = parser.parse('[00:00:01] ');
    assert.ok(result);
    assert.strictEqual(result.content, '');
  });
});

// ── PosFilter ──
const { PosFilter } = require('../src/preprocessing/pos-filter');

describe('PosFilter', () => {
  it('should whitelist allowed POS tags', () => {
    const pf = new PosFilter({ mode: 'whitelist', allowedPrefixes: ['n', 'v'] });
    assert.strictEqual(pf.isAllowed('n'), true);
    assert.strictEqual(pf.isAllowed('nr'), true);
    assert.strictEqual(pf.isAllowed('v'), true);
    assert.strictEqual(pf.isAllowed('x'), false);
    assert.strictEqual(pf.isAllowed('a'), false);
  });

  it('should blacklist blocked POS tags', () => {
    const pf = new PosFilter({ mode: 'blacklist', blockedTags: ['x', 'm'] });
    assert.strictEqual(pf.isAllowed('n'), true);
    assert.strictEqual(pf.isAllowed('x'), false);
    assert.strictEqual(pf.isAllowed('m'), false);
  });
});

// ── SensitiveFilter ──
const { SensitiveFilter } = require('../src/preprocessing/sensitive-filter');

describe('SensitiveFilter', () => {
  it('should filter sensitive words', () => {
    const sf = new SensitiveFilter();
    sf.addWords(['bad', 'evil']);
    assert.strictEqual(sf.contains('bad'), true);
    assert.strictEqual(sf.contains('good'), false);
  });

  it('should start empty', () => {
    const sf = new SensitiveFilter();
    assert.strictEqual(sf.size(), 0);
  });
});

// ── TrendAnalyzer ──
const { TrendAnalyzer } = require('../src/core/trend-analyzer');

describe('TrendAnalyzer', () => {
  it('should detect rising trend', () => {
    const ta = new TrendAnalyzer({ bucketSeconds: 60, risingThreshold: 0.5, fallingThreshold: -0.3 });
    // Simulate rising word
    for (let i = 0; i < 10; i++) {
      const freq = [{ word: 'test', count: i * 2 + 2 }];
      ta.recordSnapshot(i * 60, freq);
    }
    const result = ta.analyze('test', 10);
    assert.strictEqual(result.direction, 'rising');
    assert.ok(result.slope > 0);
  });

  it('should detect falling trend', () => {
    const ta = new TrendAnalyzer({ bucketSeconds: 60, risingThreshold: 0.5, fallingThreshold: -0.3 });
    for (let i = 0; i < 10; i++) {
      const freq = [{ word: 'test', count: 20 - i * 2 }];
      ta.recordSnapshot(i * 60, freq);
    }
    const result = ta.analyze('test', 10);
    assert.strictEqual(result.direction, 'falling');
    assert.ok(result.slope < 0);
  });

  it('should handle words with no history', () => {
    const ta = new TrendAnalyzer();
    const result = ta.analyze('unknown', 10);
    assert.strictEqual(result.direction, 'stable');
    assert.strictEqual(result.slope, 0);
  });
});

// ── AppConfig ──
const { AppConfig } = require('../src/config/app-config');

describe('AppConfig', () => {
  it('should use defaults when no file', () => {
    const config = new AppConfig();
    assert.strictEqual(config.get('window.size_seconds'), 600);
    assert.strictEqual(config.get('window.top_k'), 5);
  });

  it('should get nested values', () => {
    const config = new AppConfig();
    assert.strictEqual(config.get('preprocessing.pos_filter_mode'), 'whitelist');
  });

  it('should set values at runtime', () => {
    const config = new AppConfig();
    config.set('window.top_k', 20);
    assert.strictEqual(config.get('window.top_k'), 20);
  });

  it('should return undefined for unknown keys', () => {
    const config = new AppConfig();
    assert.strictEqual(config.get('nonexistent.key'), undefined);
  });
});

// ── SnapshotStore ──
const { SnapshotStore } = require('../src/persistence/snapshot-store');
const fs = require('fs');
const path = require('path');
const os = require('os');

describe('SnapshotStore', () => {
  it('should save and load snapshots', () => {
    const tmpDir = path.join(os.tmpdir(), 'hotwords-test-' + Date.now());
    const store = new SnapshotStore(tmpDir);

    const snap = { test: true, value: 42 };
    const id = store.save(snap);
    assert.ok(id);

    const loaded = store.load(id);
    assert.ok(loaded);
    assert.strictEqual(loaded.value, 42);

    // Cleanup
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('should list snapshots', async () => {
    const tmpDir = path.join(os.tmpdir(), 'hotwords-test2-' + Date.now());
    const store = new SnapshotStore(tmpDir);
    store.save({ a: 1 });
    // Wait to ensure different timestamp IDs
    await new Promise((r) => setTimeout(r, 1100));
    store.save({ b: 2 });

    const list = store.list();
    assert.strictEqual(list.length, 2);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
