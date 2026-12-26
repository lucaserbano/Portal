<script lang="ts">
	// Aviso de privacidade das páginas que o cliente abre (formulários, aprovações, acompanhamento)
	const EMAIL = 'contato@arsbranding.com.br';
</script>

<svelte:head><title>Privacidade</title></svelte:head>

<main class="pub">
	<h1 class="title-xl">Privacidade</h1>
	<p>Estas páginas servem para você acompanhar o seu projeto, responder formulários, aprovar conteúdos e marcar reuniões. Aqui está o que acontece com os seus dados.</p>

	<h2 class="title-lg">O que guardamos</h2>
	<ul>
		<li>O que você escreve nos formulários, nas aprovações e nos comentários.</li>
		<li>Dados do projeto: tarefas, temas, datas, imagens e a sua identidade visual.</li>
		<li>Ao marcar uma reunião: nome, e-mail, telefone (se você informar), o assunto e o horário.</li>
		<li>Ao aceitar um orçamento: o nome que você escreveu e o momento do aceite.</li>
		<li>O contrato do projeto, que só abre com o seu código de acesso, e os dados que entram nele: nome, CPF ou CNPJ, endereço e e-mail.</li>
		<li>Os valores combinados e os pagamentos recebidos.</li>
		<li>Os e-mails que você manda para {EMAIL}. No portal, o texto é apagado em até 5 dias, e o remetente e o assunto, em cerca de 60. Se a mensagem virar uma tarefa ou uma resposta sugerida, esse registro continua guardado. A original fica na caixa de e-mail.</li>
		<li>Números das suas contas do Instagram e de anúncios, quando você autoriza o acesso.</li>
		<li>Um código gerado a partir do endereço da sua conexão, usado só para barrar envios repetidos. O endereço em si não fica guardado.</li>
	</ul>

	<h2 class="title-lg">Para que usamos</h2>
	<p>Só para fazer o trabalho contratado e falar com você sobre ele. Não há anúncios nem rastreamento nestas páginas, e os seus dados não são vendidos.</p>

	<h2 class="title-lg">Uso de inteligência artificial</h2>
	<p>Usamos o Claude, um assistente da empresa Anthropic, para organizar o trabalho. Ele pode ler os e-mails que você nos manda, as respostas dos formulários e as informações do projeto, da agenda e dos pagamentos, as métricas das suas redes e o manual da sua marca, para resumir e sugerir tarefas, conteúdos e respostas. Uma resposta sugerida por ele só é enviada depois que uma pessoa confere. O CPF ou CNPJ e o endereço do seu cadastro não são passados a ele. Na nossa conta, o uso das conversas para treinar modelos fica desligado.</p>
	<p>Não envie dados nem imagens de pacientes por e-mail ou formulário.</p>

	<h2 class="title-lg">Onde ficam</h2>
	<p>Em servidores da Cloudflare, com cópia de segurança em um repositório privado no GitHub. A nossa caixa de e-mail fica na Hostinger e é lida por uma rotina automática que roda no GitHub, sem guardar as mensagens lá. Os avisos por e-mail são enviados pelo Resend. As reuniões entram na nossa agenda, no iCloud da Apple, e acontecem no Google Meet. O Claude funciona nos servidores da Anthropic. A página do orçamento carrega uma fonte da Adobe, que recebe o endereço da sua conexão. Essas empresas podem guardar os dados fora do Brasil.</p>

	<h2 class="title-lg">Por quanto tempo</h2>
	<p>Enquanto durar o projeto e pelo prazo que a lei exigir depois dele. As cópias de segurança guardam também versões antigas.</p>

	<h2 class="title-lg">Seus direitos</h2>
	<p>Você pode pedir para ver, corrigir ou apagar os seus dados. Escreva para <a href="mailto:{EMAIL}">{EMAIL}</a>.</p>
</main>

<style>
	.pub {
		max-width: 680px;
		margin: 0 auto;
		padding: calc(var(--gutter) * 2) var(--gutter) calc(var(--gutter) * 3);
		display: grid;
		gap: 16px;
	}
	.title-xl {
		font-size: clamp(36px, 9vw, 72px);
		margin-bottom: 8px;
	}
	h2 {
		border-top: var(--rule);
		padding-top: 14px;
		margin-top: 18px;
	}
	ul {
		margin: 0;
		padding-left: 20px;
		display: grid;
		gap: 8px;
	}
	a {
		text-underline-offset: 3px;
	}
</style>
