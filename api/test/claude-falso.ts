export type Block = { type: 'text'; text: string } | { type: 'tool_use'; id: string; name: string; input: unknown } | { type: 'thinking'; thinking: string; signature: string } | Record<string, any>;
/** Um Claude de mentira que fala o mesmo formato da API */
export function sse(r: { content: Block[]; stop?: string; usage?: object }) {
  const ev: any[] = [{ type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-sonnet-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1 } } }];
  r.content.forEach((b: any, index) => {
    const start = b.type === 'text' ? { type: 'text', text: '' } : b.type === 'tool_use' ? { ...b, input: {} } : b.type === 'thinking' ? { type: 'thinking', thinking: '', signature: '' } : b;
    ev.push({ type: 'content_block_start', index, content_block: start });
    if (b.type === 'text') ev.push({ type: 'content_block_delta', index, delta: { type: 'text_delta', text: b.text } });
    if (b.type === 'tool_use') ev.push({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } });
    if (b.type === 'thinking') ev.push({ type: 'content_block_delta', index, delta: { type: 'signature_delta', signature: b.signature } });
    ev.push({ type: 'content_block_stop', index });
  });
  ev.push({ type: 'message_delta', delta: { stop_reason: r.stop ?? (r.content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn'), stop_sequence: null }, usage: { input_tokens: 1000, output_tokens: 100, ...r.usage } }, { type: 'message_stop' });
  return ev.map((x) => `event: ${x.type}\ndata: ${JSON.stringify(x)}\n\n`).join('');
}
