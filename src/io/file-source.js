'use strict';

const fs = require('fs');
const readline = require('readline');
const { EventEmitter } = require('events');

/**
 * File-based data source that reads lines with optional rate-limiting
 * to simulate real-time streaming.
 *
 * Equivalent to the C++ FileDataSource in the original design.
 */
class FileSource extends EventEmitter {
  /**
   * @param {object} options
   * @param {number} [options.speedMultiplier=0] - playback speed multiplier.
   *   0 = as fast as possible (no delay).
   *   1 = real-time based on timestamps in the data.
   *   N = N× real-time speed.
   */
  constructor(options = {}) {
    super();
    this._speedMultiplier = options.speedMultiplier || 0;
    this._paused = false;
    this._aborted = false;
  }

  /**
   * Process a file line by line.
   * @param {string} filePath
   * @returns {Promise<{linesRead: number, duration: number}>}
   */
  async process(filePath) {
    if (!fs.existsSync(filePath)) {
      throw new Error(`File not found: ${filePath}`);
    }

    const startTime = Date.now();
    let linesRead = 0;
    let lastTimestamp = null;

    const fileStream = fs.createReadStream(filePath, { encoding: 'utf-8' });
    const rl = readline.createInterface({
      input: fileStream,
      crlfDelay: Infinity,
    });

    for await (const line of rl) {
      if (this._aborted) break;

      linesRead++;

      // Rate limiting for simulated real-time
      if (this._speedMultiplier > 0 && line.length > 0 && line[0] === '[') {
        const match = /^\[(\d+):(\d+):(\d+)\]/.exec(line);
        if (match) {
          const currentTs = parseInt(match[1]) * 3600 + parseInt(match[2]) * 60 + parseInt(match[3]);
          if (lastTimestamp !== null && currentTs > lastTimestamp) {
            const gapSeconds = (currentTs - lastTimestamp) / this._speedMultiplier;
            await this._sleep(gapSeconds * 1000);
          }
          lastTimestamp = currentTs;
        }
      }

      // Wait if paused
      while (this._paused && !this._aborted) {
        await this._sleep(100);
      }

      this.emit('line', line);
    }

    rl.close();
    fileStream.destroy();

    return {
      linesRead,
      duration: Date.now() - startTime,
    };
  }

  /**
   * Pause the file reading.
   */
  pause() {
    this._paused = true;
  }

  /**
   * Resume the file reading.
   */
  resume() {
    this._paused = false;
  }

  /**
   * Abort the file reading.
   */
  abort() {
    this._aborted = true;
  }

  _sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, Math.min(ms, 1000)));
  }
}

module.exports = { FileSource };
