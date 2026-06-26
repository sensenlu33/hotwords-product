'use strict';

/**
 * O(1) word frequency counter backed by a Map.
 *
 * Equivalent to the C++ unordered_map<string, int> in the original project.
 */
class FrequencyCounter {
  constructor() {
    /** @type {Map<string, number>} */
    this._map = new Map();
  }

  /**
   * Increment count for a word. O(1) amortized.
   * @param {string} word
   */
  increment(word) {
    this._map.set(word, (this._map.get(word) || 0) + 1);
  }

  /**
   * Decrement count for a word. Removes entry if count reaches 0. O(1).
   * @param {string} word
   */
  decrement(word) {
    const count = this._map.get(word);
    if (count === undefined) return;
    if (count <= 1) {
      this._map.delete(word);
    } else {
      this._map.set(word, count - 1);
    }
  }

  /**
   * Get current count of a word. O(1).
   * @param {string} word
   * @returns {number}
   */
  get(word) {
    return this._map.get(word) || 0;
  }

  /**
   * Number of unique words tracked.
   * @returns {number}
   */
  size() {
    return this._map.size;
  }

  /**
   * Check if a word is tracked.
   * @param {string} word
   * @returns {boolean}
   */
  has(word) {
    return this._map.has(word);
  }

  /**
   * Return a snapshot of all word→count entries.
   * @returns {Array<[string, number]>}
   */
  entries() {
    return Array.from(this._map.entries());
  }

  /**
   * Iterate over all entries.
   * @returns {Iterator<[string, number]>}
   */
  [Symbol.iterator]() {
    return this._map[Symbol.iterator]();
  }

  /**
   * Reset all counts.
   */
  clear() {
    this._map.clear();
  }
}

module.exports = { FrequencyCounter };
