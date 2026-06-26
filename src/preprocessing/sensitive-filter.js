'use strict';

const fs = require('fs');

/**
 * Sensitive word filter.
 *
 * Loads sensitive words from a text file (one word per line, UTF-8).
 * If the file is missing, the filter is a no-op.
 *
 * Equivalent to the C++ unordered_set<string> SENSITIVE_WORDS in the original project.
 */
class SensitiveFilter {
  /**
   * @param {string} [filePath] - path to sensitive words file
   */
  constructor(filePath) {
    /** @type {Set<string>} */
    this._words = new Set();
    if (filePath) {
      this.load(filePath);
    }
  }

  /**
   * Load sensitive words from file.
   * @param {string} filePath
   */
  load(filePath) {
    try {
      if (!fs.existsSync(filePath)) {
        console.warn(`[SensitiveFilter] File not found: ${filePath}`);
        return;
      }
      const content = fs.readFileSync(filePath, 'utf-8');
      const lines = content.split(/\r?\n/);
      this._words.clear();
      for (const line of lines) {
        const word = line.trim();
        if (word && !word.startsWith('#')) {
          this._words.add(word);
        }
      }
    } catch (err) {
      console.error(`[SensitiveFilter] Failed to load: ${err.message}`);
    }
  }

  /**
   * Add words programmatically.
   * @param {string[]} words
   */
  addWords(words) {
    for (const w of words) this._words.add(w);
  }

  /**
   * Check if a word is in the sensitive list.
   * @param {string} word
   * @returns {boolean}
   */
  contains(word) {
    return this._words.has(word);
  }

  /**
   * Number of sensitive words loaded.
   * @returns {number}
   */
  size() {
    return this._words.size;
  }
}

module.exports = { SensitiveFilter };
