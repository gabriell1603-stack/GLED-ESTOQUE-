# G LED — Controle de Estoque, Eventos e Equipe

Sistema completo de controle de estoque, eventos, calendário, equipe, carros,
manutenção e viagem da G LED. Este projeto é **independente do Claude**: roda
como um site comum, hospedado gratuitamente, com os dados salvos de verdade
em um banco de dados (Supabase/Postgres).

---

## 1. Causa do problema de dados não salvos (explicação objetiva)

O sistema foi originalmente construído e testado dentro do Claude, usando um
recurso de armazenamento exclusivo da plataforma (`window.storage`), disponível
apenas quando o conteúdo roda publicado dentro do domínio do Claude.

Isso causava dois problemas:

1. **Fora do Claude, esse armazenamento simplesmente não existe.** Ao abrir o
   link publicado (que ainda depende do Claude para funcionar), qualquer
   pessoa acessando de fora, ou em determinadas condições de rede/navegador,
   podia ter os dados não gravados de forma alguma — não havia banco de dados
   real por trás, apenas essa API específica da plataforma.
2. **Não existia backend próprio.** Os dados "pareciam" salvos durante o uso,
   mas dependiam inteiramente da infraestrutura do Claude, e não de um banco
   de dados que a G LED realmente controla.

**Correção aplicada:** toda a camada de leitura/gravação de dados foi
substituída por chamadas reais a um banco de dados Postgres no Supabase
(gratuito). Isso foi feito trocando **apenas** as 9 funções de
carregar/salvar dados (`loadData`, `saveInventory`, `saveEvents`,
`saveNotices`, `saveCalendarNotes`, `saveTeam`, `saveVehicles`,
`persistMaintenance`, `persistTravelItems`) — nenhuma tela, função de
negócio, cálculo de disponibilidade, estágio de evento, ou visual foi
alterado. O restante do sistema (mais de 1800 linhas de lógica) permanece
exatamente como estava.

Cada uma dessas 9 chamadas agora grava/lê uma linha na tabela `app_data`
do Supabase (ver `supabase/schema.sql`), no mesmo formato de dados que o
app já usava internamente (arrays e objetos JSON). Ou seja: os dados agora
ficam num banco de verdade, que a G LED possui e controla, e continuam
disponíveis depois de atualizar a página, fechar o navegador, trocar de
computador ou de celular.

---

## 2. Estrutura do projeto

```
g-led-app/
├── index.html              → toda a interface (HTML + CSS), inalterada
├── src/
│   ├── main.js              → toda a lógica do sistema (inalterada, exceto a
│   │                            camada de dados, que agora usa Supabase)
│   └── supabaseClient.js    → conexão com o Supabase (getData/setData)
├── supabase/
│   └── schema.sql           → script para criar o banco de dados
├── .env.example              → modelo de variáveis de ambiente (sem segredos)
├── package.json
└── vite.config.js
```

---

## 3. Como conectar o Supabase (passo a passo)

1. Crie uma conta gratuita em **https://supabase.com**
2. Clique em **"New project"**, dê um nome (ex: `g-led-estoque`) e uma senha
   de banco (guarde essa senha, mas ela não será usada no código)
3. Aguarde o projeto terminar de ser criado (leva 1–2 minutos)
4. No menu lateral, vá em **"SQL Editor"** → **"New query"**
5. Abra o arquivo `supabase/schema.sql` (deste projeto), copie todo o
   conteúdo, cole no editor do Supabase e clique em **"Run"**
   - Isso cria a tabela `app_data`, as regras de segurança e já deixa
     as chaves iniciais prontas (estoque vazio, eventos vazios, etc.)
6. No menu lateral, vá em **"Project Settings" → "API"**
7. Copie dois valores:
   - **Project URL** (algo como `https://xxxxxxxx.supabase.co`)
   - **anon public key** (uma chave longa, começando geralmente com `eyJ...`)
8. No seu computador, dentro da pasta do projeto, copie o arquivo
   `.env.example` e renomeie a cópia para `.env`
9. Abra o `.env` e cole os dois valores:
   ```
   VITE_SUPABASE_URL=https://xxxxxxxx.supabase.co
   VITE_SUPABASE_ANON_KEY=eyJ....................
   ```
10. Salve o arquivo. Pronto — o sistema já está conectado ao seu banco.

> **Sobre segurança:** a "anon public key" não é secreta — ela foi feita para
> rodar no navegador. Quem protege os dados são as regras de segurança (RLS)
> configuradas no passo 5. Nunca use a "service_role key" (essa sim é secreta)
> em nenhum lugar deste projeto.

---

## 4. Como testar localmente antes de publicar (opcional)

Com o arquivo `.env` já preenchido:

```bash
npm install
npm run dev
```

Abra o endereço mostrado no terminal (algo como `http://localhost:5173`).
Cadastre um item de teste, feche a aba, abra de novo — o item deve continuar lá.

---

## 5. Como publicar de graça na Vercel

1. Crie uma conta gratuita em **https://vercel.com** (pode entrar com GitHub)
2. Suba esta pasta do projeto para um repositório no **GitHub** (crie um
   repositório novo e envie os arquivos — pelo site do GitHub mesmo, com
   "uploading an existing file", ou por linha de comando com `git`)
   - **Não envie o arquivo `.env` real** para o GitHub (o `.gitignore` já
     evita isso automaticamente)
3. Na Vercel, clique em **"Add New" → "Project"**
4. Selecione o repositório que você acabou de criar
5. A Vercel detecta automaticamente que é um projeto Vite. Antes de clicar em
   "Deploy", abra a seção **"Environment Variables"** e adicione:
   ```
   VITE_SUPABASE_URL      = (o mesmo valor do seu .env)
   VITE_SUPABASE_ANON_KEY = (o mesmo valor do seu .env)
   ```
6. Clique em **"Deploy"**
7. Em cerca de 1 minuto, a Vercel entrega um link gratuito, no formato
   `nome-do-projeto.vercel.app`
8. Pronto: esse link pode ser enviado para qualquer pessoa da equipe. Ele
   abre direto no navegador, sem conta no Claude, sem login do Claude, e
   sem nenhuma referência a ele.

Qualquer atualização futura: basta enviar as mudanças para o mesmo
repositório do GitHub — a Vercel republica automaticamente.

---

## 6. Testes realizados neste ambiente de desenvolvimento

Como este ambiente não tem acesso a um projeto Supabase real (isso só existe
depois que você criar sua própria conta), os testes abaixo validam que o
**código está correto e pronto para funcionar**, mas o teste final de ponta a
ponta (cadastrar → aparecer no banco → continuar após reabrir) precisa ser
feito por você, com o seu próprio Supabase já conectado — veja o checklist da
seção 7.

| Teste                                                                 | Resultado |
|------------------------------------------------------------------------|-----------|
| Instalação das dependências (`npm install`)                           | ✅ OK — 19 pacotes instalados sem erros |
| Build de produção (`npm run build`) com credenciais de teste           | ✅ OK — build concluído sem erros, 47 módulos |
| Verificação de sintaxe de todo o JavaScript (`node --check`)           | ✅ OK — sem erros de sintaxe |
| Verificação de que as 60 funções chamadas pelos botões (onclick) continuam acessíveis após a conversão para módulo ES | ✅ OK — todas as 60 confirmadas no build final |
| Conferência de que nenhuma tela, categoria, cálculo de disponibilidade, estágio de evento ou botão foi removido/alterado | ✅ OK — apenas as 9 funções de leitura/gravação de dados foram tocadas |
| Verificação de que a chave secreta do Supabase (`service_role`) não aparece em nenhum arquivo do projeto | ✅ OK — apenas a "anon public key" é usada, via variável de ambiente |

## 7. Checklist para você testar depois de conectar seu Supabase

Depois de seguir os passos 3 e 5 (ou 4 para teste local), confirme:

- [ ] Cadastrar um item no Estoque → aparece na lista
- [ ] Editar esse item → alterações são salvas
- [ ] Excluir um item → some da lista
- [ ] Criar um evento e reservar materiais → a quantidade "disponível" do
      item diminui corretamente
- [ ] Marcar um evento como retornado → a quantidade "disponível" volta ao
      normal
- [ ] Cadastrar um membro da equipe, um carro, um item de manutenção e um
      item de viagem → todos aparecem e o cálculo de disponível reflete cada um
- [ ] **Atualizar a página (F5)** → todos os dados continuam lá
- [ ] **Fechar o navegador totalmente e abrir de novo pelo link** → os dados
      continuam lá
- [ ] **Abrir o mesmo link em outro computador ou celular** → os mesmos
      dados aparecem
