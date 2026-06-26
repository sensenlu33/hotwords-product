'use strict';

/**
 * REST API route handlers for the hot words system.
 *
 * Equivalent to the C++ ApiHandlers in the original design.
 */

/**
 * Register all API routes on the Express app.
 * @param {import('express').Application} app
 * @param {import('../core/hotword-engine').HotWordEngine} engine
 * @param {import('./sse-broadcaster').SSEBroadcaster} sse
 * @param {import('../persistence/snapshot-store').SnapshotStore} [snapshotStore]
 */
function registerApiRoutes(app, engine, sse, snapshotStore, tailContext) {
  // === Hot Words ===

  /**
   * GET /api/v1/hotwords
   * Get current top-K hot words. Query params: ?k=10
   */
  app.get('/api/v1/hotwords', (req, res) => {
    try {
      const k = req.query.k ? parseInt(req.query.k, 10) : undefined;
      const result = engine.getHotWords(k);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // === Trends ===

  /**
   * GET /api/v1/trends
   * Get rising and falling trends.
   */
  app.get('/api/v1/trends', (req, res) => {
    try {
      // Multi-word mode: ?multi=word1,word2&buckets=100
      if (req.query.multi) {
        const words = req.query.multi.split(',').map((w) => w.trim()).filter(Boolean);
        const buckets = req.query.buckets ? parseInt(req.query.buckets, 10) : 100;
        if (words.length === 0 || !engine._trendAnalyzer) {
          res.json({ timePoints: [], series: {}, videoDurationSec: 0 });
          return;
        }
        // Append live counter data at the exact elapsed time so the chart
        // extends to the video's last danmaku timestamp (no bucket quantisation).
        const elapsed = engine._elapsedTime || engine._currentTime || 0;
        if (elapsed > 0) {
          const freqMap = new Map(engine._counter.entries());
          const result2 = engine._trendAnalyzer.getMultiWordTrends(
            words, buckets, elapsed, freqMap
          );
          res.json(result2);
          return;
        }

        const result = engine._trendAnalyzer.getMultiWordTrends(words, buckets);
        res.json(result);
        return;
      }
      const result = engine.getTrends();
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * GET /api/v1/trends/:word
   * Get trend analysis for a specific word. Query: ?lookback=20
   */
  app.get('/api/v1/trends/:word', (req, res) => {
    try {
      const lookback = req.query.lookback ? parseInt(req.query.lookback, 10) : 10;
      const result = engine.getWordTrend(req.params.word, lookback);
      res.json({ word: req.params.word, ...result });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // === History Query ===

  /**
   * GET /api/v1/history
   * Query hot words for a specific time range.
   * Query params: start (seconds), end (seconds), k (default 10)
   */
  app.get('/api/v1/history', (req, res) => {
    try {
      const startSec = req.query.start ? parseInt(req.query.start, 10) : 0;
      const endSec = req.query.end ? parseInt(req.query.end, 10) : 999999;
      const k = req.query.k ? parseInt(req.query.k, 10) : 10;
      const result = engine.queryHistory(startSec, endSec, k);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // === Window Configuration ===

  /**
   * GET /api/v1/window
   * Get current window configuration.
   */
  app.get('/api/v1/window', (req, res) => {
    try {
      const stats = engine.getStats();
      const hotWords = engine.getHotWords();
      res.json({
        size_seconds: engine._windowSize,
        report_step_seconds: engine._reportStep,
        top_k: hotWords.topK,
        window_start: hotWords.windowStart,
        window_end: hotWords.windowEnd,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * PUT /api/v1/window
   * Update window configuration. Body: { size_seconds?, top_k? }
   */
  app.put('/api/v1/window', (req, res) => {
    try {
      const { size_seconds, top_k } = req.body;
      if (size_seconds !== undefined) {
        engine.setWindowSize(parseInt(size_seconds, 10));
      }
      if (top_k !== undefined) {
        engine._topK.setK(parseInt(top_k, 10));
      }
      res.json({
        size_seconds: engine._windowSize,
        top_k: engine._topK._k,
      });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // === Snapshots ===

  if (snapshotStore) {
    /**
     * GET /api/v1/snapshots
     * List available snapshots. Query: ?limit=50
     */
    app.get('/api/v1/snapshots', (req, res) => {
      try {
        const limit = req.query.limit ? parseInt(req.query.limit, 10) : 50;
        const snapshots = snapshotStore.list(limit);
        res.json({ snapshots });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    });

    /**
     * GET /api/v1/snapshots/:id
     * Load a specific snapshot.
     */
    app.get('/api/v1/snapshots/:id', (req, res) => {
      try {
        const snapshot = snapshotStore.load(req.params.id);
        if (!snapshot) {
          res.status(404).json({ error: 'Snapshot not found' });
          return;
        }
        res.json(snapshot);
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    });

    /**
     * POST /api/v1/snapshots
     * Manually create a snapshot now.
     */
    app.post('/api/v1/snapshots', (req, res) => {
      try {
        const snapshot = engine.takeSnapshot();
        const id = snapshotStore.save(snapshot);
        res.json({ id, snapshot });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    });
  }

  // === System Stats ===

  /**
   * GET /api/v1/stats
   * Get system statistics.
   */
  app.get('/api/v1/stats', (req, res) => {
    try {
      const stats = engine.getStats();
      const memUsage = process.memoryUsage();
      res.json({
        ...stats,
        memory: {
          rss_mb: Math.round(memUsage.rss / 1024 / 1024 * 100) / 100,
          heap_used_mb: Math.round(memUsage.heapUsed / 1024 / 1024 * 100) / 100,
          heap_total_mb: Math.round(memUsage.heapTotal / 1024 / 1024 * 100) / 100,
        },
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // === Pause / Resume ===

  /**
   * POST /api/v1/pause
   */
  app.post('/api/v1/pause', (req, res) => {
    engine.pause();
    res.json({ status: 'paused' });
  });

  /**
   * POST /api/v1/resume
   */
  app.post('/api/v1/resume', (req, res) => {
    engine.resume();
    res.json({ status: 'running' });
  });

  // === Health Check ===

  /**
   * GET /health
   */
  app.get('/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString(), sse_clients: sse.clientCount });
  });

  // === SSE Event Stream ===

  /**
   * GET /api/v1/events
   * Server-Sent Events stream for real-time updates.
   */
  app.get('/api/v1/events', (req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*',
      'X-Accel-Buffering': 'no',
    });

    // Send initial connection event
    res.write(`event: connected\ndata: ${JSON.stringify({ status: 'ok' })}\n\n`);

    sse.addClient(res);
  });

  // === Config ===

  /**
   * GET /api/v1/config
   * Get current configuration (safe subset).
   */
  app.get('/api/v1/config', (req, res) => {
    try {
      res.json({
        window: {
          size_seconds: engine._windowSize,
          report_step_seconds: engine._reportStep,
          top_k: engine._topK._k,
        },
        paused: engine._paused,
        sse_clients: sse.clientCount,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // === Bilibili Danmaku Fetch ===

  /**
   * POST /api/v1/fetch
   * Fetch danmaku from a B站 video URL and feed into the engine.
   * Body: { url: string }
   */
  app.post('/api/v1/fetch', async (req, res) => {
    try {
      const { url } = req.body;
      if (!url) { res.status(400).json({ error: '缺少 bilibili URL' }); return; }

      const { fetchBilibiliDanmaku } = require('../../scripts/fetch-bilibili');
      const result = await fetchBilibiliDanmaku(url);

      if (!result || result.danmakuCount === 0) {
        res.json({ error: '该视频没有弹幕数据', ...result });
        return;
      }

      // Feed into engine (async, don't block response)
      res.json({
        success: true,
        ...result,
        message: `已获取 ${result.danmakuCount} 条弹幕，文件: ${result.file}`,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * GET /api/v1/fetch/status
   * Check if a fetched danmaku file path is available for loading.
   * Query: ?path=xxx
   */
  app.get('/api/v1/fetch/status', (req, res) => {
    try {
      const filePath = req.query.path;
      if (!filePath) { res.json({ exists: false }); return; }
      const fs = require('fs');
      const exists = fs.existsSync(filePath);
      const size = exists ? fs.statSync(filePath).size : 0;
      res.json({ exists, size, path: filePath });
    } catch {
      res.json({ exists: false });
    }
  });

  /**
   * POST /api/v1/load
   * Load a fetched file into the engine for live analysis.
   * Body: { path: string }
   */
  app.post('/api/v1/load', async (req, res) => {
    try {
      const { path: filePath } = req.body;
      if (!filePath) { res.status(400).json({ error: '缺少文件路径' }); return; }
      const fs = require('fs');
      if (!fs.existsSync(filePath)) { res.status(404).json({ error: '文件不存在' }); return; }

      // Clear engine before loading new video data
      engine.reset();

      // Load in background
      const { FileSource } = require('../io/file-source');
      const source = new FileSource({ speedMultiplier: 0 });
      let count = 0;
      source.on('line', (line) => { engine.processLine(line); count++; });
      const startMs = Date.now();
      source.process(filePath).then(() => {
        engine.finalize();
        console.log(`  📂 加载完成: ${filePath} → ${count} 行, ${((Date.now() - startMs) / 1000).toFixed(1)}s`);
      });

      res.json({ success: true, message: '开始加载数据...' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // === Tail File Monitor ===

  /**
   * POST /api/v1/tail/start
   * Start tailing a file (like tail -f). New lines are fed into the engine.
   * Body: { path: string, fromStart?: boolean }
   */
  app.post('/api/v1/tail/start', async (req, res) => {
    try {
      const { path: filePath, fromStart } = req.body;
      if (!filePath) { res.status(400).json({ error: '缺少文件路径' }); return; }

      // Stop existing tail if any
      if (tailContext && tailContext.source) {
        tailContext.source.stop();
        tailContext.source = null;
      }

      const { TailSource } = require('../io/tail-source');
      const tail = new TailSource(filePath, { fromStart: !!fromStart });

      tail.on('line', (line) => {
        engine.processLine(line);
      });

      tail.on('error', (err) => {
        console.error(`[tail] 错误: ${err.message}`);
        sse.broadcast('tail_error', { message: err.message });
      });

      tail.on('end', (stats) => {
        console.log(`[tail] 已停止: ${filePath} → ${stats.linesRead} 行`);
        engine.finalize();
        sse.broadcast('tail_status', { active: false, ...stats });
      });

      await tail.start();
      tailContext.source = tail;

      console.log(`📡 开始监控: ${filePath}`);

      res.json({
        success: true,
        file: filePath,
        message: `已开始监控 ${filePath}`,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * POST /api/v1/tail/stop
   * Stop the active tail.
   */
  app.post('/api/v1/tail/stop', (req, res) => {
    try {
      if (tailContext && tailContext.source) {
        tailContext.source.stop();
        tailContext.source = null;
        engine.finalize();
        res.json({ success: true, message: '监控已停止' });
        console.log('📡 监控已停止');
      } else {
        res.json({ success: false, message: '没有正在运行的监控' });
      }
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * GET /api/v1/tail/status
   * Get current tail monitoring status.
   */
  app.get('/api/v1/tail/status', (req, res) => {
    try {
      if (tailContext && tailContext.source) {
        const stats = tailContext.source.getStats();
        res.json({ active: stats.watching, ...stats });
      } else {
        res.json({ active: false });
      }
    } catch (err) {
      res.json({ active: false });
    }
  });
}

module.exports = { registerApiRoutes };
