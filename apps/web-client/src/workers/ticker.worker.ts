let timer: number | undefined;
self.onmessage = (event: MessageEvent<{ command: 'start' | 'stop'; interval?: number }>) => {
  if (event.data.command === 'stop') { if (timer) clearInterval(timer); timer = undefined; return; }
  if (timer) clearInterval(timer);
  timer = setInterval(() => self.postMessage({ type: 'tick', at: Date.now() }), event.data.interval ?? 30_000) as unknown as number;
  self.postMessage({ type: 'tick', at: Date.now() });
};
