'use strict';

const express = require('express');
const path = require('path');
const { registerApiRoutes } = require('./api-handlers');
const { SSEBroadcaster } = require('./sse-broadcaster');

/**
 * HTTP server wrapping Express.
 *
 * Serves the REST API and the web dashboard static files.
 * Equivalent to the C++ HttpServer in the original design.
 */
class HttpServer {
  /**
   * @param {object} options
   * @param {number} options.port - HTTP port
   * @param {string} options.host - bind address
   * @param {import('../core/hotword-engine').HotWordEngine} options.engine
   * @param {import('../persistence/snapshot-store').SnapshotStore} [options.snapshotStore]
   * @param {string} [options.webDir] - path to web/ static files dir
   */
  constructor(options) {
    this._port = options.port || 9580;
    this._host = options.host || '0.0.0.0';
    this._engine = options.engine;
    this._snapshotStore = options.snapshotStore || null;
    this._webDir = options.webDir || path.join(__dirname, '..', '..', 'web');

    this._app = express();
    this._sse = new SSEBroadcaster();
    this._server = null;
    this._tailContext = { source: null }; // mutable ref for tail API

    this._setupMiddleware();
    this._setupRoutes();

    // Wire engine events to SSE
    this._setupEngineEvents();
  }

  /**
   * Start the HTTP server.
   * @returns {Promise<void>}
   */
  start() {
    return new Promise((resolve, reject) => {
      this._server = this._app.listen(this._port, this._host, () => {
        console.log(`\n🌐 HTTP 服务已启动: http://${this._host}:${this._port}`);
        console.log(`📊 Web 仪表盘: http://localhost:${this._port}`);
        console.log(`📡 SSE 事件流: http://localhost:${this._port}/api/v1/events`);
        console.log(`💚 健康检查:   http://localhost:${this._port}/health\n`);
        resolve();
      });
      this._server.on('error', reject);
    });
  }

  /**
   * Stop the HTTP server.
   */
  stop() {
    this._sse.close();
    if (this._server) {
      this._server.close();
      this._server = null;
    }
  }

  /**
   * Get the Express app (for testing).
   * @returns {import('express').Application}
   */
  getApp() {
    return this._app;
  }

  /**
   * Get the SSE broadcaster.
   * @returns {SSEBroadcaster}
   */
  getSSE() {
    return this._sse;
  }

  /**
   * Start tailing a file and feeding lines into the engine.
   * @param {string} filePath
   * @returns {Promise<void>}
   */
  async startTail(filePath) {
    if (this._tailContext.source) {
      this._tailContext.source.stop();
      this._tailContext.source = null;
    }
    const { TailSource } = require('../io/tail-source');
    const tail = new TailSource(filePath);
    tail.on('line', (line) => { this._engine.processLine(line); });
    tail.on('error', (err) => {
      console.error(`[tail] 错误: ${err.message}`);
      this._sse.broadcast('tail_error', { message: err.message });
    });
    tail.on('end', (stats) => {
      console.log(`[tail] 已停止: ${filePath} → ${stats.linesRead} 行`);
      this._engine.finalize();
      this._sse.broadcast('tail_status', { active: false, ...stats });
    });
    await tail.start();
    this._tailContext.source = tail;
    console.log(`📡 CLI 自动监控: ${filePath}`);
  }

  // ---- private ----

  _setupMiddleware() {
    this._app.use(express.json());
    this._app.use(express.urlencoded({ extended: false }));

    // CORS
    this._app.use((req, res, next) => {
      res.header('Access-Control-Allow-Origin', '*');
      res.header('Access-Control-Allow-Methods', 'GET, PUT, POST, DELETE, OPTIONS');
      res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      if (req.method === 'OPTIONS') {
        res.sendStatus(200);
        return;
      }
      next();
    });

    // Request logging
    this._app.use((req, res, next) => {
      const start = Date.now();
      res.on('finish', () => {
        const ms = Date.now() - start;
        if (req.path !== '/api/v1/events') {
          console.log(`  ${req.method} ${req.path} → ${res.statusCode} (${ms}ms)`);
        }
      });
      next();
    });
  }

  _setupRoutes() {
    // API routes
    registerApiRoutes(this._app, this._engine, this._sse, this._snapshotStore, this._tailContext);

    // Static web dashboard files — never cache (dev mode)
    const webDir = this._webDir;
    this._app.use(express.static(webDir, {
      setHeaders: function (res) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
      },
    }));

    // SPA fallback: serve index.html for all other routes (Express 5 syntax)
    this._app.get('/{*path}', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.sendFile(path.join(webDir, 'index.html'));
    });
  }

  _setupEngineEvents() {
    // Forward engine report events to SSE
    this._engine.on('report', (report) => {
      this._sse.broadcast('hotwords', report);

      // Also broadcast trend data
      const trends = this._engine.getTrends();
      if (trends.rising.length > 0 || trends.falling.length > 0) {
        this._sse.broadcast('trends', trends);
      }

      // Broadcast stats
      this._sse.broadcast('stats', this._engine.getStats());
    });

    this._engine.on('window-changed', (data) => {
      this._sse.broadcast('window_change', data);
    });

    this._engine.on('paused', () => {
      this._sse.broadcast('status', { status: 'paused' });
    });

    this._engine.on('resumed', () => {
      this._sse.broadcast('status', { status: 'running' });
    });
  }
}

module.exports = { HttpServer };
