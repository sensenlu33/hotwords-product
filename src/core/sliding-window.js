'use strict';

/**
 * Time-based sliding window manager.
 *
 * Stores records as { ts: number, words: string[] } in an array.
 * Uses a moving head pointer to avoid O(n) shift() operations.
 * Equivalent to the C++ deque<WordRecord> in the original project.
 */
class SlidingWindow {
  constructor() {
    /** @type {Array<{ts: number, words: string[]}>} */
    this._buffer = [];
    /** @type {number} - index of the first valid entry */
    this._head = 0;
  }

  /**
   * Add a record to the window.
   * @param {number} ts - timestamp in seconds
   * @param {string[]} words - words extracted at this timestamp
   */
  add(ts, words) {
    if (words.length === 0) return;
    this._buffer.push({ ts, words });
  }

  /**
   * Expire records whose timestamp is strictly before `threshold`.
   * Calls `onExpire(words)` for each evicted record so the caller can
   * decrement the frequency counter.
   *
   * @param {number} threshold - timestamps < threshold are expired
   * @param {function(string[]):void} onExpire - called with evicted words
   * @returns {number} number of records expired
   */
  expireBefore(threshold, onExpire) {
    let expired = 0;
    while (this._head < this._buffer.length) {
      const record = this._buffer[this._head];
      if (record.ts >= threshold) break;
      if (onExpire && record.words.length > 0) {
        onExpire(record.words);
      }
      this._head++;
      expired++;
    }
    this._compact();
    return expired;
  }

  /**
   * @returns {number|null} timestamp of the oldest record, or null if empty
   */
  oldestTimestamp() {
    if (this.isEmpty()) return null;
    return this._buffer[this._head].ts;
  }

  /**
   * @returns {number|null} timestamp of the newest record, or null if empty
   */
  newestTimestamp() {
    if (this.isEmpty()) return null;
    return this._buffer[this._buffer.length - 1].ts;
  }

  /**
   * Number of records currently in window.
   * @returns {number}
   */
  size() {
    return this._buffer.length - this._head;
  }

  /**
   * @returns {boolean}
   */
  isEmpty() {
    return this.size() <= 0;
  }

  /**
   * Total number of words across all records in window.
   * @returns {number}
   */
  totalWords() {
    let total = 0;
    for (let i = this._head; i < this._buffer.length; i++) {
      total += this._buffer[i].words.length;
    }
    return total;
  }

  /**
   * Return a snapshot of all records currently in the window.
   * @returns {Array<{ts: number, words: string[]}>}
   */
  snapshot() {
    return this._buffer.slice(this._head);
  }

  // ---- private ----

  /**
   * Compact the buffer when head grows too large, to reclaim memory.
   */
  _compact() {
    if (this._head > 1000) {
      this._buffer = this._buffer.slice(this._head);
      this._head = 0;
    }
  }
}

module.exports = { SlidingWindow };
