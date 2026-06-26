'use strict';

const { FrequencyCounter } = require('./frequency-counter');
const { SlidingWindow } = require('./sliding-window');
const { TopKHeap } = require('./topk-heap');
const { TrendAnalyzer } = require('./trend-analyzer');
const { TextPreprocessor } = require('../preprocessing/text-preprocessor');
const { TimestampParser } = require('../io/timestamp-parser');
const { EventEmitter } = require('events');

/**
 * Core hot word analysis engine.
 *
 * Orchestrates the full pipeline:
 *   ingest → SlidingWindow.add → expire → FrequencyCounter → TopKHeap
 *          → (report interval) → emit 'report' event
 *
 * Equivalent to the C++ HotWordSystem / HotWordAnalyzer in the original project.
 */
class HotWordEngine extends EventEmitter {
  /**
   * @param {object} config - AppConfig instance
   */
  constructor(config) {
    super();

    /** @type {import('../config/app-config').AppConfig} */
    this._config = config;

    // Core data structures
    this._counter = new FrequencyCounter();
    this._window = new SlidingWindow();
    this._topK = new TopKHeap(config.get('window.top_k'));
    this._parser = new TimestampParser();

    // Preprocessing
    this._preprocessor = new TextPreprocessor({
      dictDir: config.get('dictionary.dict_dir'),
      filterSingleChars: config.get('preprocessing.filter_single_chars'),
      filterPureNumbers: config.get('preprocessing.filter_pure_numbers'),
      minWordLength: config.get('window.min_word_length'),
    });

    // Trend analysis
    this._trendAnalyzer = null;
    if (config.get('trend.enabled')) {
      this._trendAnalyzer = new TrendAnalyzer({
        bucketSeconds: config.get('trend.history_bucket_seconds'),
        maxBuckets: config.get('trend.max_history_buckets'),
        risingThreshold: config.get('trend.rising_threshold'),
        fallingThreshold: config.get('trend.falling_threshold'),
      });
    }

    // State
    this._windowSize = config.get('window.size_seconds');
    this._reportStep = config.get('window.report_step_seconds');
    this._nextReportTime = this._reportStep;
    this._currentTime = 0;
    this._elapsedTime = 0;  // video-relative seconds (0 = video start)
    this._linesProcessed = 0;
    this._linesIngested = 0;
    this._startTime = Date.now();
    this._paused = false;
  }

  /**
   * Ingest a single parsed data record.
   * @param {number} timestampSeconds - parsed timestamp
   * @param {string} rawText - the text content to process
   */
  ingest(timestampSeconds, rawText) {
    if (this._paused) return;

    this._linesIngested++;
    this._currentTime = timestampSeconds;
    this._elapsedTime = timestampSeconds;  // video-relative seconds, always 0-based

    // 1. Preprocess text (segmentation + filtering)
    const words = this._preprocessor.process(rawText);
    if (words.length === 0) return;

    // 2. Check if we need to generate reports for elapsed time steps
    while (this._currentTime >= this._nextReportTime) {
      this._generateReport(this._nextReportTime);
      this._nextReportTime += this._reportStep;
    }

    // 3. Expire old data from window
    const threshold = timestampSeconds - this._windowSize;
    this._window.expireBefore(threshold, (evictedWords) => {
      for (const w of evictedWords) {
        this._counter.decrement(w);
        const newCount = this._counter.get(w);
        if (newCount > 0) {
          this._topK.upsert(w, newCount);
        } else {
          this._topK.remove(w);
        }
      }
    });

    // 4. Add new data to window
    this._window.add(timestampSeconds, words);

    // 5. Update frequency counter and top-K
    for (const w of words) {
      this._counter.increment(w);
      this._topK.upsert(w, this._counter.get(w));
    }
  }

  /**
   * Process a single line of input (parse + ingest).
   * @param {string} line - raw input line
   * @returns {boolean} true if the line was successfully ingested
   */
  processLine(line) {
    this._linesProcessed++;
    const parsed = this._parser.parse(line);
    if (!parsed || parsed.content.length === 0) return false;
    this.ingest(parsed.timestampSeconds, parsed.content);
    return true;
  }

  /**
   * Get current top-K hot words.
   * @param {number} [k] - override K (uses config default if omitted)
   * @returns {{words: Array<{word: string, count: number, rank: number}>, windowStart: string, windowEnd: string, topK: number}}
   */
  getHotWords(k) {
    const actualK = k || this._config.get('window.top_k');
    // Temporarily adjust K if different
    if (actualK !== this._topK._k) {
      this._topK.setK(actualK);
    }
    const topWords = this._topK.topK().slice(0, actualK);

    const oldest = this._window.oldestTimestamp() != null
      ? this._window.oldestTimestamp()
      : Math.max(0, this._currentTime - this._windowSize);
    const newest = this._window.newestTimestamp() != null
      ? this._window.newestTimestamp()
      : Math.max(0, this._currentTime);

    return {
      words: topWords.map((w, i) => ({ ...w, rank: i + 1 })),
      windowStart: TimestampParser.format(oldest),
      windowEnd: TimestampParser.format(newest),
      windowSizeSeconds: this._windowSize,
      topK: actualK,
    };
  }

  /**
   * Get current system statistics.
   * @returns {object}
   */
  getStats() {
    const uptime = Math.floor((Date.now() - this._startTime) / 1000);
    return {
      uptime_seconds: uptime,
      lines_processed: this._linesProcessed,
      lines_ingested: this._linesIngested,
      unique_words: this._counter.size(),
      window_records: this._window.size(),
      window_total_words: this._window.totalWords(),
      trend_buckets: this._trendAnalyzer ? this._trendAnalyzer.size() : 0,
      paused: this._paused,
    };
  }

  /**
   * Get trend data.
   * @returns {object}
   */
  getTrends() {
    if (!this._trendAnalyzer) {
      return { rising: [], falling: [] };
    }
    return this._trendAnalyzer.getTrends();
  }

  /**
   * Get trend for a specific word.
   * @param {string} word
   * @param {number} [lookback=10]
   * @returns {object}
   */
  getWordTrend(word, lookback = 10) {
    if (!this._trendAnalyzer) {
      return { slope: 0, direction: 'stable', dataPoints: [], confidence: 0 };
    }
    return this._trendAnalyzer.analyze(word, lookback);
  }

  /**
   * Query historical hot words for a specific time range.
   * @param {number} startSec - start of range in seconds
   * @param {number} endSec - end of range in seconds
   * @param {number} [k=10]
   * @returns {{words: Array, rangeStart: string, rangeEnd: string, availableRange: object}}
   */
  queryHistory(startSec, endSec, k = 10) {
    if (!this._trendAnalyzer) {
      return { words: [], rangeStart: '', rangeEnd: '', availableRange: { start: null, end: null } };
    }
    const words = this._trendAnalyzer.queryRange(startSec, endSec, k);
    const available = this._trendAnalyzer.getTimeRange();
    return {
      words,
      rangeStart: TimestampParser.format(startSec),
      rangeEnd: TimestampParser.format(endSec),
      availableRange: {
        start: available.start,
        end: available.end,
        startStr: available.start != null ? TimestampParser.format(available.start) : null,
        endStr: available.end != null ? TimestampParser.format(available.end) : null,
        bucketCount: available.bucketCount,
      },
    };
  }

  /**
   * Take a complete snapshot of current state.
   * @returns {object}
   */
  takeSnapshot() {
    return {
      timestamp: new Date().toISOString(),
      currentTime: this._currentTime,
      currentTimeStr: TimestampParser.format(this._currentTime),
      windowSize: this._windowSize,
      hotWords: this.getHotWords(),
      stats: this.getStats(),
      windowRecords: this._window.snapshot(),
    };
  }

  /**
   * Set window size at runtime.
   * @param {number} seconds
   */
  setWindowSize(seconds) {
    if (seconds < 1) throw new Error('Window size must be >= 1 second');
    this._windowSize = seconds;
    // Trigger immediate expiry with new threshold
    const threshold = this._currentTime - this._windowSize;
    this._window.expireBefore(threshold, (evictedWords) => {
      for (const w of evictedWords) {
        this._counter.decrement(w);
        const newCount = this._counter.get(w);
        if (newCount > 0) {
          this._topK.upsert(w, newCount);
        } else {
          this._topK.remove(w);
        }
      }
    });
    this.emit('window-changed', { size_seconds: seconds });
  }

  /**
   * Pause processing.
   */
  pause() {
    this._paused = true;
    this.emit('paused');
  }

  /**
   * Reset all engine state: clear counter, window, topK, trends, timeline.
   */
  reset() {
    this._counter.clear();
    this._window = new SlidingWindow();
    this._topK.clear();
    if (this._trendAnalyzer) {
      this._trendAnalyzer.clear();
    }
    this._currentTime = 0;
    this._elapsedTime = 0;
    this._nextReportTime = this._reportStep;
    this._linesProcessed = 0;
    this._linesIngested = 0;
    this.emit('reset');
  }

  /**
   * Resume processing.
   */
  resume() {
    this._paused = false;
    this.emit('resumed');
  }

  /**
   * Finalize processing: generate any remaining reports.
   * Reports are snapped to the actual last data timestamp, not to the
   * next report step boundary — this keeps trend buckets aligned to the
   * real data range.
   */
  finalize() {
    if (this._window.size() > 0) {
      // Use the actual last data time, not the artificial next report step
      const lastTime = this._window.newestTimestamp() || this._currentTime;
      if (lastTime >= this._nextReportTime - this._reportStep) {
        this._generateReport(lastTime);
      }
    }
  }

  // ---- private ----

  _generateReport(reportTime) {
    // Expire old data at this report time
    const threshold = reportTime - this._windowSize;
    this._window.expireBefore(threshold, (evictedWords) => {
      for (const w of evictedWords) {
        this._counter.decrement(w);
        const newCount = this._counter.get(w);
        if (newCount > 0) {
          this._topK.upsert(w, newCount);
        } else {
          this._topK.remove(w);
        }
      }
    });

    const hotWords = this.getHotWords();

    // Record trend snapshot
    if (this._trendAnalyzer) {
      const allFreq = this._counter.entries().map(([word, count]) => ({ word, count }));
      this._trendAnalyzer.recordSnapshot(reportTime, allFreq);
    }

    // Emit report event
    const report = {
      time: reportTime,
      timeStr: TimestampParser.format(reportTime),
      ...hotWords,
    };
    this.emit('report', report);
  }
}

module.exports = { HotWordEngine };
