'use strict';

const fs = require('fs');
const path = require('path');

/**
 * JSON file-based snapshot store.
 *
 * Saves window snapshots as JSON files organized by date directories.
 * Supports listing and loading past snapshots.
 *
 * Equivalent to the C++ JSONSnapshotStore in the original design.
 */
class SnapshotStore {
  /**
   * @param {string} baseDir - directory to store snapshots in
   */
  constructor(baseDir) {
    this._baseDir = path.resolve(baseDir);
    if (!fs.existsSync(this._baseDir)) {
      fs.mkdirSync(this._baseDir, { recursive: true });
    }
  }

  /**
   * Save a snapshot to a JSON file.
   * @param {object} snapshot - the snapshot object from HotWordEngine.takeSnapshot()
   * @returns {string} the snapshot ID (filename without extension)
   */
  save(snapshot) {
    const now = new Date();
    const dateDir = path.join(
      this._baseDir,
      `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`
    );
    if (!fs.existsSync(dateDir)) {
      fs.mkdirSync(dateDir, { recursive: true });
    }

    const id = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
    const filePath = path.join(dateDir, `${id}.json`);

    fs.writeFileSync(filePath, JSON.stringify(snapshot, null, 2), 'utf-8');
    return id;
  }

  /**
   * Load a snapshot by ID.
   * @param {string} id - in format "HHMMSS" or "YYYYMMDD/HHMMSS"
   * @returns {object|null} the snapshot object or null if not found
   */
  load(id) {
    let filePath;
    if (id.includes('/')) {
      filePath = path.join(this._baseDir, `${id}.json`);
    } else {
      // Search all date directories for this ID
      const dirs = this._listDateDirs();
      for (const dir of dirs) {
        const candidate = path.join(this._baseDir, dir, `${id}.json`);
        if (fs.existsSync(candidate)) {
          filePath = candidate;
          break;
        }
      }
    }

    if (!filePath || !fs.existsSync(filePath)) return null;

    try {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    } catch {
      return null;
    }
  }

  /**
   * List all available snapshot IDs.
   * @param {number} [limit=50] - max number to return
   * @returns {Array<{id: string, date: string, time: string, path: string}>}
   */
  list(limit = 50) {
    const results = [];
    const dateDirs = this._listDateDirs().sort().reverse();

    for (const dir of dateDirs) {
      if (results.length >= limit) break;
      const dirPath = path.join(this._baseDir, dir);
      let files;
      try {
        files = fs.readdirSync(dirPath).filter((f) => f.endsWith('.json'));
      } catch {
        continue;
      }
      files.sort().reverse();
      for (const file of files) {
        if (results.length >= limit) break;
        const id = file.replace('.json', '');
        results.push({
          id: `${dir}/${id}`,
          date: `${dir.substring(0, 4)}-${dir.substring(4, 6)}-${dir.substring(6, 8)}`,
          time: `${id.substring(0, 2)}:${id.substring(2, 4)}:${id.substring(4, 6)}`,
          path: path.join(dirPath, file),
        });
      }
    }
    return results;
  }

  /**
   * Delete old snapshots exceeding max count.
   * @param {number} maxKeep
   */
  prune(maxKeep) {
    const all = this.list(Number.MAX_SAFE_INTEGER);
    if (all.length <= maxKeep) return 0;

    let deleted = 0;
    const toDelete = all.slice(maxKeep);
    for (const snap of toDelete) {
      try {
        fs.unlinkSync(snap.path);
        deleted++;
      } catch {
        // ignore
      }
    }

    // Remove empty date directories
    for (const dir of this._listDateDirs()) {
      const dirPath = path.join(this._baseDir, dir);
      try {
        const remaining = fs.readdirSync(dirPath).filter((f) => f.endsWith('.json'));
        if (remaining.length === 0) fs.rmdirSync(dirPath);
      } catch {
        // ignore
      }
    }

    return deleted;
  }

  // ---- private ----

  _listDateDirs() {
    try {
      return fs.readdirSync(this._baseDir).filter((f) => {
        const full = path.join(this._baseDir, f);
        return /^\d{8}$/.test(f) && fs.statSync(full).isDirectory();
      });
    } catch {
      return [];
    }
  }
}

module.exports = { SnapshotStore };
