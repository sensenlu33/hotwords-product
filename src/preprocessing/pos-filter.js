'use strict';

/**
 * Part-of-speech tag filter.
 *
 * Supports two modes:
 * - 'whitelist': only keep words whose POS tag starts with an allowed prefix
 * - 'blacklist': filter out words whose POS tag is in the blocked list
 *
 * Equivalent to the POS filtering logic in the original C++ project.
 */
class PosFilter {
  /**
   * @param {object} options
   * @param {'whitelist'|'blacklist'} options.mode
   * @param {string[]} [options.allowedPrefixes] - for whitelist mode
   * @param {string[]} [options.blockedTags] - for blacklist mode
   */
  constructor(options = {}) {
    this._mode = options.mode || 'whitelist';
    this._allowedPrefixes = options.allowedPrefixes || ['n', 'v', 'i', 'l', 'eng'];
    this._blockedTags = new Set(options.blockedTags || [
      'x', 'm', 'mq', 't', 'f', 's', 'p', 'c', 'u', 'y', 'o', 'w',
    ]);
  }

  /**
   * Check if a POS tag should be kept.
   * @param {string} tag - POS tag from jieba (e.g. "n", "nr", "v", "x")
   * @returns {boolean}
   */
  isAllowed(tag) {
    if (!tag) return false;

    if (this._mode === 'whitelist') {
      return this._allowedPrefixes.some((prefix) => tag.startsWith(prefix));
    }

    // blacklist mode
    return !this._blockedTags.has(tag);
  }

  /**
   * Change filter mode at runtime.
   * @param {'whitelist'|'blacklist'} mode
   */
  setMode(mode) {
    this._mode = mode;
  }
}

module.exports = { PosFilter };
