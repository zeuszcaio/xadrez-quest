# Cache do app completo (modo offline)

## Como funciona
- `src/pwa/gerar-precache.mjs` lista os arquivos do app com tamanho e SHA-256 em `src/pwa/precache.js`.
- `src/pwa/sw-core.js` guarda cada arquivo pela impressão digital. Uma versão nova baixa só o que mudou.
- Arquivo diferente do esperado faz a instalação falhar; a versão anterior continua funcionando.
- Uma instalação interrompida aproveita o que já baixou na tentativa seguinte.
- A versão nova fica em espera até o usuário aplicar (`aoAtualizacao` em `src/pwa/cliente.js`) ou fechar as abas.
- Só apaga caches com prefixo `xq-`, porque `zeuszcaio.github.io` é uma origem dividida com outros sites do mesmo usuário.

## O que falta para entrar em uso (depois da fase 1)
O `sw.js` da raiz e a página são do módulo Câmera e AR. O PWA não os editou.

1. `sw.js` passa a ter o conteúdo de `src/pwa/sw.raiz.js`.
2. A página troca o `register('./sw.js')` por `iniciarOffline(...)`, mostra o progresso e oferece
   "Atualizar" só fora do AR.
3. Um link para `src/pwa/licencas.html` na página.
4. Gerar e versionar a lista: `node src/pwa/gerar-precache.mjs`.

**Cuidado:** o projeto não tem etapa de build. Depois do passo 4, toda mudança em arquivo do app
exige gerar a lista de novo, senão a instalação é recusada e o óculos fica na versão antiga.
`node src/pwa/gerar-precache.mjs --check` acusa o esquecimento. A saída definitiva é publicar o
Pages por GitHub Actions gerando a lista na hora, o que muda a configuração do Pages.

O cache guarda a raiz, `src/`, `vendor/` e `models/`. **`ml/` fica fora:** o ONNX que o app usa
precisa ser publicado em `models/` ou `src/model/`.

Arquivos de teste ficam fora do app quando estão em pastas `teste/`, `testes/`, `simulados/`,
`mocks/` ou terminam em `.test.js`.

## Testes
```
node --test src/pwa/teste/*.test.mjs
node src/pwa/teste/navegador.mjs    # Chromium com Playwright
```

## Não testado
- Nada foi testado num Quest, nem no GitHub Pages.
- Download de 55 MB em rede lenta: o navegador limita a duração da instalação.
- Quanto espaço o navegador do óculos concede e se ele mantém o cache.
- Instalar como app (pode exigir ícones PNG no manifesto, que é da Câmera e AR).

## Para a fase de desempenho
O GitHub Pages não envia COOP/COEP, então o WASM roda com uma thread. Um service worker pode
acrescentar esses cabeçalhos; não foi feito nem testado. O Stockfish de uma thread não precisa deles.
