'use strict';

const nodejieba = require('nodejieba');
const { PosFilter } = require('./pos-filter');
const { SensitiveFilter } = require('./sensitive-filter');

/**
 * Text preprocessor combining Chinese word segmentation with multiple
 * filter stages: POS filtering, sensitive word filtering, length filtering,
 * and pure-number filtering.
 *
 * Equivalent to the C++ TextPreprocessor class in the original project.
 */
class TextPreprocessor {
  /**
   * @param {object} options
   * @param {string} options.dictDir - path to dictionary directory
   * @param {PosFilter} [options.posFilter]
   * @param {SensitiveFilter} [options.sensitiveFilter]
   * @param {boolean} [options.filterSingleChars=true]
   * @param {boolean} [options.filterPureNumbers=true]
   * @param {number} [options.minWordLength=2] - min Chinese chars (UTF-8 bytes / 3)
   */
  constructor(options = {}) {
    // Initialize nodejieba with dictionary files
    const dictDir = options.dictDir || 'dict';
    try {
      nodejieba.load({
        dict: `${dictDir}/jieba.dict.utf8`,
        hmmDict: `${dictDir}/hmm_model.utf8`,
        userDict: `${dictDir}/user.dict.utf8`,
        idfDict: `${dictDir}/idf.utf8`,
        stopWordDict: `${dictDir}/stop_words.utf8`,
      });
    } catch (err) {
      console.warn(`[TextPreprocessor] Failed to load jieba dicts from "${dictDir}": ${err.message}`);
      console.warn('[TextPreprocessor] Will use default nodejieba dictionary');
    }

    this._posFilter = options.posFilter || new PosFilter();
    this._sensitiveFilter = options.sensitiveFilter || new SensitiveFilter();
    this._filterSingleChars = options.filterSingleChars !== false;
    this._filterPureNumbers = options.filterPureNumbers !== false;
    this._minWordLength = options.minWordLength || 2;

    // Common single-character words that are meaningful (whitelist)
    this._singleCharWhitelist = new Set(['好', '爽', '来', '去', '吃', '喝', '笑', '哭', '爱', '恨']);
  }

  /**
   * Process raw text through the full pipeline:
   *   1. Jieba word segmentation + POS tagging
   *   2. Sensitive word filter
   *   3. POS tag filter
   *   4. Length / single-char filter
   *   5. Pure number filter
   *
   * @param {string} text - raw input text
   * @returns {string[]} cleaned word list
   */
  process(text) {
    if (!text || text.trim().length === 0) {
      return [];
    }

    // Step 1: Jieba tag (word + POS)
    /** @type {Array<{word: string, tag: string}>} */
    let tagged;
    try {
      tagged = nodejieba.tag(text);
    } catch {
      // Fallback: cut without POS tagging
      const words = nodejieba.cut(text);
      tagged = words.map((w) => ({ word: w, tag: 'x' }));
    }

    // Step 2-5: Filter pipeline
    const result = [];
    for (const { word, tag } of tagged) {
      // Step 2: Sensitive word
      if (this._sensitiveFilter.contains(word)) continue;

      // Step 3: POS tag
      if (!this._posFilter.isAllowed(tag)) continue;

      // Step 4: Length filter
      if (this._isTooShort(word)) continue;

      // Step 5: Pure number filter
      if (this._filterPureNumbers && this._isPureNumber(word)) continue;

      result.push(word);
    }

    return result;
  }

  /**
   * Set the POS filter instance.
   * @param {PosFilter} posFilter
   */
  setPosFilter(posFilter) {
    this._posFilter = posFilter;
  }

  /**
   * Set the sensitive filter instance.
   * @param {SensitiveFilter} sensitiveFilter
   */
  setSensitiveFilter(sensitiveFilter) {
    this._sensitiveFilter = sensitiveFilter;
  }

  // ---- private ----

  _isTooShort(word) {
    if (!word || word.length === 0) return true;
    if (!this._filterSingleChars) return false;

    // JavaScript string length counts characters, not bytes.
    // A single Chinese character is length 1 in JS.
    // The min_word_length config controls the minimum number of characters.
    if (word.length < this._minWordLength) {
      // Check single-char whitelist — allow certain meaningful single chars
      if (word.length === 1 && this._singleCharWhitelist.has(word)) return false;
      return true;
    }

    return false;
  }

  _isPureNumber(word) {
    // Match pure numbers (including decimals)
    return /^[\d.]+$/.test(word) && word.length < 6;
  }
}

module.exports = { TextPreprocessor };
