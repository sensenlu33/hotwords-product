'use strict';

/**
 * Parse timestamp from a line of input.
 *
 * Supports formats:
 *   [HH:MM:SS] text...
 *   [MM:SS] text...        (hour defaults to 0)
 *
 * Equivalent to the regex-based parser in the original C++ project.
 */
class TimestampParser {
  constructor() {
    // Pre-compiled regex: matches [HH:MM:SS] or [MM:SS] at line start
    this._regex = /^\[(\d{1,2}):(\d{1,2}):(\d{1,2})\]/;
    this._regexShort = /^\[(\d{1,2}):(\d{1,2})\]/;
  }

  /**
   * Attempt to parse a timestamp from a line.
   * @param {string} line
   * @returns {{timeStr: string, content: string, timestampSeconds: number}|null}
   *   - timeStr: raw timestamp string including brackets
   *   - content: remaining text after timestamp
   *   - timestampSeconds: parsed timestamp in total seconds
   *   Returns null if no timestamp found.
   */
  parse(line) {
    if (!line || line.length < 6 || line[0] !== '[') {
      return null;
    }

    let match = this._regex.exec(line);
    if (match) {
      const h = parseInt(match[1], 10);
      const m = parseInt(match[2], 10);
      const s = parseInt(match[3], 10);
      const timeStr = match[0];
      const content = line.substring(match[0].length).trim();
      return {
        timeStr,
        content,
        timestampSeconds: h * 3600 + m * 60 + s,
      };
    }

    // Try short format [MM:SS]
    match = this._regexShort.exec(line);
    if (match) {
      const m = parseInt(match[1], 10);
      const s = parseInt(match[2], 10);
      const timeStr = match[0];
      const content = line.substring(match[0].length).trim();
      return {
        timeStr,
        content,
        timestampSeconds: m * 60 + s,
      };
    }

    return null;
  }

  /**
   * Format seconds since midnight to [HH:MM:SS] string.
   * @param {number} totalSeconds
   * @returns {string}
   */
  static format(totalSeconds) {
    const sec = Math.max(0, totalSeconds); // clamp negative to 0
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return `[${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}]`;
  }
}

module.exports = { TimestampParser };
