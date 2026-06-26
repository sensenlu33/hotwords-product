'use strict';

/**
 * Top-K tracker using a min-heap.
 *
 * Maintains the K words with the highest frequencies.
 * Equivalent to the C++ priority_queue min-heap in the original project.
 *
 * Uses lazy deletion strategy: when a word's count changes (decreases due
 * to window expiration), the stale entry is skipped when retrieving topK().
 */
class TopKHeap {
  /**
   * @param {number} k - number of top words to track
   */
  constructor(k) {
    this._k = k;
    /** @type {Array<{word: string, count: number}>} - min-heap array */
    this._heap = [];
    /** @type {Map<string, number>} - current known counts for lazy validation */
    this._counts = new Map();
  }

  /**
   * Update (or insert) a word with its new count.
   * @param {string} word
   * @param {number} count - the current total count from FrequencyCounter
   */
  upsert(word, count) {
    this._counts.set(word, count);

    // Check if this word is already in the heap
    const idx = this._heap.findIndex((e) => e.word === word);
    if (idx !== -1) {
      // Word already in heap — just update the stored count (lazy)
      // The heap property might be broken, but it will be fixed on topK()
      this._heap[idx].count = count;
      return;
    }

    // Not in heap — try to insert
    if (this._heap.length < this._k) {
      this._heap.push({ word, count });
      this._siftUp(this._heap.length - 1);
    } else if (count > this._heap[0].count) {
      // Replace the minimum
      this._heap[0] = { word, count };
      this._siftDown(0);
    }
  }

  /**
   * Get the current top-K words sorted by count descending.
   * Performs lazy cleanup of stale entries.
   * @returns {Array<{word: string, count: number}>}
   */
  topK() {
    // Rebuild heap to fix broken heap property from upsert updates
    // and filter out words whose counts have dropped below threshold
    this._rebuild();

    // Return sorted descending
    const sorted = [...this._heap].sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.word.localeCompare(b.word);
    });
    return sorted;
  }

  /**
   * Change K at runtime.
   * @param {number} k
   */
  setK(k) {
    const oldK = this._k;
    this._k = Math.max(1, k);
    // If K increased, rebuild from all counts to recover previously evicted words
    if (this._k > oldK) {
      this._rebuild(true);
    } else {
      this._rebuild(false);
    }
  }

  /**
   * Remove a word from tracking.
   * @param {string} word
   */
  remove(word) {
    this._counts.delete(word);
    const idx = this._heap.findIndex((e) => e.word === word);
    if (idx !== -1) {
      this._heap.splice(idx, 1);
      this._rebuild();
    }
  }

  /**
   * Clear all tracked words.
   */
  clear() {
    this._heap = [];
    this._counts.clear();
  }

  // ---- private ----

  _rebuild(fromAll = false) {
    let valid;
    if (fromAll) {
      // Rebuild from all tracked counts (e.g. when K increases)
      valid = [];
      for (const [word, count] of this._counts) {
        if (count > 0) {
          valid.push({ word, count });
        }
      }
    } else {
      // Collect current valid entries from existing heap
      valid = [];
      for (const entry of this._heap) {
        const currentCount = this._counts.get(entry.word);
        if (currentCount !== undefined && currentCount > 0) {
          valid.push({ word: entry.word, count: currentCount });
        }
      }
    }

    // Rebuild heap from scratch with top K
    this._heap = [];
    valid.sort((a, b) => b.count - a.count);
    for (let i = 0; i < Math.min(this._k, valid.length); i++) {
      this._heap.push(valid[i]);
    }
    // Build min-heap
    for (let i = Math.floor(this._heap.length / 2) - 1; i >= 0; i--) {
      this._siftDown(i);
    }
  }

  _siftUp(idx) {
    const item = this._heap[idx];
    while (idx > 0) {
      const parentIdx = (idx - 1) >> 1;
      if (this._heap[parentIdx].count <= item.count) break;
      this._heap[idx] = this._heap[parentIdx];
      idx = parentIdx;
    }
    this._heap[idx] = item;
  }

  _siftDown(idx) {
    const item = this._heap[idx];
    const half = this._heap.length >> 1;
    while (idx < half) {
      let childIdx = (idx << 1) + 1;
      let child = this._heap[childIdx];
      const rightIdx = childIdx + 1;
      if (rightIdx < this._heap.length && this._heap[rightIdx].count < child.count) {
        childIdx = rightIdx;
        child = this._heap[childIdx];
      }
      if (item.count <= child.count) break;
      this._heap[idx] = child;
      idx = childIdx;
    }
    this._heap[idx] = item;
  }
}

module.exports = { TopKHeap };
