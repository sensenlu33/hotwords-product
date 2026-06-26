'use strict';

const fs = require('fs');
const { EventEmitter } = require('events');

/**
 * Tail -f style file data source.
 *
 * Watches a file for appended content using fs.watchFile (polling-based,
 * reliable on Windows) and emits each new complete line as a 'line' event.
 *
 * Handles:
 *   - Appended data (normal case)
 *   - File truncation (size shrinks → reset to new end)
 *   - File (re)creation after deletion
 *   - Partial lines across read boundaries (buffered)
 *
 * Usage:
 *   const tail = new TailSource('/path/to/file.log', { fromStart: false });
 *   tail.on('line', (line) => engine.processLine(line));
 *   tail.on('error', (err) => console.error(err));
 *   await tail.start();
 *   // ... later ...
 *   tail.stop();
 */
class TailSource extends EventEmitter {
  /**
   * @param {string} filePath - absolute or relative path to the file to watch
   * @param {object} [options]
   * @param {boolean} [options.fromStart=false] - read entire file from beginning before tailing
   * @param {number} [options.pollInterval=500] - fs.watchFile poll interval in ms
   */
  constructor(filePath, options = {}) {
    super();
    this._filePath = filePath;
    this._fromStart = !!options.fromStart;
    this._pollInterval = options.pollInterval || 500;

    // State
    this._watching = false;
    this._fd = null;
    this._lastSize = 0;
    this._linesRead = 0;
    this._startedAt = null;
    this._partial = '';  // leftover bytes that don't form a complete line yet
    this._watchHandle = null;
  }

  /**
   * Start tailing the file.
   * If the file doesn't exist yet, waits for it to appear.
   * @returns {Promise<void>}
   */
  async start() {
    if (this._watching) return;

    this._watching = true;
    this._startedAt = new Date();

    // Check if file exists
    if (!fs.existsSync(this._filePath)) {
      // File doesn't exist — will start watching when it appears
      this._lastSize = 0;
    } else {
      // Read initial content
      try {
        const stat = fs.statSync(this._filePath);
        if (this._fromStart) {
          // Read all existing content
          this._lastSize = 0;
        } else {
          // Skip existing content, start from current end
          this._lastSize = stat.size;
        }
      } catch (err) {
        this._lastSize = 0;
      }
    }

    // Start watching
    this._watchHandle = fs.watchFile(
      this._filePath,
      { interval: this._pollInterval },
      this._onFileChange.bind(this)
    );
  }

  /**
   * Stop tailing and clean up.
   */
  stop() {
    this._watching = false;
    if (this._watchHandle) {
      fs.unwatchFile(this._filePath, this._onFileChange);
      this._watchHandle = null;
    }
    if (this._fd !== null) {
      try { fs.closeSync(this._fd); } catch (e) { /* ignore */ }
      this._fd = null;
    }
    this.emit('end', { linesRead: this._linesRead });
  }

  /**
   * Get current tail statistics.
   * @returns {{ filePath: string, watching: boolean, linesRead: number, startedAt: string|null }}
   */
  getStats() {
    return {
      filePath: this._filePath,
      watching: this._watching,
      linesRead: this._linesRead,
      startedAt: this._startedAt ? this._startedAt.toISOString() : null,
    };
  }

  // ---- private ----

  /**
   * fs.watchFile callback — fires when file stat changes.
   * @param {fs.Stats} curr
   * @param {fs.Stats} prev
   */
  _onFileChange(curr, prev) {
    if (!this._watching) return;

    // File deleted?
    if (curr.size === 0 && prev.size > 0) {
      this._lastSize = 0;
      this._partial = '';
      return;
    }

    // File appeared / was created?
    if (curr.size > 0 && this._lastSize === 0 && !fs.existsSync(this._filePath)) {
      return; // wait for it to actually be there
    }

    // File grew — read new bytes
    if (curr.size > this._lastSize) {
      this._readNewBytes(this._lastSize, curr.size);
    } else if (curr.size < this._lastSize) {
      // File truncated — reset
      this._lastSize = 0;
      this._partial = '';
    }
  }

  /**
   * Read bytes from [startOffset, endOffset) and emit complete lines.
   * @param {number} startOffset
   * @param {number} endOffset
   */
  _readNewBytes(startOffset, endOffset) {
    const bytesToRead = endOffset - startOffset;
    if (bytesToRead <= 0) return;

    // Open file if needed
    if (this._fd === null) {
      try {
        this._fd = fs.openSync(this._filePath, 'r');
      } catch (err) {
        this.emit('error', new Error('Cannot open file for reading: ' + err.message));
        return;
      }
    }

    const buf = Buffer.alloc(bytesToRead);
    let bytesRead;
    try {
      bytesRead = fs.readSync(this._fd, buf, 0, bytesToRead, startOffset);
    } catch (err) {
      // File may have been removed or locked — close and retry next tick
      try { fs.closeSync(this._fd); } catch (e) { /* ignore */ }
      this._fd = null;
      return;
    }

    this._lastSize = startOffset + bytesRead;

    if (bytesRead <= 0) return;

    const chunk = buf.toString('utf-8', 0, bytesRead);
    const lines = (this._partial + chunk).split('\n');

    // Last element may be incomplete — save for next read
    this._partial = lines.pop();

    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.length > 0) {
        this._linesRead++;
        this.emit('line', trimmed);
      }
    }
  }
}

module.exports = { TailSource };
