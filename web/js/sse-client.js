/**
 * Server-Sent Events client with automatic reconnection.
 *
 * Connects to /api/v1/events and dispatches events to registered handlers.
 */
class SSEClient {
  constructor(url = '/api/v1/events') {
    this._url = url;
    this._eventSource = null;
    /** @type {Map<string, Set<Function>>} */
    this._handlers = new Map();
    this._reconnectTimeout = null;
    this._reconnectDelay = 2000;
    this._maxReconnectDelay = 30000;
  }

  /**
   * Connect to the SSE stream.
   */
  connect() {
    if (this._eventSource) this.disconnect();

    this._eventSource = new EventSource(this._url);

    this._eventSource.onopen = () => {
      this._reconnectDelay = 2000;
      this._dispatch('connected', { status: 'connected' });
    };

    this._eventSource.onerror = () => {
      this._dispatch('error', { status: 'error' });
      this._scheduleReconnect();
    };

    // Register for known event types
    const eventTypes = ['hotwords', 'trends', 'stats', 'window_change', 'status', 'connected'];
    for (const type of eventTypes) {
      this._eventSource.addEventListener(type, (event) => {
        try {
          const data = JSON.parse(event.data);
          this._dispatch(type, data);
        } catch {
          // ignore parse errors
        }
      });
    }
  }

  /**
   * Disconnect and stop reconnecting.
   */
  disconnect() {
    if (this._reconnectTimeout) {
      clearTimeout(this._reconnectTimeout);
      this._reconnectTimeout = null;
    }
    if (this._eventSource) {
      this._eventSource.close();
      this._eventSource = null;
    }
  }

  /**
   * Register a handler for an event type.
   * @param {string} eventType
   * @param {Function} callback
   */
  on(eventType, callback) {
    if (!this._handlers.has(eventType)) {
      this._handlers.set(eventType, new Set());
    }
    this._handlers.get(eventType).add(callback);
  }

  /**
   * Remove a handler.
   * @param {string} eventType
   * @param {Function} callback
   */
  off(eventType, callback) {
    const handlers = this._handlers.get(eventType);
    if (handlers) handlers.delete(callback);
  }

  // ---- private ----

  _dispatch(eventType, data) {
    const handlers = this._handlers.get(eventType);
    if (handlers) {
      for (const fn of handlers) {
        try { fn(data); } catch (e) { console.error('SSE handler error:', e); }
      }
    }
  }

  _scheduleReconnect() {
    if (this._eventSource) {
      this._eventSource.close();
      this._eventSource = null;
    }
    if (this._reconnectTimeout) return; // already scheduled

    this._reconnectTimeout = setTimeout(() => {
      this._reconnectTimeout = null;
      this.connect();
      this._reconnectDelay = Math.min(this._reconnectDelay * 1.5, this._maxReconnectDelay);
    }, this._reconnectDelay);
  }
}
