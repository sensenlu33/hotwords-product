'use strict';

const { TimestampParser } = require('../io/timestamp-parser');

/**
 * Trend analyzer that tracks word frequency history and computes
 * rising/falling trends using simple linear regression.
 *
 * Equivalent to the planned C++ TrendAnalyzer in the original design.
 */
class TrendAnalyzer {
  /**
   * @param {object} options
   * @param {number} options.bucketSeconds - seconds per history bucket (default 60)
   * @param {number} options.maxBuckets - max number of buckets to retain (default 1440 = 24h)
   * @param {number} options.risingThreshold - slope above which a word is considered "rising"
   * @param {number} options.fallingThreshold - slope below which a word is considered "falling"
   */
  constructor(options = {}) {
    this._bucketSeconds = options.bucketSeconds || 60;
    this._maxBuckets = options.maxBuckets || 1440;
    this._risingThreshold = options.risingThreshold || 0.5;
    this._fallingThreshold = options.fallingThreshold || -0.3;

    /**
     * Array of { time: number, freqMap: Map<string, number> }
     * @type {Array<{time: number, freqMap: Map<string, number>}>}
     */
    this._history = [];
  }

  /**
   * Record a frequency snapshot at a given time.
   * @param {number} timeSeconds - absolute timestamp in seconds
   * @param {Array<{word: string, count: number}>} hotwords - all current word frequencies
   */
  recordSnapshot(timeSeconds, hotwords) {
    // Bucket timestamp to the configured granularity
    const bucketTime = Math.floor(timeSeconds / this._bucketSeconds) * this._bucketSeconds;

    // Check if we already have a bucket for this time
    const last = this._history.length > 0 ? this._history[this._history.length - 1] : null;

    if (last && last.time === bucketTime) {
      // Update existing bucket
      for (const { word, count } of hotwords) {
        last.freqMap.set(word, count);
      }
    } else {
      // Create new bucket
      const freqMap = new Map();
      for (const { word, count } of hotwords) {
        freqMap.set(word, count);
      }
      this._history.push({ time: bucketTime, freqMap });

      // Trim old buckets
      while (this._history.length > this._maxBuckets) {
        this._history.shift();
      }
    }
  }

  /**
   * Analyze trend for a specific word using linear regression over history.
   * @param {string} word
   * @param {number} [lookbackBuckets=10] - number of recent buckets to analyze
   * @returns {{ slope: number, direction: string, dataPoints: Array<{time: number, count: number}>, confidence: number }}
   */
  analyze(word, lookbackBuckets = 10) {
    const points = [];
    const start = Math.max(0, this._history.length - lookbackBuckets);

    for (let i = start; i < this._history.length; i++) {
      const bucket = this._history[i];
      const count = bucket.freqMap.get(word) || 0;
      points.push({ time: bucket.time, count });
    }

    if (points.length < 2) {
      return { slope: 0, direction: 'stable', dataPoints: points, confidence: 0 };
    }

    // Simple linear regression: y = a + b * x
    // where x = bucket index, y = count
    const n = points.length;
    let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
    for (let i = 0; i < n; i++) {
      sumX += i;
      sumY += points[i].count;
      sumXY += i * points[i].count;
      sumXX += i * i;
    }

    const denominator = n * sumXX - sumX * sumX;
    const slope = denominator !== 0 ? (n * sumXY - sumX * sumY) / denominator : 0;

    // R-squared for confidence
    const meanY = sumY / n;
    let ssRes = 0, ssTot = 0;
    for (let i = 0; i < n; i++) {
      const predicted = slope * i + (sumY - slope * sumX) / n;
      ssRes += (points[i].count - predicted) ** 2;
      ssTot += (points[i].count - meanY) ** 2;
    }
    const rSquared = ssTot !== 0 ? 1 - ssRes / ssTot : 0;

    let direction = 'stable';
    if (slope > this._risingThreshold) direction = 'rising';
    else if (slope < this._fallingThreshold) direction = 'falling';

    return { slope, direction, dataPoints: points, confidence: Math.max(0, rSquared) };
  }

  /**
   * Get the top N fastest-rising words.
   * @param {number} [n=5]
   * @returns {Array<{word: string, slope: number, direction: string}>}
   */
  fastestRising(n = 5) {
    return this._rankBySlope(n, true);
  }

  /**
   * Get the top N fastest-falling words.
   * @param {number} [n=5]
   * @returns {Array<{word: string, slope: number, direction: string}>}
   */
  fastestFalling(n = 5) {
    return this._rankBySlope(n, false);
  }

  /**
   * Get all words that are currently trending up or down.
   * @returns {{ rising: Array, falling: Array }}
   */
  getTrends() {
    return {
      rising: this.fastestRising(10),
      falling: this.fastestFalling(10),
    };
  }

  /**
   * Number of history buckets.
   * @returns {number}
   */
  size() {
    return this._history.length;
  }

  /**
   * Query top-K hot words for a specific time range.
   * Aggregates word counts across all buckets within [startSec, endSec].
   * @param {number} startSec - start of range in seconds
   * @param {number} endSec - end of range in seconds
   * @param {number} [k=10] - number of top words to return
   * @returns {Array<{word: string, count: number, rank: number}>}
   */
  queryRange(startSec, endSec, k = 10) {
    const agg = new Map();
    let bucketCount = 0;
    for (const bucket of this._history) {
      if (bucket.time >= startSec && bucket.time <= endSec) {
        bucketCount++;
        for (const [word, count] of bucket.freqMap) {
          agg.set(word, (agg.get(word) || 0) + count);
        }
      }
    }
    const sorted = [];
    for (const [word, count] of agg) {
      sorted.push({ word, count });
    }
    sorted.sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.word.localeCompare(b.word);
    });
    return sorted.slice(0, k).map((w, i) => ({ ...w, rank: i + 1 }));
  }

  /**
   * Get multi-word trend data for ECharts visualization.
   * Returns time points and per-word frequency series.
   * @param {string[]} words - array of words to query
   * @param {number} [bucketCount=100] - max number of recent buckets to include
   * @param {number} [elapsedSec=0] - video-relative timestamp of the live counter data
   * @param {Map<string, number>} [currentFreqMap] - word→count map from the live engine counter
   * @returns {{ timePoints: Array<{sec:number,label:string}>, series: Object<string,number[]>, videoDurationSec: number }}
   */
  getMultiWordTrends(words, bucketCount = 100, elapsedSec = 0, currentFreqMap = null) {
    const buckets = this._history.slice(-bucketCount);
    if (buckets.length === 0 && (!currentFreqMap || elapsedSec <= 0)) {
      return { timePoints: [], series: {}, videoDurationSec: 0 };
    }

    // 1. All completed history snapshots (bucket-aligned by recordSnapshot)
    const timePoints = buckets.map((b) => ({
      sec: b.time,
      label: TimestampParser.format(b.time),
    }));

    const series = {};
    for (const word of words) {
      series[word] = buckets.map((b) => b.freqMap.get(word) || 0);
    }

    // 2. Append the live in-progress data at the exact elapsed time.
    //    Use the raw timestamp (not bucket-aligned) so the data point lands
    //    at the video's actual last moment instead of being quantised to an
    //    earlier bucket boundary. No gap-fill needed — this IS the endpoint.
    if (elapsedSec > 0 && currentFreqMap) {
      const lastHistorySec = timePoints.length > 0 ? timePoints[timePoints.length - 1].sec : -1;
      if (elapsedSec > lastHistorySec) {
        timePoints.push({ sec: elapsedSec, label: TimestampParser.format(elapsedSec) });
        for (const word of words) {
          series[word].push(currentFreqMap.get(word) || 0);
        }
      } else if (elapsedSec === lastHistorySec) {
        // Same timestamp → replace with fresher live data
        for (const word of words) {
          series[word][series[word].length - 1] = currentFreqMap.get(word) || 0;
        }
      }
    }

    // 3. videoDurationSec = last data point (may be the live point)
    const videoDurationSec = timePoints.length > 0
      ? timePoints[timePoints.length - 1].sec
      : 0;

    return { timePoints, series, videoDurationSec };
  }

  /**
   * Get the time range of available history.
   * @returns {{start: number|null, end: number|null, bucketCount: number}}
   */
  getTimeRange() {
    if (this._history.length === 0) return { start: null, end: null, bucketCount: 0 };
    return {
      start: this._history[0].time,
      end: this._history[this._history.length - 1].time,
      bucketCount: this._history.length,
    };
  }

  /**
   * Clear all history.
   */
  clear() {
    this._history = [];
  }

  // ---- private ----

  _rankBySlope(n, rising) {
    if (this._history.length < 2) return [];

    // Collect all words from recent buckets
    const wordSet = new Set();
    const recent = this._history.slice(-10);
    for (const bucket of recent) {
      for (const word of bucket.freqMap.keys()) {
        wordSet.add(word);
      }
    }

    // Compute slope for each word
    const results = [];
    for (const word of wordSet) {
      const { slope, direction } = this.analyze(word, 10);
      if (rising && direction === 'rising') {
        results.push({ word, slope, direction });
      } else if (!rising && direction === 'falling') {
        results.push({ word, slope, direction });
      }
    }

    // Sort by slope (descending for rising, ascending for falling)
    results.sort((a, b) => rising ? b.slope - a.slope : a.slope - b.slope);
    return results.slice(0, n);
  }
}

module.exports = { TrendAnalyzer };
