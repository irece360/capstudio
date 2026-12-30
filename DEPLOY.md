# Deploy do CapStudio (GitHub + IA)

O GitHub Pages hospeda apenas o front-end estático. Para que os recursos de IA (transcrição, refino de legendas e análise de capa) funcionem com segurança sem expor sua chave `GEMINI_API_KEY` no navegador, a chave precisa ficar em um servidor backend Node.js (`server.ts`).

## Como conseguir a chave da API Gemini (`GEMINI_API_KEY`)

1. Acesse [aistudio.google.com/apikey](https://aistudio.google.com/apikey) e faça login com sua conta Google.
2. Clique em **Create API key** (Criar chave de API).
3. Selecione ou crie um projeto do Google Cloud quando solicitado.
4. Copie a chave gerada (ela começa com `AIza...`) e guarde em local seguro — **nunca cole essa chave no código do repositório nem em variáveis com prefixo `VITE_`**.

## Opção A: Deploy usando o Secret `GEMINI_API_KEY` direto no GitHub Actions (Cloud Run)

1. No seu repositório do GitHub, abra **Settings → Secrets and variables → Actions → Repository secrets**.
2. Cadastre os secrets:
   - `GEMINI_API_KEY`: a chave obtida acima (usada apenas no servidor, nunca enviada ao navegador).
   - `GIPHY_API_KEY` *(opcional)*: chave gratuita da API do Giphy (`developers.giphy.com`) para ativar a busca ao vivo de GIFs e stickers na faixa de sobreposições.
   - `GCP_SA_KEY`: JSON da conta de serviço do Google Cloud com permissão de deploy no Cloud Run.
   - `ALLOWED_ORIGINS` *(opcional)*: URL do GitHub Pages (ex.: `https://seu-usuario.github.io`), caso queira usar o front-end lá.
3. Na aba **Actions**, execute **Deploy CapStudio Full-Stack (Cloud Run) → Run workflow**.

## Opção B: Publicar o servidor de IA no Render (gratuito e simples)

1. Sincronize este repositório no GitHub.
2. Crie uma conta em [render.com](https://render.com) e clique em **New → Blueprint** (ou **New → Web Service**).
3. Conecte seu repositório do GitHub — o arquivo `render.yaml` já configura tudo automaticamente.
4. Preencha as variáveis de ambiente solicitadas:
   - `GEMINI_API_KEY`: sua chave da API Gemini (criada em [aistudio.google.com/apikey](https://aistudio.google.com/apikey)).
   - `GIPHY_API_KEY` *(opcional)*: sua chave da API do Giphy (`developers.giphy.com`) para busca de GIFs e stickers.
   - `ALLOWED_ORIGINS`: URL base do seu GitHub Pages (ex.: `https://seu-usuario.github.io`, sem barra no final).
5. Aguarde o deploy finalizar e copie a URL gerada (ex.: `https://capstudio-api.onrender.com`).
6. Teste abrindo `<sua-url>/api/health` no navegador — deve retornar `{"ok":true,"aiConfigured":true,"giphyConfigured":true}`.

> **Alternativa:** você também pode usar Railway, Fly.io ou Google Cloud Run com o `Dockerfile` incluído na raiz do projeto.

## Conectar o GitHub Pages ao servidor de IA (Actions Secrets)

1. No seu repositório do GitHub, abra **Settings → Secrets and variables → Actions → Repository secrets**.
2. Clique em **New repository secret** e crie **`VITE_API_BASE_URL`** com a URL do seu servidor de IA (ex.: `https://capstudio-api.onrender.com`, sem barra no final).
3. Abra **Settings → Pages** e em **Source** selecione **GitHub Actions**.
4. Na aba **Actions**, clique em **Deploy CapStudio to GitHub Pages → Run workflow** (ou faça um novo push na branch `main`).

> **Importante sobre segurança:** não coloque `GEMINI_API_KEY` no build estático do GitHub Pages (ela ficaria exposta no código público do navegador). Configure `GEMINI_API_KEY` apenas no servidor de IA (Opção A ou B) e use `VITE_API_BASE_URL` nos **Actions secrets** do GitHub Pages.

Pronto! O site no GitHub Pages e todos os recursos de IA vão funcionar juntos.

## Opção de endereço único (sem GitHub Pages)

O próprio servidor Node.js já serve o site compilado em `dist/`. Se preferir um único endereço, basta usar a própria URL gerada na Opção A (Cloud Run) ou na Opção B (Render) — nesse caso, deixe `VITE_API_BASE_URL` vazio.
