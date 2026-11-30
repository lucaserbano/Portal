// Modelos prontos de formulário: viram um formulário normal (editável no construtor) com um clique
import type { Field, FieldType } from '#lib/components/FormFields.svelte';

export type FormTemplate = {
	key: string;
	title: string;
	summary: string;
	description: string;
	thanks: string;
	fields: Field[];
	/** id do campo cuja resposta vira o título da tarefa */
	titleField?: string;
};

const newId = () => 'q_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12);

// atalhos para escrever os modelos sem repetir estrutura
const section = (label: string, help = ''): Field => ({ id: newId(), type: 'section', label, help });
const q = (type: FieldType, label: string, help = '', extra: Partial<Field> = {}): Field => ({ id: newId(), type, label, help, required: false, ...extra });
const short = (label: string, help = '', extra: Partial<Field> = {}) => q('short', label, help, extra);
const long = (label: string, help = '') => q('long', label, help);
const choice = (label: string, options: string[], help = '') => q('choice', label, help, { options });
const checks = (label: string, options: string[], help = '') => q('checks', label, help, { options });
const select = (label: string, options: string[], help = '') => q('select', label, help, { options });
const scale = (label: string, help: string) => q('scale', label, help, { min: 1, max: 5 });

// Quatro escalas de tom: onde a marca está hoje e onde deveria estar
const toneScales = (
	[
		['engraçada', 'séria'],
		['formal', 'descontraída'],
		['respeitosa', 'irreverente'],
		['entusiasmada', 'objetiva']
	] as const
).flatMap(([a, b]) => [
	scale(`Mais ${a} ou mais ${b}? Como a marca é HOJE`, `1 = bem ${a} · 5 = bem ${b}`),
	scale(`Mais ${a} ou mais ${b}? Como a marca DEVERIA SER`, `1 = bem ${a} · 5 = bem ${b}`)
]);

// Frases dos cartões de arquétipo (sem o nome do arquétipo, de propósito)
const ARCHETYPE_PHRASES = [
	'Acredita que a vida pode ser simples, leve e feliz',
	'Busca liberdade, aventura e novas experiências',
	'Busca a verdade e ajuda as pessoas a entender o mundo',
	'Supera desafios e ajuda as pessoas a darem o seu melhor',
	'Quebra regras que não funcionam e propõe outro caminho',
	'Transforma a realidade e faz o impossível acontecer',
	'É gente como a gente, simples e acessível',
	'Valoriza a beleza, o prazer e as conexões profundas',
	'Traz alegria, humor e leveza para o dia a dia',
	'Protege e cuida das pessoas',
	'Cria coisas originais e valoriza a imaginação',
	'Lidera, organiza e transmite segurança e status'
];

function briefing2(): FormTemplate {
	const company = short('Nome da empresa', '', { required: true });
	const fields: Field[] = [
		section('Para começar', 'Quem está respondendo este briefing.'),
		short('Seu nome', '', { required: true }),
		short('Seu cargo na empresa', 'Ex.: sócia-fundadora, gerente de marketing.'),
		q('email', 'Seu e-mail', '', { required: true }),
		q('phone', 'Seu WhatsApp'),

		section('1. A empresa', 'O básico sobre o negócio. Números aproximados já ajudam muito.'),
		company,
		q('number', 'Em que ano a empresa começou?'),
		short('Em que cidade fica a empresa, e onde vocês atendem?', 'Ex.: Curitiba, com clientes em todo o Paraná; todo o Brasil pelo site.'),
		choice('Quantas pessoas trabalham na empresa?', ['Só eu', '2 a 5', '6 a 20', '21 a 50', 'Mais de 50']),
		short('Quantos clientes ativos vocês têm, mais ou menos?'),
		select('Faturamento anual aproximado', [
			'Até R$ 360 mil',
			'De R$ 360 mil a R$ 1 milhão',
			'De R$ 1 milhão a R$ 5 milhões',
			'De R$ 5 milhões a R$ 20 milhões',
			'Mais de R$ 20 milhões',
			'Prefiro não informar'
		]),
		short('Quanto um cliente gasta, em média, por compra ou contrato?', 'É o ticket médio. Ex.: R$ 400 por consulta; R$ 3 mil por mês.'),
		checks('Por onde vocês vendem?', [
			'Loja, escritório ou consultório',
			'Site próprio',
			'Marketplaces (Mercado Livre, iFood etc.)',
			'WhatsApp e redes sociais',
			'Vendedores ou representantes',
			'Indicação',
			'Outros'
		]),
		long('Conte a história da empresa em poucas linhas', 'Como, quando e por que ela surgiu. Quem fundou e o que fazia antes.'),
		choice('Em que momento a empresa está agora?', ['Começando', 'Crescendo', 'Estável', 'Parada, sem crescer', 'Mudando de rumo', 'Expandindo para novos mercados']),

		section('2. O projeto', 'Por que fazer um trabalho de marca agora e como vamos saber que deu certo.'),
		long('Por que vocês decidiram fazer um trabalho de marca agora?', 'O que aconteceu para essa decisão.'),
		checks(
			'O que este projeto precisa resolver no negócio?',
			[
				'Vender mais',
				'Conseguir cobrar mais caro',
				'Entrar em um novo mercado ou público',
				'Se diferenciar dos concorrentes',
				'Atrair bons profissionais',
				'Organizar uma marca bagunçada ou desatualizada',
				'Preparar um lançamento'
			],
			'Marque quantas quiser.'
		),
		long(
			'Daqui a um ano, como vocês vão saber que o projeto deu certo?',
			'A pergunta mais importante deste bloco. Pense em números ou sinais concretos. Ex.: "fechar 30% mais contratos", "parar de ouvir que somos caros", "clientes chegando pelo Instagram".'
		),
		long('O que não pode mudar de jeito nenhum?', 'Nome, cores, logo, slogan ou qualquer elemento com valor afetivo ou comercial. Se tudo pode mudar, escreva isso.'),
		long('Vocês já fizeram algum trabalho de marca antes?', 'Se sim: o que funcionou e o que não funcionou?'),
		short('Quem participa das decisões sobre a marca, e quem aprova o projeto no final?'),
		short('Para quando vocês precisam do projeto pronto?', 'Ex.: até março; antes da inauguração da nova loja.'),
		short('Qual a faixa de orçamento para o projeto?', 'Pode ser um valor aproximado.'),

		section('3. Quem vocês são', 'As crenças e os limites da empresa. Exemplos reais valem mais do que frases bonitas.'),
		long('Além de ganhar dinheiro, por que a empresa existe?'),
		long('Se a empresa fechasse amanhã, o que os clientes perderiam?'),
		long(
			'Em uma frase: o que vocês fazem, para quem e de que jeito?',
			'Ex.: "Fazemos marmitas congeladas para pais que trabalham fora, com ingredientes frescos e cardápio de nutricionista."'
		),
		long('Quais são os 3 a 5 princípios dos quais vocês não abrem mão?'),
		long(
			'Conte uma vez em que um desses princípios custou dinheiro ou uma oportunidade, e vocês mantiveram a decisão.',
			'Essa história mostra quais valores são de verdade. Se nenhum exemplo vier à cabeça, tudo bem: deixe em branco.'
		),
		choice('Vocês já têm missão, visão e valores escritos?', ['Sim, e usamos no dia a dia', 'Sim, mas ficam só no papel', 'Não temos']),

		section('4. O que vocês vendem', 'O que a empresa oferece, o que o cliente ganha com isso e o que só vocês têm.'),
		long('Quais são os produtos ou serviços, com o preço médio de cada um?', 'Um por linha. Ex.: "Consulta inicial: R$ 400".'),
		long('Quais são os 3 que mais vendem? E os 3 que dão mais lucro?'),
		long('Que problema o seu principal produto ou serviço resolve para o cliente?'),
		long(
			'O que vocês fazem melhor do que qualquer concorrente? Que prova existe disso?',
			'Prova é um número, prêmio, certificação, depoimento ou garantia. Dica: para cada diferencial, pergunte "e daí?" até chegar ao que o cliente ganha. "Usamos ingredientes frescos" → e daí? → "a criança come comida de verdade sem os pais cozinharem".'
		),
		choice('Comparado ao dos concorrentes, o preço de vocês é:', ['Mais baixo', 'Na média', 'Mais alto', 'Varia muito']),
		long('Em que vocês são piores do que os concorrentes, ou do que os clientes mais reclamam?', 'Ser sincero aqui evita que a marca prometa o que a empresa não entrega.'),
		long('O que os clientes mais elogiam sem ninguém pedir?'),
		long('Prêmios, certificações, números de resultado ou depoimentos que vocês já têm', 'Pode colar links.'),

		section('5. Seus clientes', 'Quem compra de vocês e como decide. Não precisa de nomes: descreva o perfil.'),
		long(
			'Quem são os seus clientes hoje?',
			'Idade, região, renda ou porte da empresa, há quanto tempo compram e com que frequência. Se vendem para empresas: que tipo de empresa e o cargo de quem decide a compra.'
		),
		long('Como é o seu cliente ideal?', 'O que mais valoriza vocês, dá mais lucro e mais indica. Por que esse grupo?'),
		long('Que clientes vocês gostariam de atrair e ainda não conseguem?'),
		long('Que clientes vocês preferem não atender?', 'Os que custam caro, não valorizam o trabalho ou dão problema.'),
		long(
			'O que está acontecendo na vida do cliente quando ele procura vocês?',
			'A situação que faz ele buscar uma solução. Ex.: "mudou de casa", "a empresa cresceu e a planilha não dá mais conta".'
		),
		long('O que faz o cliente hesitar antes de fechar?', 'As dúvidas e objeções mais comuns. Ex.: "acha caro", "não sabe se funciona para o caso dele".'),
		long(
			'Antes de conhecer vocês, o que o cliente fazia para resolver o problema? E o que faria se vocês não existissem?',
			'Pode ser outra empresa, mas também uma planilha, um parente ou simplesmente não fazer nada.'
		),
		checks('Onde os seus clientes se informam?', [
			'Instagram',
			'TikTok',
			'YouTube',
			'LinkedIn',
			'Google',
			'WhatsApp e grupos',
			'Indicação de amigos ou colegas',
			'Influenciadores',
			'Eventos e feiras',
			'Imprensa'
		]),
		long('Que palavras os clientes usam para falar do problema deles e de vocês?', 'Se lembrar de frases exatas, melhor ainda.'),
		choice('Podemos conversar com alguns clientes de vocês?', [
			'Sim, podemos indicar de 5 a 10 clientes',
			'Sim, mas só alguns',
			'Prefiro que não'
		], 'Conversas curtas, de 20 a 30 minutos. Clientes que desistiram de comprar também ajudam muito.'),

		section('6. Concorrentes e mercado', 'Com quem o cliente compara vocês e onde ainda existe espaço livre.'),
		long('Quem são os principais concorrentes?', 'De 3 a 5 nomes, com o site ou o Instagram de cada um.'),
		long('Em que cada concorrente é melhor do que vocês? E em que é pior?'),
		long('Existe algo que os clientes querem e ninguém oferece bem?'),
		long('Existe alguma regra legal ou do setor que limita o que a marca pode dizer?', 'Comum em saúde, alimentação infantil, finanças e educação.'),

		section('7. Como a marca é vista hoje', 'A distância entre como a marca é vista e como vocês gostariam que fosse.'),
		short('Em 3 palavras, como os clientes descrevem a marca hoje?'),
		short('E em 3 palavras, como vocês gostariam que descrevessem daqui a 3 anos?'),
		long('Que críticas aparecem com mais frequência?'),
		long('Existe alguma percepção negativa, polêmica ou crise no passado que a gente deva saber?'),
		long(
			'Links de avaliações públicas e de pesquisas já feitas com clientes',
			'Avaliações no Google, Reclame Aqui, marketplaces e redes. Se já fizeram pesquisa de satisfação, NPS ou imagem, conte o principal resultado.'
		),
		long(
			'Explique em uma frase o que a empresa faz e por que alguém deveria escolhê-la.',
			'Do jeito que você contaria para alguém numa festa, sem consultar nenhum material.'
		),

		section('8. A personalidade da marca', 'Perguntas de imaginação. Não pense muito: a primeira resposta costuma ser a melhor.'),
		long('Se a marca fosse uma pessoa, como ela seria?', 'Idade, profissão, jeito de se vestir, como se comportaria numa festa.'),
		long('Três adjetivos que descrevem a marca, e três que ela nunca deveria ter'),
		choice('Que papel a marca tem na vida do cliente?', ['Guia', 'Protetora', 'Parceira', 'Especialista', 'Amiga divertida', 'Rebelde', 'Inspiração']),
		short('Que emoção o cliente deveria sentir depois de falar com a marca?'),
		checks('Quais destas frases MAIS combinam com a marca?', ARCHETYPE_PHRASES, 'Escolha até 3.'),
		checks('E quais MENOS combinam?', ARCHETYPE_PHRASES, 'Escolha até 3. As que você descarta mostram o que a marca nunca deve parecer.'),

		section('9. O jeito de falar', 'Como a marca conversa com as pessoas. Nas escalas, marque onde ela está hoje e onde deveria estar.'),
		choice('Como a marca trata o cliente hoje?', ['Você', 'Tu', 'Senhor(a)', 'Depende do canal']),
		checks('A marca usa algum destes recursos?', ['Humor', 'Gírias', 'Emojis', 'Nenhum deles']),
		...toneScales,
		long('Que marcas falam de um jeito que vocês admiram? E de que jeito vocês não querem falar de jeito nenhum?'),
		checks('Quem escreve em nome da marca hoje?', ['Equipe interna', 'Agência ou freelancer', 'Equipe de atendimento', 'Os próprios fundadores']),

		section('10. Visual, materiais e pontos de contato', 'O que a marca já tem e por onde o cliente passa.'),
		long(
			'Que elementos os clientes já reconhecem na marca?',
			'Uma cor, um símbolo, um mascote, um slogan, uma música. Algum deles tem valor afetivo para a empresa?'
		),
		long('O que você gosta e o que não gosta no visual atual?'),
		long('Referências visuais que vocês admiram, e outras que rejeitam', 'Pode colar links.'),
		choice('A marca tem registro no INPI?', ['Sim', 'Está em andamento', 'Não', 'Não sei']),
		long('Existe algum problema com o nome?', 'Confusão com outra marca, nome difícil de falar ou de escrever, disputa de registro.'),
		long('A empresa tem mais de uma marca, linha ou submarca?', 'Se tiver, liste todas.'),
		checks('Por onde o cliente passa, do primeiro contato ao pós-venda?', [
			'Anúncios',
			'Site',
			'Redes sociais',
			'WhatsApp',
			'Loja, escritório ou consultório',
			'Vendedores',
			'Proposta comercial',
			'Embalagem',
			'Entrega',
			'Atendimento e suporte',
			'Cobrança'
		]),
		long('Em que momento a experiência do cliente é mais fraca hoje?'),
		checks(
			'Que materiais vocês podem nos enviar?',
			[
				'Apresentação institucional',
				'Manual de marca e arquivos do logo',
				'Missão, visão e valores escritos',
				'Peças recentes (posts, anúncios, catálogos, embalagens, propostas)',
				'Roteiros de atendimento e mensagens automáticas',
				'Pesquisas com clientes',
				'Dados de clientes, sem nomes nem contatos'
			],
			'Marque o que existe. Depois combinamos como enviar os arquivos.'
		),
		long('Links do site, das redes sociais e de uma pasta com materiais', 'Google Drive, Dropbox, WeTransfer ou parecido.'),
		long('Para terminar: tem mais alguma coisa que a gente deveria saber?')
	];
	return {
		key: 'briefing-2',
		title: 'Briefing 2.0',
		summary: 'Briefing de branding em 10 blocos: empresa, projeto, essência, oferta, clientes, concorrência, percepção, personalidade, tom de voz e visual.',
		description:
			'Este formulário ajuda a gente a conhecer a sua empresa antes da nossa conversa. Não existe resposta certa: escreva do seu jeito e dê exemplos sempre que puder. ' +
			'Leva de 30 a 40 minutos. Só as perguntas com * são obrigatórias. Se não souber responder alguma, pode pular: a gente conversa sobre ela na reunião.',
		thanks: 'Recebemos o seu briefing. Obrigado! Agora vamos ler tudo com calma e marcar a conversa para aprofundar os pontos principais.',
		fields,
		titleField: company.id
	};
}

/** Lista de modelos; cada chamada gera ids novos para as perguntas (o servidor guarda no máximo 100 campos, seções incluídas) */
export const formTemplates = (): FormTemplate[] => [briefing2()];
