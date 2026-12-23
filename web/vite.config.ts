import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

// fonte Canto da Ars (Adobe Fonts): a licença não deixa servir o arquivo daqui. Só o orçamento e o contrato carregam.
const TYPEKIT = 'https://use.typekit.net';
const TURNSTILE = 'https://challenges.cloudflare.com';

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// SPA estática servida pelo Worker (api/wrangler.jsonc): index.html abre o app em qualquer rota.
			adapter: adapter({ fallback: 'index.html' }),
			// Só roda código e carrega dados do próprio endereço (a exceção é a verificação contra robôs)
			csp: {
				mode: 'hash',
				directives: {
					'default-src': ['self'],
					'script-src': ['self', TURNSTILE],
					'style-src': ['self', 'unsafe-inline', TYPEKIT, 'https://p.typekit.net'],
					'img-src': ['self', 'data:', 'blob:'],
					'font-src': ['self', 'data:', TYPEKIT],
					'connect-src': ['self', 'data:', 'blob:'],
					'frame-src': [TURNSTILE],
					'worker-src': ['self', 'blob:'],
					'object-src': ['none'],
					'base-uri': ['self'],
					'form-action': ['self']
				}
			}
		})
	],
	// no desenvolvimento, a API roda no wrangler dev (porta 8787), como se fosse o mesmo endereço
	server: { proxy: { '/api': 'http://localhost:8787' } }
});
