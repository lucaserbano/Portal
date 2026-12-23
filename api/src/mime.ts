// Lê uma mensagem de e-mail (cabeçalhos + começo do corpo) e devolve o essencial em texto.
// Feito para mensagens tortas: codificação errada, texto cortado no meio, só HTML. Nunca dá erro.

const MAX_TEXT = 4000;
const raw = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return s;
};
const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);
function decode(b: Uint8Array, charset = 'utf-8') {
  try {
    return new TextDecoder(charset.trim()).decode(b);
  } catch {
    return new TextDecoder().decode(b);
  }
}
/** Base64 que pode ter sido cortado: aproveita os grupos completos */
function unb64(s: string) {
  const c = s.replace(/[^A-Za-z0-9+/]/g, '');
  try {
    return bytes(atob(c.slice(0, c.length % 4 === 1 ? -1 : undefined)));
  } catch {
    return new Uint8Array();
  }
}
const unqp = (s: string) => bytes(s.replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));

/** =?utf-8?B?…?= nos cabeçalhos. Pedaços vizinhos são unidos antes de decodificar: uma letra pode estar cortada entre eles. */
function words(s: string) {
  const out = s.replace(/(=\?[^?\s]+\?[BbQq]\?[^?]*\?=)(\s+(?==\?[^?\s]+\?[BbQq]\?))?/g, '$1').replace(/(?:=\?[^?\s]+\?[BbQq]\?[^?]*\?=)+/g, (group) => {
    const parts = [...group.matchAll(/=\?([^?\s]+)\?([BbQq])\?([^?]*)\?=/g)].map((m) => ({ cs: m[1].split('*')[0].toLowerCase(), b: /b/i.test(m[2]) ? unb64(m[3]) : unqp(m[3].replace(/_/g, ' ')) }));
    let text = '';
    for (let i = 0; i < parts.length; ) {
      let joined = '';
      const cs = parts[i].cs;
      for (; i < parts.length && parts[i].cs === cs; i++) joined += raw(parts[i].b);
      text += '\u0001' + btoa(joined) + '\u0002' + cs + '\u0003';
    }
    return text;
  });
  // o que não veio codificado está em bytes crus: normalmente UTF-8
  return out
    .split(/(\u0001[^\u0003]*\u0003)/)
    .map((p) => (p[0] === '\u0001' ? decode(bytes(atob(p.slice(1, p.indexOf('\u0002')))), p.slice(p.indexOf('\u0002') + 1, -1)) : decode(bytes(p))))
    .join('');
}

type Headers = Record<string, string>;
function headers(s: string): Headers {
  const h: Headers = {};
  for (const l of s.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const i = l.indexOf(':');
    const k = l.slice(0, i).trim().toLowerCase();
    if (i > 0 && !(k in h)) h[k] = l.slice(i + 1).trim();
  }
  return h;
}
const param = (v: string, name: string) => new RegExp(`;\\s*${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, 'i').exec(v)?.slice(1).find(Boolean) ?? '';

const ADDR = /^[^\s<>@,;:"()\\]+@[^\s<>@,;:"()\\]+\.[^\s<>@,;:"()\\]+$/;
/** Endereço de verdade: o nome pode imitar outro e-mail, então as aspas saem antes de procurar */
function address(v = '') {
  const bare = v.replace(/"(?:[^"\\]|\\.)*"/g, ' ');
  const a = (/<([^<>]*)>/.exec(bare)?.[1] ?? bare.split(',')[0]).trim().toLowerCase();
  const name = v.replace(/<[^<>]*>\s*$/, '').trim().replace(/^"([\s\S]*)"$/, '$1').replace(/\\(.)/g, '$1');
  return { addr: ADDR.test(a) && a.length <= 254 ? a : '', name: name.toLowerCase() === a ? '' : name };
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', ordf: 'ª', ordm: 'º', ccedil: 'ç', Ccedil: 'Ç' };
const MARK: Record<string, string> = { acute: '\u0301', grave: '\u0300', circ: '\u0302', tilde: '\u0303', uml: '\u0308' };
function entity(all: string, e: string) {
  if (e[0] === '#') {
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1);
    return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' ';
  }
  const m = /^([A-Za-z])(acute|grave|circ|tilde|uml)$/.exec(e);
  return NAMED[e] ?? (m ? (m[1] + MARK[m[2]]).normalize('NFC') : all);
}
const html = (s: string) =>
  s
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<(style|script|head|title)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/<(?:br|\/p|\/div|\/tr|\/li|\/h[1-6])\b[^<>]*>/gi, '\n')
    .replace(/<\/?[a-z][^<>]*(?:>|$)/gi, '')
    .replace(/&(#?\w{1,10});/g, entity);

/** Procura o texto: puro de preferência; senão, o HTML */
function find(h: Headers, body: string, depth: number): { plain?: string; html?: string } {
  const type = (h['content-type'] ?? 'text/plain').toLowerCase();
  if (/^attachment/i.test(h['content-disposition'] ?? '')) return {};
  if (type.startsWith('multipart/')) {
    const mark = param(h['content-type'], 'boundary');
    const got: { plain?: string; html?: string } = {};
    if (!mark || depth > 5) return got;
    for (const p of ('\r\n' + body).split('\r\n--' + mark).slice(1, 20)) {
      if (p.startsWith('--')) break;
      const at = p.search(/\r?\n\r?\n/);
      if (at < 0) continue;
      const r = find(headers(p.slice(0, at).trim()), p.slice(at).replace(/^\r?\n\r?\n/, ''), depth + 1);
      got.plain ??= r.plain;
      got.html ??= r.html;
      if (got.plain) break;
    }
    return got;
  }
  if (!/^text\/(plain|html)/.test(type)) return {};
  const enc = (h['content-transfer-encoding'] ?? '').toLowerCase();
  const text = decode(enc.includes('base64') ? unb64(body) : enc.includes('quoted') ? unqp(body) : bytes(body), param(h['content-type'] ?? '', 'charset') || 'utf-8');
  return type.startsWith('text/html') ? { html: html(text) } : { plain: text };
}

const tidy = (s: string) =>
  s
    .replace(/\r/g, '')
    .split('\n')
    .filter((l) => !/^\s*>/.test(l)) // histórico citado
    .map((l) => l.replace(/[\s\u200b\u200c\u200d\u00ad\ufeff]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
const line = (s: string, max: number) => s.replace(/[\s\u0000-\u001f]+/g, ' ').trim().slice(0, max);

export function parseMail(head: Uint8Array, body: Uint8Array) {
  const h = headers(raw(head));
  const from = address(h.from);
  const got = find(h, raw(body), 0);
  const text = tidy(got.plain?.trim() ? got.plain : (got.html ?? ''));
  return {
    from_name: line(words(from.name), 120),
    from_addr: from.addr,
    reply_to: address(h['reply-to']).addr,
    subject: line(words(h.subject ?? ''), 300),
    message_id: /<[^<>\s]{3,300}>/.exec(h['message-id'] ?? '')?.[0] ?? '',
    text: text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) + '…' : text,
  };
}
