// Tema antes de desenhar a página (evita piscar branco no modo noturno).
// O portal é escuro por padrão; as páginas que o cliente abre (/f, /t, /c) seguem o sistema.
(function () {
	var t = localStorage.getItem('pyle.theme');
	var pub = /^\/(f|t|c|privacidade)(\/|$)/.test(location.pathname);
	var dark = pub ? matchMedia('(prefers-color-scheme: dark)').matches : t ? t === 'dark' : true;
	document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
