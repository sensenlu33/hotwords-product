'use strict';

const fs = require('fs');
const path = require('path');

// Default configuration
const DEFAULT_CONFIG = {
  window: {
    size_seconds: 600,
    report_step_seconds: 60,
    top_k: 5,
    min_word_length: 2,
  },
  preprocessing: {
    pos_filter_mode: 'whitelist',
    allowed_pos_prefixes: ['n', 'v', 'i', 'l', 'eng'],
    blocked_pos_tags: ['x', 'm', 'mq', 't', 'f', 's', 'p', 'c', 'u', 'y', 'o', 'w'],
    sensitive_words_file: 'config/sensitive_words.txt',
    filter_single_chars: true,
    filter_pure_numbers: true,
  },
  dictionary: {
    dict_dir: 'dict',
  },
  server: {
    port: 9580,
    host: '0.0.0.0',
  },
  persistence: {
    backend: 'json',
    snapshot_dir: 'data/snapshots',
    auto_snapshot_interval_minutes: 5,
    max_snapshots: 1440,
  },
  trend: {
    enabled: true,
    history_bucket_seconds: 60,
    max_history_buckets: 1440,
    rising_threshold: 0.5,
    falling_threshold: -0.3,
  },
  logging: {
    level: 'info',
    console: true,
  },
};

class AppConfig {
  /**
   * @param {string} [configPath] - path to JSON config file
   */
  constructor(configPath) {
    this._config = this._deepCopy(DEFAULT_CONFIG);
    this._configPath = configPath || null;

    if (configPath) {
      this.load(configPath);
    }
  }

  /**
   * Load and merge configuration from JSON file.
   * @param {string} filePath
   */
  load(filePath) {
    const resolved = path.resolve(filePath);
    if (!fs.existsSync(resolved)) {
      console.warn(`[AppConfig] Config file not found: ${resolved}, using defaults`);
      return;
    }

    try {
      const raw = fs.readFileSync(resolved, 'utf-8');
      const parsed = JSON.parse(raw);
      this._merge(this._config, parsed);
      this._configPath = resolved;
    } catch (err) {
      console.error(`[AppConfig] Failed to parse config: ${err.message}`);
    }
  }

  /**
   * Get a nested config value using dot-separated path.
   * e.g. config.get('window.size_seconds')
   * @param {string} keyPath
   * @returns {*}
   */
  get(keyPath) {
    const keys = keyPath.split('.');
    let obj = this._config;
    for (const k of keys) {
      if (obj == null || typeof obj !== 'object') return undefined;
      obj = obj[k];
    }
    return obj;
  }

  /**
   * Return a read-only view of the entire config.
   * @returns {Readonly<object>}
   */
  getAll() {
    return this._deepCopy(this._config);
  }

  /**
   * Set a nested config value at runtime.
   * @param {string} keyPath - dot-separated path
   * @param {*} value
   */
  set(keyPath, value) {
    const keys = keyPath.split('.');
    let obj = this._config;
    for (let i = 0; i < keys.length - 1; i++) {
      if (!(keys[i] in obj)) obj[keys[i]] = {};
      obj = obj[keys[i]];
    }
    obj[keys[keys.length - 1]] = value;
  }

  /**
   * Resolve a relative-to-config-dir path to absolute.
   * @param {string} relativePath - path relative to the config file directory
   * @returns {string}
   */
  resolvePath(relativePath) {
    if (this._configPath) {
      return path.resolve(path.dirname(this._configPath), relativePath);
    }
    return path.resolve(relativePath);
  }

  // ---- private helpers ----

  _merge(target, source) {
    for (const key of Object.keys(source)) {
      if (
        source[key] &&
        typeof source[key] === 'object' &&
        !Array.isArray(source[key]) &&
        target[key] &&
        typeof target[key] === 'object' &&
        !Array.isArray(target[key])
      ) {
        this._merge(target[key], source[key]);
      } else {
        target[key] = source[key];
      }
    }
  }

  _deepCopy(obj) {
    return JSON.parse(JSON.stringify(obj));
  }
}

module.exports = { AppConfig, DEFAULT_CONFIG };
