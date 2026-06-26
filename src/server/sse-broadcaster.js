'use strict';

/**
 * Server-Sent Events broadcaster.
 *
 * Manages multiple SSE client connections and broadcasts events
 * to all connected clients. Thread-safe (single-threaded Node.js event loop).
 *
 * Equivalent to the C++ SSEBroadcaster in the original design.
 */
class SSEBroadcaster {
  constructor() {
    /** @type {Set<import('http').ServerResponse>} */
    this._clients = new Set();
  }

  /**
   * Add a client connection.
   * @param {import('http').ServerResponse} res
   */
  addClient(res) {
    this._clients.add(res);
    res.on('close', () => {
      this._clients.delete(res);
    });
  }

  /**
   * Broadcast an SSE event to all connected clients.
   * @param {string} event - event name
   * @param {object} data - JSON-serializable data
   */
  broadcast(event, data) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

    for (const client of this._clients) {
      try {
        client.write(payload);
      } catch {
        this._clients.delete(client);
      }
    }
  }

  /**
   * Number of connected clients.
   * @returns {number}
   */
  get clientCount() {
    return this._clients.size;
  }

  /**
   * Close all connections.
   */
  close() {
    for (const client of this._clients) {
      try {
        client.end();
      } catch {
        // ignore
      }
    }
    this._clients.clear();
  }
}

module.exports = { SSEBroadcaster };
