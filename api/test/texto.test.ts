import { describe, expect, it } from 'vitest';
import { blocks, inline } from '../../web/src/lib/markdown';

describe('texto do roteiro na tela do cliente', () => {
  it('títulos, parágrafos, listas, citação e linha', () => {
    expect(blocks('# Gancho\n\nLinha 1\nLinha 2\n\n- a\n- b\n\n1. um\n2. dois\n\n> fala\n\n---')).toEqual([
      { t: 'h', level: 1, text: 'Gancho' },
      { t: 'p', text: 'Linha 1\nLinha 2' },
      { t: 'ul', items: [{ text: 'a', depth: 0, done: null }, { text: 'b', depth: 0, done: null }] },
      { t: 'ol', items: [{ text: 'um', depth: 0, done: null }, { text: 'dois', depth: 0, done: null }] },
      { t: 'quote', text: 'fala' },
      { t: 'hr' },
    ]);
  });
  it('listas recuadas e de marcar', () => {
    expect(blocks('- a\n  - b\n- [x] c\n- [ ] d')).toEqual([{ t: 'ul', items: [{ text: 'a', depth: 0, done: null }, { text: 'b', depth: 1, done: null }, { text: 'c', depth: 0, done: true }, { text: 'd', depth: 0, done: false }] }]);
  });
  it('negrito, itálico, destaque e link, inclusive um dentro do outro', () => {
    expect(inline('a **b *c*** ==d== [e](https://x.com)')).toEqual([
      { t: 'text', v: 'a ' },
      { t: 'b', v: [{ t: 'text', v: 'b ' }, { t: 'i', v: [{ t: 'text', v: 'c' }] }] },
      { t: 'text', v: ' ' },
      { t: 'mark', v: [{ t: 'text', v: 'd' }] },
      { t: 'text', v: ' ' },
      { t: 'a', href: 'https://x.com', v: [{ t: 'text', v: 'e' }] },
    ]);
  });
  it('link perigoso vira texto, HTML continua texto e a barra invertida some', () => {
    expect(inline('[x](javascript:alert(1))').some((p) => p.t === 'a')).toBe(false);
    expect(inline('<img src=x onerror=y>')).toEqual([{ t: 'text', v: '<img src=x onerror=y>' }]);
    expect(inline('5 \\* 3 snake_case_ok')).toEqual([{ t: 'text', v: '5 * 3 snake_case_ok' }]);
  });
});
