"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var events_exports = {};
__export(events_exports, {
  EventStream: () => EventStream,
  backoffDelay: () => backoffDelay
});
module.exports = __toCommonJS(events_exports);
function backoffDelay(attempt, baseMs, maxMs) {
  const delay = baseMs * Math.pow(2, Math.max(0, Math.min(attempt, 20)));
  return Math.min(delay, maxMs);
}
const defaultFactory = (url, headers) => {
  const Ctor = globalThis.WebSocket;
  return new Ctor(url, { headers });
};
class EventStream {
  /**
   * @param url - ws(s)://.../api/v1/events
   * @param headers - headers for the upgrade request (token)
   * @param handlers - callbacks
   * @param timers - timer functions
   * @param baseDelayMs - first reconnect delay
   * @param maxDelayMs - longest reconnect delay
   * @param factory - WebSocket factory (tests)
   */
  constructor(url, headers, handlers, timers, baseDelayMs = 5e3, maxDelayMs = 3e5, factory = defaultFactory) {
    this.url = url;
    this.headers = headers;
    this.handlers = handlers;
    this.timers = timers;
    this.baseDelayMs = baseDelayMs;
    this.maxDelayMs = maxDelayMs;
    this.factory = factory;
  }
  socket = null;
  timer = null;
  attempt = 0;
  running = false;
  generation = 0;
  /** Open the stream and keep it open. */
  start() {
    this.running = true;
    this.connect();
  }
  /** Close the stream and stop reconnecting. */
  stop() {
    this.running = false;
    this.generation++;
    if (this.timer) {
      this.timers.cancel(this.timer);
      this.timer = null;
    }
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      try {
        socket.close();
      } catch {
      }
    }
  }
  /**
   * Give up the current connection and reconnect. Reports the close itself, because a
   * socket whose peer is gone may never deliver its close event.
   *
   * @param reason - reason passed to `onClose`
   */
  restart(reason) {
    const socket = this.socket;
    if (!this.running || !socket) {
      return;
    }
    this.generation++;
    this.socket = null;
    try {
      socket.close();
    } catch {
    }
    this.handlers.onClose(reason);
    this.scheduleReconnect();
  }
  connect() {
    if (!this.running) {
      return;
    }
    const generation = ++this.generation;
    let socket;
    try {
      socket = this.factory(this.url, this.headers);
    } catch (error) {
      this.handlers.onError(`cannot open ${this.url}: ${error.message}`);
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    let opened = false;
    const ended = (reason) => {
      if (generation !== this.generation) {
        return;
      }
      this.generation++;
      this.socket = null;
      this.handlers.onClose(reason);
      this.scheduleReconnect();
    };
    socket.onopen = () => {
      if (generation !== this.generation) {
        return;
      }
      opened = true;
      this.attempt = 0;
      this.handlers.onOpen();
    };
    socket.onmessage = (event) => {
      if (generation !== this.generation) {
        return;
      }
      const raw = typeof event.data === "string" ? event.data : String(event.data);
      let message;
      try {
        message = JSON.parse(raw);
      } catch {
        this.handlers.onError("ignored a non-JSON event");
        return;
      }
      if (message && typeof message === "object" && "type" in message) {
        try {
          this.handlers.onMessage(message);
        } catch (error) {
          this.handlers.onError(`ignored an unexpected event: ${error.message}`);
        }
      }
    };
    socket.onerror = () => {
      if (!opened) {
        ended("connection failed");
      }
    };
    socket.onclose = (event) => {
      var _a;
      ended(
        opened ? `closed (${(_a = event == null ? void 0 : event.code) != null ? _a : "?"}${(event == null ? void 0 : event.reason) ? ` ${event.reason}` : ""})` : "connection failed"
      );
    };
  }
  scheduleReconnect() {
    if (!this.running || this.timer) {
      return;
    }
    const delay = backoffDelay(this.attempt++, this.baseDelayMs, this.maxDelayMs);
    this.timer = this.timers.schedule(() => {
      this.timer = null;
      this.connect();
    }, delay);
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  EventStream,
  backoffDelay
});
//# sourceMappingURL=events.js.map
