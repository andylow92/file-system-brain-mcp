import type http from 'node:http';

import type { EventBus } from './eventBus.js';

/**
 * Server-Sent Events endpoint. Subscribes to the EventBus and streams each
 * VaultEvent as a `data: <json>\n\n` frame. Sends periodic heartbeat comments
 * so proxies and clients keep the connection open, and cleans up on disconnect.
 *
 * No buffering or compression is applied to this route — events must flush to
 * the client the instant they are published.
 *
 * The stream outlives the request that opened it, so `isAuthorized` is asked
 * again before every write. Once it says no, the stream ends and whatever was
 * waiting is dropped. The heartbeat goes through the same check, so an idle
 * stream closes too.
 */
const HEARTBEAT_MS = 15000;

export function handleEventStream(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  eventBus: EventBus,
  isAuthorized: () => Promise<boolean>,
): void {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    // Disable proxy buffering (e.g. nginx) so events are not held back.
    'X-Accel-Buffering': 'no',
  });
  // An initial comment opens the stream immediately.
  res.write(': connected\n\n');

  let cleanedUp = false;
  let pending: string[] = [];
  let flushing = false;

  // One flush at a time keeps frames in order. Frames queued during a check
  // wait for the next one, so none is sent on an answer older than itself.
  const send = async (frame: string) => {
    pending.push(frame);
    if (flushing) {
      return;
    }
    flushing = true;
    while (pending.length > 0 && !cleanedUp) {
      const frames = pending;
      pending = [];
      const authorized = await isAuthorized().catch(() => false);
      if (!authorized) {
        cleanup();
      } else if (!cleanedUp) {
        res.write(frames.join(''));
      }
    }
    flushing = false;
  };

  const unsubscribe = eventBus.subscribe((event) => {
    void send(`data: ${JSON.stringify(event)}\n\n`);
  });

  const heartbeat = setInterval(() => {
    void send(': heartbeat\n\n');
  }, HEARTBEAT_MS);
  // The heartbeat alone must not keep the process alive.
  heartbeat.unref?.();

  const cleanup = () => {
    if (cleanedUp) {
      return;
    }
    cleanedUp = true;
    clearInterval(heartbeat);
    unsubscribe();
    res.end();
  };

  req.on('close', cleanup);
  // An abrupt socket error should tear down the subscription too, not surface
  // as an unhandled error.
  res.on('error', cleanup);
}
