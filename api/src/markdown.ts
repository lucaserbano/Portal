/** Markdown do editor → markdown para o cliente: sem menções internas nem HTML (a página desenha o resto com segurança) */
export const clientMarkdown = (md: string) =>
  String(md ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<mark\b[^<>]*>([\s\S]*?)<\/mark>/gi, '==$1==')
    .replace(/<\/?[a-z][^<>]*>/gi, '')
    .replace(/\[([^\]]+)\]\((?:person|task):[^)]+\)/g, '$1')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim();
