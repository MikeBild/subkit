// Cockpit navigates after its creation response completes. Bind the header to the
// conversation in that response before it becomes evidence for the opened chat.
export function creationMatches(contentType, body, chat) {
  try {
    const type = contentType?.split(';')[0].trim().toLowerCase();
    if (type === 'application/json') {
      const parsed = JSON.parse(body);
      return (parsed.conversation?.id ?? parsed.id) === chat;
    }
    if (type !== 'text/event-stream') return false;
    let started = false;
    let completed = false;
    for (const block of body.replace(/\r\n?/g, '\n').split('\n\n')) {
      let event = '';
      const data = [];
      for (const line of block.split('\n')) {
        const separator = line.indexOf(':');
        if (separator < 0) continue;
        const field = line.slice(0, separator);
        const value = line.slice(separator + 1).replace(/^ /, '');
        if (field === 'event') event = value;
        if (field === 'data') data.push(value);
      }
      if (!data.length) continue;
      const record = JSON.parse(data.join('\n'));
      const ids = [record.conversation_id, record.conversation?.id].filter(id => id !== undefined);
      if (event === 'error' || ids.some(id => id !== chat)) return false;
      if (event === 'conversation_started') started = ids.includes(chat);
      if (event === 'outcome') completed = started && ids.includes(chat);
    }
    return completed;
  } catch {
    return false;
  }
}
