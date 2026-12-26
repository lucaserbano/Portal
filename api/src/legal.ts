// O que o contrato precisa: CPF e CNPJ, valor por extenso e o texto de partida com os campos {{…}}

/** Dígitos verificadores (módulo 11). Letras valem o código ASCII menos 48, como no CNPJ novo. */
function check(s: string, weights: number[]) {
  const sum = weights.reduce((a, w, i) => a + w * (s.charCodeAt(i) - 48), 0);
  return String(sum % 11 < 2 ? 0 : 11 - (sum % 11));
}
const CNPJ_W = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

/** CPF ou CNPJ (inclusive com letras) escrito no formato oficial; null se não existir */
export function taxId(v: unknown): { kind: 'CPF' | 'CNPJ'; text: string } | null {
  const s = String(v ?? '').toUpperCase().replace(/[\s./-]/g, '');
  if (/^(.)\1*$/.test(s)) return null;
  if (/^\d{11}$/.test(s)) {
    const w = [11, 10, 9, 8, 7, 6, 5, 4, 3, 2];
    if (check(s, w.slice(1)) + check(s, w) !== s.slice(9)) return null;
    return { kind: 'CPF', text: s.replace(/(...)(...)(...)(..)/, '$1.$2.$3-$4') };
  }
  if (/^[A-Z\d]{12}\d\d$/.test(s)) {
    if (check(s, CNPJ_W.slice(1)) + check(s, CNPJ_W) !== s.slice(12)) return null;
    return { kind: 'CNPJ', text: s.replace(/(..)(...)(...)(....)(..)/, '$1.$2.$3/$4-$5') };
  }
  return null;
}

const UNITS = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const TENS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const HUNDREDS = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];
function below1000(n: number): string {
  if (n === 100) return 'cem';
  const r = n % 100;
  return [HUNDREDS[Math.floor(n / 100)], r < 20 ? UNITS[r] : TENS[Math.floor(r / 10)], r >= 20 ? UNITS[r % 10] : ''].filter(Boolean).join(' e ');
}
function words(n: number): string {
  const [mi, th, r] = [Math.floor(n / 1e6), Math.floor(n / 1000) % 1000, n % 1000];
  const parts = [mi && `${below1000(mi)} ${mi === 1 ? 'milhão' : 'milhões'}`, th && (th === 1 ? 'mil' : `${below1000(th)} mil`)].filter(Boolean) as string[];
  const head = parts.join(' ');
  if (!r) return head;
  // "mil e cem", "mil e cinco", mas "mil duzentos e trinta"
  return head ? `${head}${r < 100 || r % 100 === 0 ? ' e ' : ' '}${below1000(r)}` : below1000(r);
}
/** Valor em reais por extenso (até centenas de milhões) */
export function inWords(cents: number) {
  const [r, c] = [Math.floor(cents / 100), cents % 100];
  const reais = r && `${words(r)}${r % 1e6 === 0 ? ' de' : ''} ${r === 1 ? 'real' : 'reais'}`;
  const cent = c && `${below1000(c)} ${c === 1 ? 'centavo' : 'centavos'}`;
  return [reais, cent].filter(Boolean).join(' e ') || 'zero reais';
}

/** Campos do contrato e como cada um se chama nas pendências */
export const FIELDS: Record<string, string> = {
  contratado_nome: 'nome do contratado (Ajustes)',
  contratado_documento: 'CPF ou CNPJ do contratado (Ajustes)',
  contratado_endereco: 'endereço do contratado (Ajustes)',
  cidade: 'cidade do contratado (Ajustes)',
  chave_pix: 'chave Pix (Ajustes)',
  cliente_nome: 'nome completo do cliente',
  cliente_documento: 'CPF ou CNPJ do cliente',
  cliente_endereco: 'endereço do cliente',
  cliente_email: 'e-mail do cliente',
  projeto: 'nome do projeto',
  servicos: 'serviços',
  prazo: 'prazo (no orçamento)',
  valor_total: 'valor total',
  valor_extenso: 'valor por extenso',
  parcela_1: 'primeira parcela',
  parcela_2: 'segunda parcela',
  data: 'data',
};

/** Troca {{campo}} pelo valor, uma vez só (o valor entra como texto). O que estiver vazio vira pendência. */
export function fill(text: string, fields: Record<string, string>) {
  const missing = new Set<string>();
  const out = text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => {
    if (fields[k]) return fields[k];
    const name = FIELDS[k] ?? k;
    missing.add(name);
    return `[preencher: ${name}]`;
  });
  return { text: out, missing: [...missing] };
}

// RASCUNHO para um advogado revisar antes do primeiro uso real. O texto que vale fica em Ajustes.
export const CONTRACT_MODEL = `**CONTRATANTE:** {{cliente_nome}}, {{cliente_documento}}, com endereço em {{cliente_endereco}} e e-mail {{cliente_email}}.

**CONTRATADO:** {{contratado_nome}}, {{contratado_documento}}, com endereço em {{contratado_endereco}}, que atua sob a marca Ars.

As partes acima combinam o seguinte:

# 1. Objeto

1.1. O CONTRATADO prestará ao CONTRATANTE os serviços do projeto "{{projeto}}":

{{servicos}}

1.2. O que não está nesta lista não faz parte do contrato e pode ser orçado à parte.

# 2. Prazo

2.1. O prazo previsto é de {{prazo}}, contados da assinatura e do pagamento da primeira parcela.

2.2. O prazo fica suspenso enquanto o CONTRATADO aguardar informações, materiais ou aprovações do CONTRATANTE.

# 3. Responsabilidades do CONTRATADO

3.1. Executar os serviços com zelo técnico e manter o CONTRATANTE informado sobre o andamento.

3.2. Entregar os arquivos finais nos formatos combinados.

# 4. Responsabilidades do CONTRATANTE

4.1. Responder ao formulário de briefing e enviar informações e materiais corretos, com autorização de uso.

4.2. Responder aos pedidos de aprovação em até 5 dias úteis.

4.3. Conferir se as peças que publicar cumprem as normas de publicidade médica do Conselho Federal de Medicina e do seu Conselho Regional.

# 5. Aprovações e ajustes

5.1. Cada etapa inclui até 2 rodadas de ajustes. Rodadas a mais, ou mudanças em etapa já aprovada, são orçadas à parte.

# 6. Preço e pagamento

6.1. O valor total é de {{valor_total}} ({{valor_extenso}}), pago por Pix, na chave {{chave_pix}}, em duas parcelas:

- {{parcela_1}} na assinatura deste contrato;
- {{parcela_2}} na entrega final do projeto.

6.2. No atraso, incidem multa de 2% e juros de 1% ao mês sobre o valor em aberto.

6.3. Custos de terceiros, como registro de marca, impressão, domínio e licenças de fontes e imagens, não estão incluídos, salvo se constarem da cláusula 1.

# 7. Direitos autorais e uso

7.1. Com o pagamento integral, o CONTRATADO cede ao CONTRATANTE os direitos patrimoniais sobre as peças finais aprovadas, para uso em qualquer meio e sem limite de prazo ou território.

7.2. Estudos e alternativas não aprovadas continuam sendo do CONTRATADO.

7.3. Fontes, imagens e programas de terceiros seguem as licenças dos seus titulares.

7.4. O CONTRATADO pode mostrar o projeto concluído em seu portfólio, salvo pedido contrário por escrito do CONTRATANTE.

# 8. Registro de marca

8.1. A busca prévia e o pedido de registro no INPI não estão incluídos, e o CONTRATADO não garante a concessão do registro.

# 9. Sigilo e proteção de dados

9.1. As partes mantêm em sigilo as informações reservadas que receberem uma da outra.

9.2. Os dados pessoais serão usados só para executar este contrato, conforme a Lei nº 13.709/2018 (LGPD). O CONTRATANTE não deve enviar dados ou imagens de pacientes ao CONTRATADO, inclusive por e-mail e formulários.

9.3. Para prestar os serviços, o CONTRATADO usa empresas de tecnologia que tratam dados em seu nome: Cloudflare (portal e banco de dados), GitHub (cópia de segurança em repositório privado e leitura automática da caixa de e-mail), Hostinger, Google e Resend (e-mail), Apple e Google (agenda e reuniões) e Anthropic (assistente de inteligência artificial Claude).

9.4. O assistente de inteligência artificial pode ler os e-mails trocados com o CONTRATADO, as respostas a formulários, as informações do projeto, da agenda e dos pagamentos, as métricas das redes sociais e o manual de marca do CONTRATANTE, para resumir, organizar e sugerir tarefas, conteúdos e respostas. As respostas sugeridas por ele só são enviadas depois de conferidas pelo CONTRATADO. O CPF ou CNPJ e o endereço do cadastro do CONTRATANTE não são fornecidos ao assistente. Na conta do CONTRATADO, o uso das conversas para treinar modelos de inteligência artificial fica desligado.

9.5. Essas empresas podem tratar os dados fora do Brasil, inclusive nos Estados Unidos, observadas as regras da LGPD para transferência internacional. O CONTRATADO informará o CONTRATANTE se passar a usar outra empresa para tratar os seus dados.

9.6. O CONTRATANTE pode pedir para ver, corrigir ou apagar os seus dados pelo e-mail contato@arsbranding.com.br. O CONTRATADO pode manter o que a lei exigir.

# 10. Rescisão

10.1. Qualquer das partes pode encerrar o contrato com aviso por escrito de 15 dias.

10.2. Se o CONTRATANTE encerrar sem culpa do CONTRATADO, paga o trabalho feito até a data do aviso, e a primeira parcela não é devolvida.

10.3. Se o CONTRATADO encerrar sem culpa do CONTRATANTE, devolve o que recebeu por etapas não entregues.

# 11. Disposições gerais

11.1. Este contrato não cria vínculo de emprego, sociedade ou exclusividade.

11.2. Mudanças só valem por escrito, com a concordância das duas partes.

11.3. As partes aceitam a assinatura eletrônica pelo gov.br, nos termos da Lei nº 14.063/2020 e da Medida Provisória nº 2.200-2/2001.

# 12. Foro

12.1. Fica eleito o foro de {{cidade}}, respeitada a competência prevista em lei quando o CONTRATANTE for consumidor.

{{cidade}}, {{data}}.`;
