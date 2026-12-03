// Pure helpers of the AC-4 journey: Server-Sent-Events frames of /v1/cockpit/events/stream and the
// Engine access-log count of the Cockpit session's GET /v1/attention requests.

// Splits a text buffer into complete SSE frames (blank-line separated) and the unfinished rest.
export function sseFrames(text) {
  const normalized = text.replace(/\r\n/g, '\n');
  const parts = normalized.split('\n\n');
  const rest = parts.pop();
  const frames = parts.map(part => {
    const frame = { event: null, id: null, data: null };
    for (const line of part.split('\n')) {
      if (line.startsWith(':')) continue;
      const colon = line.indexOf(':');
      const field = colon < 0 ? line : line.slice(0, colon);
      const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
      if (field === 'event') frame.event = value;
      else if (field === 'id') frame.id = value;
      else if (field === 'data') frame.data = frame.data === null ? value : frame.data + '\n' + value;
    }
    return frame;
  });
  return { frames, rest };
}

// request.completed lines of GET <prefix>/v1/attention (query ignored) with ts in [from, to).
export function attentionRequests(lines, prefix, from, to) {
  const out = [];
  for (const line of lines) {
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (event?.action !== 'request.completed' || event.method !== 'GET') continue;
    if (String(event.path ?? '').split('?')[0] !== prefix + '/v1/attention') continue;
    const t = Date.parse(event.ts ?? '');
    if (t >= from && t < to) out.push(event);
  }
  return out;
}

// Observe the Cockpit's own SSE response and outgoing requests in Chromium.
// Both timestamps come from the network domain's monotonic clock. The wall
// offset only aligns them with the journey's phase and badge timestamps.
export async function watchOverviewNetwork(cdp) {
  const events = [], fetches = [], errors = [];
  // Status of each GET /v1/attention, in the order of `fetches` (null until its response arrives,
  // 'failed' when the request never got one).
  const statuses = [], fetchIndex = new Map();
  const streams = new Map();
  let epochOffsetUs;
  const epochMs = monotonic => (epochOffsetUs + Math.round(monotonic * 1e6)) / 1000;
  function receive(stream, data, t) {
    const chunk = stream.decoder.decode(Buffer.from(data, 'base64'), { stream: true });
    const parsed = sseFrames(stream.rest + chunk);
    stream.rest = parsed.rest;
    for (const { event, id } of parsed.frames) events.push({ t, event, id });
  }
  cdp.on('Network.requestWillBeSent', ({ requestId, request, wallTime, timestamp }) => {
    epochOffsetUs ??= Math.round(wallTime * 1e6) - Math.round(timestamp * 1e6);
    if (request.method !== 'GET') return;
    const path = new URL(request.url).pathname;
    if (path.endsWith('/v1/attention')) {
      fetchIndex.set(requestId, fetches.length);
      fetches.push(epochMs(timestamp));
      statuses.push(null);
    }
    if (path.endsWith('/v1/cockpit/events/stream')) {
      streams.set(requestId, { decoder: new TextDecoder(), rest: '', queued: [] });
    }
  });
  cdp.on('Network.loadingFailed', ({ requestId }) => {
    if (fetchIndex.has(requestId) && statuses[fetchIndex.get(requestId)] === null) statuses[fetchIndex.get(requestId)] = 'failed';
  });
  cdp.on('Network.responseReceived', async ({ requestId, response, timestamp }) => {
    if (fetchIndex.has(requestId)) statuses[fetchIndex.get(requestId)] = response.status;
    const stream = streams.get(requestId);
    if (!stream || response.status !== 200) return;
    try {
      const { bufferedData } = await cdp.send('Network.streamResourceContent', { requestId });
      receive(stream, bufferedData, epochMs(timestamp));
      for (const [data, t] of stream.queued) receive(stream, data, t);
      stream.queued = null;
    } catch (error) { errors.push(error.message); }
  });
  cdp.on('Network.dataReceived', ({ requestId, data, timestamp }) => {
    const stream = streams.get(requestId);
    if (!stream || !data) return;
    const t = epochMs(timestamp);
    if (stream.queued) stream.queued.push([data, t]);
    else receive(stream, data, t);
  });
  await cdp.send('Network.enable');
  return { events, fetches, statuses, errors };
}
