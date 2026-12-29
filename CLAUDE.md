# Octa (ex-TanqueCerto) — Contexto do Projeto

**Rebrand em 2026-07-24**: o app virou **Octa** (nome, cores, tipografia, ícone —
ver seção Visual). Na máquina PS2 o repo/banco/service ficaram com o nome antigo
de propósito (`/opt/tanquecerto`, banco `tanquecerto`, `tanquecerto.service`);
na VPS de produção o nome novo já foi usado em tudo (`/opt/octa`, `octa.service`)
— ver seção Deploy pra topologia completa.

## O que é

Plataforma colaborativa estilo "Waze dos postos de combustível". Motoristas avaliam postos e um sistema de reputação calcula se o posto é confiável, suspeito ou problemático.

## Stack

| Camada   | Tech                                           |
|----------|------------------------------------------------|
| Backend  | Node.js + Express + MySQL + JWT + bcryptjs     |
| Frontend | React + Vite + Tailwind CSS v4 + Leaflet       |
| Banco    | MySQL 8.4 — schema em `backend/database.sql`   |

## Estrutura de pastas

```
/backend
  app.js                        ← entrada do servidor (porta 3000)
  .env                          ← credenciais (não versionar)
  database.sql                  ← script de criação do banco
  src/
    config/db.js                ← pool MySQL
    controllers/                ← authController, stationsController, reportsController
    services/reputationService  ← lógica good/suspect/bad/unknown
    middlewares/                ← auth (JWT), errorHandler
    routes/                     ← auth, stations, reports
    utils/distance.js           ← fórmula Haversine + bounding-box
    scripts/                    ← backup-db.sh, import-anp-stations.js

/frontend
  src/
    api/api.js                  ← axios com interceptor JWT, proxy /api → localhost:3000
    contexts/AuthContext.jsx    ← user, login(), logout()
    components/
      Header.jsx
      StationCard.jsx
      ReputationBadge.jsx
    pages/
      Home.jsx                  ← mapa Leaflet + lista de postos próximos
      StationDetails.jsx        ← detalhes + stats + avaliações
      AddReport.jsx             ← formulário de avaliação
      AddStation.jsx            ← cadastro com clique no mapa
      Login.jsx / Register.jsx
      Profile.jsx               ← histórico do usuário
```

## Como rodar

### Pré-requisitos
- Node.js instalado
- MySQL 8.4 instalado e rodando

### Primeira vez num PC novo
```bash
# 1. Criar o banco
# Abra o MySQL e rode: backend/database.sql

# 2. Configurar credenciais
# Copie backend/.env.example para backend/.env e preencha:
#   DB_PASSWORD=sua_senha_mysql
#   JWT_SECRET=qualquer_string_longa_aleatoria

# 3. Instalar dependências
cd backend && npm install
cd ../frontend && npm install
```

### Rodar o projeto
```bash
# Terminal 1 — backend (porta 3000)
cd backend
npm run dev

# Terminal 2 — frontend (porta 5173)
cd frontend
npm run dev
```

Acesse: http://localhost:5173

## Cadastro: e-mail confirmado e recuperação de senha

O quórum de confiança do app (MIN_REPORTS, MIN_STATION_FLAGS,
MIN_DISTINCT_USERS, MIN_SERVICE_REVIEWS — todos "N usuários distintos
concordando") quebra fácil se uma pessoa só criar várias contas. Dois
reforços no cadastro:

- **E-mail confirmado obrigatório** (`users.email_verified_at TIMESTAMP
  NULL` — nullable, não boolean, mesmo padrão de `anp_synced_at`/
  `anp_compliance_flag`) — `register()` não loga mais automaticamente
  (senão a trava vira decorativa), só manda e-mail de confirmação;
  `login()` bloqueia com `403 { unverified: true }` até confirmar.
- **Recuperação de senha** — mesmo mecanismo de token da confirmação de
  e-mail (ver abaixo).

**CPF removido do cadastro (2026-08-21)**: existiu por um tempo como chave
de unicidade (`users.cpf CHAR(11) UNIQUE`) — nunca era exibido em tela
nenhuma, nem pro próprio dono, só servia pra impedir uma pessoa criar várias
contas. Decisão do usuário: tirar, porque pedir CPF logo no cadastro é
fricção pesada demais pra esse estágio (poucos usuários, app ainda sem
marca estabelecida) e o app já tem uma barreira anti-fraude mais forte e
menos invasiva que isso — avaliação só é possível depois de abastecer de
verdade, com GPS confirmando presença física no posto (ver seção "Sistema
de reputação"). Criar múltiplas contas pra fraudar continua possível, mas
exige abastecer fisicamente em cada uma — mais caro pra quem for tentar do
que só inventar um CPF válido (checksum é fácil de gerar). A coluna
`users.cpf` foi **apagada dos bancos (PS2 e VPS) em 2026-12-21**, junto com as
menções na política de privacidade e em `/excluir-conta`.

**Tokens de uso único** (`auth_tokens`, `backend/src/services/tokenService.js`)
— uma tabela reutilizável pras duas trilhas (`type ENUM('password_reset',
'email_confirmation')`), token opaco (`crypto.randomBytes` + SHA-256, nunca
texto puro no banco) em vez de JWT — precisa ser revogável antes da
expiração natural (pedir de novo mata o token anterior), o que um JWT não
faz sem uma lista de bloqueio à parte. Confirmação de e-mail é idempotente
por design (duplo clique no link não dá erro, mesmo com o token já
consumido) — diferente de reset de senha, que é estritamente uso único
(replay de link de reset seria sensível, replay de confirmação não).

`forgot-password`/`resend-confirmation` sempre respondem a mesma mensagem
genérica, exista ou não a conta — proteção padrão contra enumeração de
e-mail cadastrado. Rotas novas são todas `POST` (não GET com efeito
colateral, pra um link de e-mail não ser "clicado" sozinho por
scanner/prefetch antes do usuário abrir).

**E-mail transacional via Resend** (`backend/src/services/emailService.js`)
— `fetch` nativo, sem dependência nova (mesmo padrão do script de
importação da ANP). Sem `RESEND_API_KEY`, loga o e-mail no console em vez
de falhar — dá pra testar sem conta no Resend. Nova variável
`APP_BASE_URL` usada só pra montar os links dos e-mails — a única coisa
que precisa mudar pra migrar de host/domínio no futuro (ver DEPLOY.md).

⚠️ **Cuidado de migração**: `email_verified_at` precisa de backfill
(`UPDATE users SET email_verified_at = created_at WHERE email_verified_at
IS NULL`) **antes** de subir o código do gate de login — senão todo
usuário existente fica trancado fora da própria conta no deploy.

## Sistema de reputação

| Tipo de relato | Pontos |
|----------------|--------|
| Positivo       | +2     |
| Suspeito       | -1     |
| Negativo       | -2     |

| Score    | Reputação | Cor      |
|----------|-----------|----------|
| ≥ 5      | good      | Verde    |
| 1 a 4    | suspect   | Laranja  |
| ≤ 0      | bad       | Vermelho |
| < 3 relatos | unknown | Cinza  |

**Só avalia quem abasteceu** (evita falso positivo): `POST /api/reports` exige um
abastecimento do usuário naquele posto **sem avaliação criada depois dele** (mesma
condição do lembrete pendente — `NOT EXISTS report com created_at >= refuel.created_at`,
compara com o instante do registro do abastecimento, não com a data escolhida pelo
usuário — ver bug corrigido no changelog, comparar com `refueled_at` fazia dois ciclos
abastecer→avaliar no mesmo dia se atropelarem).
Avaliou → o refuel deixa de ser elegível, só libera abastecendo de novo; 2 abastecimentos
sem avaliar contam como 1 avaliação. Inelegível → 403. O caminho na UI é abastecer →
"Avaliar agora" (ou o lembrete de 2 dias); não há mais botão "Avaliar" solto nos detalhes.
Limite adicional de 1 avaliação/posto/dia (429) mantido.
O **combustível da avaliação é autoritativo do servidor**: vem do abastecimento elegível
mais recente (`GET /api/stations/:id/reviewable-refuel`), não do cliente — a tela de
avaliação só exibe posto/bandeira/data/combustível em leitura, sem seletor.

**Abastecer só no posto**: `AddRefuel.jsx` pede a posição do usuário e só mostra o
formulário se o GPS estiver a ≤ 200m do posto (`REFUEL_CHECK_RADIUS_KM`, haversine em
`frontend/src/lib/distance.js`). Fora do raio / GPS negado → bloqueio com "Tentar
novamente". `POST /refuels` também valida **no servidor**: exige `latitude`/`longitude`
no body e refaz a mesma conta (`haversineDistance`, `backend/src/utils/distance.js`)
contra as coordenadas reais do posto no banco, recusando (403) se longe — fecha a
brecha de pular o frontend e bater direto na API (GPS falso via navegador continua
possível, é limite de qualquer app web).

**Cooldown anti-fraude**: `POST /api/refuels` recusa (429) se o mesmo usuário já
registrou um abastecimento naquele posto nas últimas **3h** (`MIN_HOURS_BETWEEN_REFUELS`
em `refuelsController`, ancorado em `created_at`). É por posto — abastecer em outro posto
no período segue liberado. `GET /api/stations/:id/refuel-cooldown` checa a mesma regra
**antes** de `AddRefuel.jsx` pedir GPS ou mostrar o formulário — bloqueado, mostra direto
"você já abasteceu aqui recentemente, disponível às HH:MM", sem deixar preencher nada
à toa (antes só descobria no submit, com erro fora da tela — ver changelog).

**Sintomas de combustível (tags), sem texto livre**: o campo de comentário livre foi
removido antes por risco de acusação infundada sem embasamento (coluna
`reports.description` segue no banco, sem uso). No lugar, `POST /api/reports` aceita
`tags` opcional — só válido quando `type` é suspect/bad, vocabulário fechado de 7
sintomas (`engasgo`, `cheiro_cor`, `consumo_pior`, `luz_acesa`, `bomba_suspeita`,
`motor_irregular`, `preco_divergente` — ver `frontend/src/constants/reportTags.js`,
espelhado no `ENUM` de `report_tags.tag`); valores fora da lista ou tags mandadas com
`type=good` são descartados silenciosamente, sem erro. `GET
/api/stations/:id/problem-tags` devolve um resumo agregado por posto, mas só sintomas
com **2+ menções** (com 1 só, o "agregado" reexporia o sintoma daquele relato
específico — contrariaria a decisão de nunca marcar avaliação individual). Exibido em
`StationDetails.jsx` como card "⚠️ Problemas mais citados", só quando a lista vier
não-vazia. Não entra no score de reputação — `reputationService` continua olhando só
`type` (good/suspect/bad), tags são camada informativa à parte.

## Status de existência do posto (station_status)

Qualquer usuário pode cadastrar um posto só com nome e lat/lng — sem dedupe nem
moderação. Pra postos que não existem de verdade (pin errado, trote, posto fechado),
em vez de apagar por tempo sem abastecimento (arriscado: refuels/reports têm ON
DELETE CASCADE em station_id, e ausência de abastecimento não prova que o posto não
existe), o status é **computado na leitura** (stationStatusService.js, sem coluna
nova em stations, sem cron):

```
flagged      flag_count >= MIN_STATION_FLAGS (3)
unconfirmed  senão, se idade >= GRACE_PERIOD_DAYS (14) e nunca teve refuel
active       caso contrário
```

- unconfirmed: só um badge informativo (StationStatusBadge), nunca oculta nada —
  mesmo espírito do bucket unknown da reputação.
- flagged: quórum de POST /api/stations/:id/flag (toggle, tabela station_flags,
  auth) — usuário sinaliza "não encontrei esse posto aqui". Some por padrão de GET
  /api/stations e /api/stations/near, mas nunca é apagado: continua acessível via
  GET /api/stations/:id (link direto), e sai do quórum sozinho se as sinalizações
  forem desmarcadas. O botão de sinalizar em StationDetails.jsx só aparece pra quem
  está dentro do raio de GPS do abastecimento (REFUEL_CHECK_RADIUS_KM), e o
  abastecimento continua liberado normalmente num posto flagged (um abastecimento
  real ali é contraevidência).

## Postos importados da ANP

Além de postos cadastrados por usuário, `stations` recebe uma importação
nacional da API pública (sem autenticação, não documentada oficialmente)
`GET https://revendedoresapi.anp.gov.br/v1/combustivel?numeroPagina=N`
— registro de postos revendedores de todo o Brasil (~46 mil, 10 páginas de
5.000). Script: `backend/scripts/import-anp-stations.js` (`npm run
import:anp`), primeiro script Node do projeto (`backup-db.sh` é shell).

Colunas novas em `stations`: `source ENUM('user','anp')` (discriminador —
`created_by IS NULL` já significa "usuário deletado", não dava pra reusar),
`cnpj`, `anp_codigo_simp` (UNIQUE, chave de upsert idempotente),
`anp_compliance_flag` (NULL = nunca sincronizado, 0 = ok, 1 = pendência no
Programa de Monitoramento da Qualidade dos Combustíveis — na prática quase
sempre 0, escaneei mais de metade da base da ANP procurando um exemplo
positivo e não achei nenhum), `anp_synced_at`.

**Dedup contra posto já cadastrado por usuário** (pra nunca apagar e
recriar — `stations.id` tem `ON DELETE CASCADE` em reports/refuels/
service_reviews/station_flags/fuel_prices, perderia histórico real):
1. Fast path: posto `source='user'` que já tem `anp_codigo_simp` de uma
   sincronização anterior — casa direto pelo ID, sem recalcular distância.
2. Sem isso, compara por Haversine contra postos `source='user'` ainda sem
   vínculo, raio de 100m (mesmo raio do aviso de duplicata em
   `AddStation.jsx`). Casou → `UPDATE` só nos campos da ANP, nunca em
   `name`/`address`/`latitude`/`longitude`/`created_by`/`source`.
3. Sem match nenhum → upsert em lote (`INSERT ... ON DUPLICATE KEY UPDATE`
   por `anp_codigo_simp`), `source='anp'`, `created_by=NULL`.

Não guarda `produtos[]` (lista de combustível do posto — já tem
`fuel_prices`/`reports.fuel_type` fazendo esse papel) nem bairro/cep/
município/uf como colunas separadas (viram uma string formatada só em
`address`, igual ao que o geocoding via Nominatim já devolve).

**Selo na tela de posto**: neutro, informativo, tom igual ao do endereço —
de propósito **sem** cor de alerta (`StationDetails.jsx`), já que é dado
oficial da ANP, não acusação da comunidade. Só aparece em
`GET /api/stations/:id` (campo `anp: {registered, compliance_flag,
synced_at}`), fora de `list`/`near` (endpoints de alto volume).

**Resincronização**: `/etc/cron.d/tanquecerto-anp-sync`, mensal (dado da
ANP muda pouco), roda como `alex`, log em `/var/log/tanquecerto/anp-sync.log`.
Idempotente — seguro rodar de novo manualmente a qualquer momento.

## Painel administrativo

Só leitura, métricas agregadas (totais, engajamento, série de crescimento dos
últimos 30 dias, últimos 10 registros por tabela) — `backend/src/controllers/
adminController.js`, uma rota só (`GET /api/admin/metrics`).

**Quem é admin**: `backend/src/services/adminService.js` — só o e-mail em
`ADMIN_EMAIL` (env var), comparado toda vez no login/`/auth/me`. Sem
`ADMIN_EMAIL` configurado, ninguém é admin (padrão seguro). Nunca vira coluna
no banco nem claim gravado no JWT — o token (`JWT_EXPIRES_IN`, 7 dias) fica
congelado com o `is_admin` de quando foi emitido, então trocar `ADMIN_EMAIL`
só pega no próximo login.

**Duas camadas de portão**: `adminOnly` (backend, `middlewares/adminOnly.js`)
é quem protege de verdade — confere `isAdmin(user.email)` de novo no banco a
cada request, depois do `auth`. `AdminRoute.jsx` (frontend) é só cosmético,
redireciona pra `/mapa` se `!user?.is_admin` — não impede nada sozinho, só
evita expor a tela pra quem não é admin.

**Nunca devolver dado sensível** (hash de senha, telefone) nas queries do painel —
comentário explícito no controller.

**Link condicional em Sidebar e BottomNav**: o item "Painel" fica fora do
array `NAV` compartilhado (`frontend/src/constants/nav.jsx`) — em vez disso,
`Sidebar.jsx` (desktop) e `BottomNav.jsx` (mobile, `ADMIN_ITEM` local) cada
um adiciona o item só quando `user?.is_admin`. Assim vira uma 4ª aba na
barra inferior só pra quem é admin — quem não é continua com as 3 abas de
sempre, sem mudança de layout.

## API — endpoints principais

Todas as rotas vivem sob o prefixo `/api` (igual em dev e produção):

```
POST /api/auth/register             Cadastro (não loga — exige confirmar e-mail)
POST /api/auth/login                Login → retorna JWT (403 se e-mail não confirmado)
GET  /api/auth/me                   Usuário logado
POST /api/auth/forgot-password      Pedir recuperação de senha (resposta genérica sempre)
POST /api/auth/reset-password       Trocar senha via token do e-mail
POST /api/auth/confirm-email        Confirmar e-mail via token (idempotente)
POST /api/auth/resend-confirmation  Reenviar e-mail de confirmação (resposta genérica sempre)

GET  /api/stations               Lista paginada
POST /api/stations               Cadastrar posto (auth)
GET  /api/stations/near          Buscar por GPS (?lat=&lng=&radius=)
GET  /api/stations/:id           Detalhes
GET  /api/stations/:id/stats     Estatísticas de reputação
GET  /api/stations/:id/reports   Avaliações paginadas

POST /api/reports                Criar avaliação (auth, 1/dia/posto; tags opcional em suspect/bad)
GET  /api/reports/mine           Minhas avaliações (auth)

GET  /api/stations/:id/problem-tags  Sintomas de combustível mais citados (agregado, 2+ menções)
POST /api/stations/:id/flag      Sinalizar/desmarcar "este posto não existe" (auth)

GET  /api/health                 Healthcheck

POST /api/refuels                 Registrar abastecimento (auth, vehicle_id opcional,
                                   latitude/longitude obrigatórios)
GET  /api/refuels/mine            Meus abastecimentos, paginado (auth, ?vehicle_id= filtra)
GET  /api/refuels/pending-reviews Lista de avaliações pendentes, combustível e atendimento (auth)
GET  /api/stations/:id/refuel-cooldown  Checagem prévia do cooldown de 3h (auth)

POST   /api/vehicles              Cadastrar veículo: brand/model/year/default_fuel_type (auth)
GET    /api/vehicles/mine         Meus veículos, com consumption[] por combustível (auth)
PUT    /api/vehicles/:id          Editar veículo (auth, só o dono)
PUT    /api/vehicles/:id/default  Definir como carro padrão (auth, desmarca os demais)
DELETE /api/vehicles/:id          Remover veículo (auth, só o dono)

GET  /api/stations/:id/vehicle-stats  Consumo médio (km/l) por veículo neste posto

PUT    /api/refuels/:id             Editar abastecimento (auth, só o dono; sem GPS/cooldown)
DELETE /api/refuels/:id             Excluir abastecimento (auth, só o dono)

GET  /api/admin/metrics             Métricas agregadas do painel (auth + admin only)
```

## Visual

- Tema dark navy (`#060d1f`) + laranja (`#ff7a00`) — desde o rebrand pra Octa (era dourado `#f59e0b`)
- Tokens de cor definidos em `frontend/src/index.css` (`@theme`: navy-950/900/800/750/600, accent, rep-*)
- Cores de reputação em JS: `frontend/src/constants/reputation.js` (manter em sincronia com o @theme)
- Fontes: Poppins (títulos) + Inter (corpo) — era Space Grotesk antes do rebrand
- Ícone: `OctaIcon` (SVG próprio, `frontend/src/assets/`), kit de 10 ícones da marca substituindo emoji solto
- Mapa: CartoDB Dark Matter (dark tile gratuito)
- Marcadores coloridos por reputação no mapa
- Ponto laranja = posição do usuário
- Página de apresentação pública em `/` (antes da tela de login), separada do mapa logado

## Status atual

- [x] Backend completo (auth, postos, relatos, reputação)
- [x] Frontend completo (todas as telas)
- [x] Visual dark navy + dourado aplicado
- [x] Fix: posição GPS cacheada no localStorage (postos recarregam ao voltar ao mapa)
- [x] Refactor de robustez: interceptor 401 + logout automático, ProtectedRoute,
      erros de rede visíveis (ErrorMessage + retry), GPS negado tratado, rota 404,
      tokens Tailwind, componentes compartilhados (AuthLayout, SuccessOverlay)
- [x] Produção: API sob `/api`, Express serve `frontend/dist` (NODE_ENV=production)
- [x] Guia de deploy Linux + MariaDB + Tailscale HTTPS: ver `DEPLOY.md`
- [x] Prompt "Você está abastecendo?" ao abrir a Home (logado, toda vez): localiza o
      usuário, acha posto cadastrado por perto (`useRefuelPrompt.js` +
      `RefuelCheckPrompt.jsx`) e leva direto pro abastecimento; se não achar, oferece
      cadastrar o posto com endereço preenchido via reverse geocoding Nominatim
      (`lib/geocode.js`, sem API key).
- [x] Fluxo invertido: cadastrar posto / concluir abastecimento leva para o
      abastecimento e só depois para a avaliação (nunca mais direto pra avaliação).
      Avaliação tem opção "aguardar para testar o combustível" (não envia nada) e
      vem com o tipo de combustível pré-preenchido quando chega de um abastecimento.
- [x] Lembrete de avaliação pendente: `GET /api/refuels/pending-review` (sem tabela
      nova — deriva comparando `refuels` sem `reports` correspondente) alimenta um
      prompt "Avaliar {posto}" (`usePendingReviewPrompt.js` + `PendingReviewPrompt.jsx`)
      que aparece depois do prompt de abastecimento, no máximo 1x/dia (localStorage),
      numa janela de 2 a 9 dias após o abastecimento (depois disso expira sozinho).
- [x] Removido o campo de texto livre da avaliação (frontend apenas — coluna
      `reports.description` continua existindo no banco, só não é mais usada).
- [x] Botão neon (`Button.jsx` variant `neon`, verde `rep-good` com glow) + fundo
      `--color-void` (preto puro) para os prompts de tela cheia, estilo Uber.
- [x] Bug corrigido: validação de `notes` em `POST /refuels` rejeitava `null`
      explicitamente (faltava `{ nullable: true }`), travando qualquer abastecimento
      sem observação — já estava assim antes desta sessão, não relacionado às
      mudanças acima.

- [x] PWA instalável: `frontend/public/manifest.json` + ícones (192/512,
      `⛽` sobre navy-950) + service worker mínimo sem cache
      (`frontend/public/sw.js`, registrado em `main.jsx`). Nova tela
      `/instalar` (`Install.jsx`, usa `AuthLayout`) detecta Android
      (botão nativo via `beforeinstallprompt`, fallback manual em 4s se
      não disparar), iOS (passo a passo Safari, sem prompt nativo),
      já-instalado (`display-mode: standalone`) e desktop. Link no rodapé
      do Login.
- [x] Cadastro de veículos (marca/modelo/ano, texto livre) — tabela `vehicles`,
      CRUD completo (`POST`/`GET mine`/`PUT :id`/`DELETE :id` em `/api/vehicles`),
      aba "Meus Carros" em `Profile.jsx` (adicionar/editar ✎/remover ✕).
      Abastecimento (`AddRefuel.jsx`) pré-seleciona o carro cadastrado mais
      recentemente (dropdown pra trocar se tiver mais de um), com cadastro
      rápido inline se o usuário não tiver nenhum ainda, e link "Gerenciar
      veículos" direto pra aba certa do Perfil.
- [x] Consumo médio por posto (km/l): quando um veículo é selecionado no
      abastecimento, o KM do odômetro vira **obrigatório** (antes era opcional).
      `GET /api/stations/:id/vehicle-stats` calcula a distância entre dois
      abastecimentos consecutivos do mesmo veículo (janela `LEAD()`, MySQL 8+) e
      atribui o km/l ao posto/combustível do abastecimento mais antigo do par.
      Só mostra a média com **mínimo de 3 medições** por marca/modelo/ano/combustível
      (mesmo critério do `MIN_REPORTS` da reputação). Exibido em `StationDetails.jsx`
      na seção "Consumo médio por veículo", **lado a lado** com a avaliação por
      texto (Positivo/Suspeito/Negativo) — não substitui, é aditivo.
- [x] **Fix importante de CSS**: `index.css` tinha um reset (`* { margin:0;
      padding:0 }`) fora de qualquer `@layer`. No Tailwind v4, CSS fora de layer
      sempre vence sobre CSS em layer (as utilities do Tailwind vivem em
      `@layer utilities`) — isso zerava `mb-8`, `p-4`, `space-y-*` etc **no app
      inteiro**, não só num lugar. Era a causa real do "formulário
      espremido/encostado no canto". Corrigido envolvendo o reset em
      `@layer base`. **Ao adicionar CSS solto em `index.css` no futuro, sempre
      colocar dentro de `@layer base` (ou `components`) — nunca fora —, senão
      ele volta a atropelar qualquer utility do Tailwind.**
- [x] Fix: linha de veículo em "Meus Carros" estourava a tela (misturava
      `cardClass` com `block` embutido + `flex` no mesmo elemento — os dois
      brigando pelo `display`). Agora usa um card dedicado sem esse conflito,
      e a barra de abas do Perfil rola horizontalmente sozinha
      (`overflow-x-auto` + `flex-shrink-0`) em vez de arrastar a página
      inteira quando não cabem as 4 abas numa tela estreita.
- [x] Preço médio calculado dos abastecimentos: `GET /api/stations/:id/prices`
      mescla o preço manual (`fuel_prices`, "última informação vence" — quem
      informa por último sobrescreve, sem histórico) com uma média de
      `total_value/liters` dos abastecimentos reais dos **últimos 15 dias**
      (janela pra não pegar preço desatualizado). Mostrado lado a lado em
      `StationDetails.jsx`: preço manual em destaque + "méd. abastec." embaixo
      quando os dois existem; se só houver média calculada (sem preço manual
      informado ainda), ela vira o valor principal com o nº de abastecimentos.
      Aditivo — não tira o "+ Informar" manual, só soma um sinal mais difícil
      de forjar (exige abastecimento de verdade registrado no app).

- [x] Flag "tanque cheio" (`refuels.full_tank`, default 1, migração aplicada):
      o km/l só usa pares de abastecimentos de tanque cheio **sem parcial entre
      eles** (`NOT EXISTS` com comparação de tuplas em `getVehicleStats`) — um
      parcial no meio invalidava a conta. Checkbox "Completei o tanque"
      (marcado por padrão) em `AddRefuel.jsx`. Preço médio e lembrete de
      avaliação continuam contando parciais.
- [x] Aviso (não bloqueante) de KM menor que o do último abastecimento do
      carro — `GET /vehicles/mine` agora retorna `last_km` por veículo.
- [x] Busca por nome/bandeira na Home (filtro client-side, lista + marcadores)
      e preço da gasolina no card (`gas_price` no `/stations/near`: manual tem
      prioridade, senão média 15 dias; duas queries agrupadas, não por posto).
- [x] Fix z-index: controles do Leaflet (zoom/atribuição, z 1000) vazavam por cima
      dos overlays de tela cheia (`FullScreenPrompt`/`SuccessOverlay`, subidos p/ 1100).
- [x] Avaliação só após abastecimento + combustível autoritativo do servidor, e
      abastecer só estando no posto (GPS ≤ 200m) — ver seção "Sistema de reputação".
- [x] Cooldown anti-fraude de 3h entre abastecimentos do mesmo usuário no mesmo posto
      (429 em `POST /api/refuels`) — ver seção "Sistema de reputação".
- [x] Status de existência do posto (`active`/`unconfirmed`/`flagged`), computado na
      leitura sem coluna nova nem cron — ver seção "Status de existência do posto".
      Sinalização comunitária (`station_flags`, quórum de 3) oculta posto da
      busca por padrão sem nunca apagar; badge "não confirmado" pra posto antigo
      sem abastecimento é só informativo.
- [x] Sintomas de combustível como tags fechadas em vez de texto livre
      (`report_tags`, 7 opções, só suspect/bad) — ver seção "Sistema de reputação".
      Resumo agregado por posto (2+ menções) em vez de expor avaliação individual;
      não entra no score de reputação.
- [x] Carro padrão (`vehicles.is_default`): o primeiro carro cadastrado já nasce
      padrão; `PUT /vehicles/:id/default` troca (desmarca os demais, só um por
      vez). `GET /vehicles/mine` ordena padrão primeiro. Abastecimento
      (`AddRefuel.jsx`) pré-seleciona o carro padrão em vez do mais recente
      cadastrado; sem nenhum definido, cai pro mais recente (fallback antigo).
      Perfil mostra badge "⭐ Padrão" + botão ☆ pra definir nos outros.
- [x] Combustível padrão por carro (`vehicles.default_fuel_type`, nullable):
      definido no formulário de carro do Perfil (select opcional). Ao selecionar
      esse carro no abastecimento (pré-seleção automática ou troca manual no
      dropdown), o combustível do formulário já vem preenchido — só se o carro
      tiver um padrão definido, senão mantém o que já estava selecionado.
- [x] Confirmação ao excluir carro: clicar em ✕ no Perfil não apaga mais na
      hora — o card vira "Excluir {carro}? Não / Sim, excluir" inline antes de
      chamar `DELETE /vehicles/:id`.
- [x] Lista de abastecimentos do Perfil mostra o carro usado (🚗 marca modelo)
      quando o abastecimento tem `vehicle_id` — `GET /refuels/mine` ganhou
      `LEFT JOIN vehicles`.
- [x] Botão "Abastecer" do mapa fica inteligente: dentro do raio de GPS do posto
      (mesmo `REFUEL_CHECK_RADIUS_KM`) vai direto pro abastecimento; fora do raio
      abre o Google Maps com rota (`openRoute`, movido pra `lib/directions.js`,
      compartilhado com o card da lista). **Substitui o prompt "Você está
      abastecendo?"** (item acima — `useRefuelPrompt.js`/`RefuelCheckPrompt.jsx`
      apagados) por um botão flutuante "⛽ Abastecer" que só aparece no mapa quando
      o GPS confirma presença num posto cadastrado, sem interromper quem não está
      em posto nenhum. Cadastro manual de posto continua pela aba de navegação; só
      a sugestão automática de cadastrar saiu.
- [x] Bloqueio de cooldown antes de abrir a tela de abastecimento — ver seção
      "Sistema de reputação" (`GET /api/stations/:id/refuel-cooldown`).
- [x] Bug corrigido: elegibilidade de avaliação comparava com `refueled_at` (só a
      data, sem hora) em vez de `created_at` do abastecimento, em
      `reportsController::create`, `stationsController::getReviewableRefuel` e
      `refuelsController::pendingReview` — dois ciclos abastecer→avaliar no mesmo
      posto no mesmo dia calendário se atropelavam (o segundo abastecimento nunca
      ficava elegível, com a mensagem enganosa "precisa abastecer antes"). Corrigido
      nos 3 lugares — ver seção "Sistema de reputação".
- [x] Lista "Postos próximos" e mapa integrados: tocar um posto na lista centraliza
      o mapa nele e abre o popup do marcador (`MapFlyTo`, mesmo padrão do
      `LocateUser`, usa `markerRefs` pra chamar `.openPopup()`); o card selecionado
      ganha botões "🧭 Rota" e "Ver detalhes →" inline — `StationCard` virou `div`
      clicável (`role="button"`) em vez de `<button>`, pra comportar botões
      aninhados (mesmo padrão já usado nos favoritos do Perfil). Com abastecer e
      rota cobertos pelo mapa, o botão "⛽ Abastecer" saiu de "Ver detalhes"
      completamente — em qualquer caminho de entrada (mapa, lista, Perfil).
- [x] Rate limiting em `/api/auth/login` (10 tentativas/15min) e
      `/api/auth/register` (5/1h), por IP (`express-rate-limit`,
      `backend/src/middlewares/authRateLimit.js`), resposta no mesmo formato
      `{ error }` dos outros 429 do app. `app.set('trust proxy', 'loopback')`
      adicionado — necessário pro rate limit enxergar o IP real do cliente quando
      o `tailscale serve` for ativado (hoje o acesso é direto pelo IP do Tailscale,
      sem proxy no meio).
- [x] Backup automático do banco: `backend/scripts/backup-db.sh` (mysqldump
      `--single-transaction`, senha via `--defaults-extra-file` temporário —
      não aparece em `ps aux`), cron diário às 3h (`/etc/cron.d/tanquecerto-backup`,
      fora do repo, roda como `alex` — o usuário real do systemd, `DEPLOY.md`
      descreve um usuário `tanquecerto` dedicado que não existe de fato no
      servidor) com rotação de 14 dias. Dumps em `/var/backups/tanquecerto/` —
      fora de `/opt/tanquecerto` de propósito, fora da árvore do git como
      proteção extra além do `.gitignore`. Só local por enquanto; cópia externa
      (rclone/S3) fica pra quando houver destino definido.
- [x] Validação server-side de GPS no abastecimento — ver seção "Sistema de
      reputação".
- [x] Onboarding do consumo médio (km/l): dica dispensável (💡, "vista uma vez
      pra sempre" via localStorage, `useOnboardingTip.js` + `OnboardingTip.jsx`,
      reaproveitável pra dicas futuras) perto do checkbox "Completei o tanque"
      em `AddRefuel.jsx`, explicando que o abastecimento **seguinte** (em
      qualquer posto, não precisa ser o mesmo) é o que fecha a conta do km/l.
- [x] Consumo médio: pessoal por veículo (soma medidas de **todos** os postos
      onde o carro abasteceu, não só um) exibido no Perfil → Meus Carros
      (`GET /vehicles/mine` ganhou `consumption: [{fuel_type, avg_consumption,
      samples}]`). A CTE de cálculo (pares de tanque-cheio consecutivos via
      `LEAD()`, antes só dentro de `getVehicleStats`) foi extraída pra
      `backend/src/services/consumptionService.js` (`MEASUREMENTS_CTE`),
      compartilhada entre posto e pessoal. Média **pública do posto**
      (`GET /stations/:id/vehicle-stats`) passa a exigir **3 usuários
      diferentes** com o mesmo perfil de veículo
      (`COUNT(DISTINCT user_id) >= MIN_DISTINCT_USERS`, era só `COUNT(*) >= 3`
      medições que podiam ser todas da mesma pessoa) — evita que o hábito de um
      usuário só defina a média pública do posto. Texto vazio de "Consumo médio
      por veículo" em `StationDetails.jsx` atualizado pra explicar isso.
- [x] Perfil: aba "Abastecimentos" passa a ser a primeira (e a padrão ao abrir
      a tela), "Avaliações" vai pro final (era a primeira). Aba ganha filtro
      por carro (`<select>`, "Todos os carros" + cada veículo) — filtra lista
      **e** totais (Total/Litros/Gasto) via `GET /refuels/mine?vehicle_id=`, no
      servidor (não só a página já carregada no navegador).
- [x] Fix do N+1 em `GET /stations/near`: a reputação era a última consulta
      por posto dentro do loop de distância (preço e status já tinham sido
      agrupados antes) — agora uma query só (`station_id IN (ids)`, relatos
      agrupados em JS antes de `buildStats`). A função passa de `1 + N + 2 + 2`
      consultas pra uma quantidade constante de 6, não importa quantos postos
      estejam no raio. Adendo depois da importação da ANP: a query de
      candidatos em si (antes do Haversine) ganhou filtro de bounding-box em
      SQL (`backend/src/utils/distance.js::boundingBox`) — antes escaneava
      `stations` inteira em todo refresh do mapa, inofensivo com poucos postos
      manuais, inviável com ~46 mil postos nacionais na mesma tabela.
- [x] Importação nacional de postos da ANP + selo de conformidade — ver seção
      "Postos importados da ANP".
- [x] E-mail confirmado obrigatório e recuperação de senha no cadastro —
      ver seção "Cadastro: e-mail confirmado e recuperação de senha".
- [x] **CPF removido do cadastro** (2026-08-21) — pedia fricção demais pro
      estágio atual do app; a barreira física (GPS + abastecimento real)
      já cobre o mesmo problema de forma mais leve. Ver seção acima.
- [x] **Rebrand: TanqueCerto → Octa** (nome, cores laranja, fontes Poppins+Inter,
      ícone próprio, kit de 10 ícones da marca) — ver seção Visual. Repo/DB/
      service mantiveram o nome antigo de propósito.
- [x] Página de apresentação pública em `/` (antes do login) + confirmação de
      senha no formulário de cadastro.
- [x] Fix de rolagem nas telas de autenticação em telas baixas (mobile
      landscape / notebooks pequenos).
- [x] **Painel administrativo** com métricas agregadas, restrito ao e-mail em
      `ADMIN_EMAIL` — ver seção "Painel administrativo". Link aparece na
      Sidebar (desktop) e como 4ª aba condicional na BottomNav (mobile),
      só quando `user.is_admin`.
- [x] Cadastro de posto: pino do mapa já vem marcado na posição do GPS do
      usuário, com opção de ajustar arrastando.
- [x] Editar e excluir abastecimentos (`PUT`/`DELETE /api/refuels/:id`,
      inclusive trocar de veículo) — corrige registro com carro errado sem
      distorcer o consumo médio pra sempre; sem GPS/cooldown (não se aplica a
      correção de registro antigo). Edição inline no card do Perfil.
- [x] **Política de privacidade + exclusão de conta** (2026-09-09, no ar em
      produção — preparação pra Google Play, ver seção "Publicação na Google
      Play"). Páginas
      estáticas `frontend/public/privacidade.html` e `.../excluir-conta.html`
      (HTML puro, sem depender de JS, visual Octa inline), servidas pelo
      `express.static` do build. `app.js` ganhou aliases de URL limpa em
      produção: `/privacidade`, `/politica-de-privacidade` (301 → `/privacidade`)
      e `/excluir-conta`, antes do fallback SPA. Exclusão de conta in-app:
      `DELETE /api/auth/me` (auth + confirma a senha no body → 401 "Senha
      incorreta." se errada) faz `DELETE FROM users` e o `ON DELETE CASCADE`
      do schema limpa tudo (auth_tokens, reports/report_votes/report_tags,
      favorites, vehicles, refuels, service_reviews, station_flags,
      fuel_prices); `stations.created_by` é `SET NULL`, o posto fica no mapa
      sem dono. UI em `Profile.jsx` (seção "Excluir minha conta" abaixo das
      abas, pede senha, link "Saiba mais" → `/excluir-conta`). Links de rodapé
      em `Landing.jsx` e `Login.jsx`. E-mail de contato usado nas páginas:
      **`contato@octa.eco.br`** — depende de esse endereço existir de fato
      (encaminhamento a criar na Hostinger ou via Cloudflare Email Routing).

**Estado em 2026-08-26: tudo implementado, testado, publicado em produção
(PS2 **e** VPS — ver seção Deploy), commitado e enviado ao GitHub — árvore de
trabalho limpa nas duas máquinas.** Sessões anteriores fecharam o rebrand
pra Octa, o painel admin, a edição de abastecimentos, a remoção do CPF do
cadastro, o hardening do firewall (ver "TLS/firewall da VPS"), e **migraram
a produção pra uma segunda VPS Hostinger** (`2.25.119.168`) — a primeira
usava menos de 10% dos recursos contratados (KVM2, sem usuários reais
ainda), então trocou por uma menor/mais barata via setup replicado do zero
+ DNS cutover na Cloudflare, testado e confirmado no ar. **Pendência real
deixada pra próxima sessão**: cancelar a assinatura da VPS antiga
(`187.77.245.160`, alias `octa-vps-old`) depois de alguns dias estáveis, e
remover o alias do `~/.ssh/config`. **Atualização 2026-09-09**: o usuário
confirmou que a VPS antiga (`187.77.245.160`) segue de pé de propósito
rodando um jogo de teste até o dia de cancelar — não mexer nela nem no
alias.

**Em andamento (desde 2026-09-09): publicação na Google Play** — ver seção
"Publicação na Google Play (TWA)". Primeira etapa concluída e no ar em
produção: política de privacidade (`/privacidade`) e exclusão de conta
(`/excluir-conta` + `DELETE /api/auth/me`). E-mail `contato@octa.eco.br`
já criado pelo usuário (Cloudflare Email Routing → Gmail dele).

**2026-11-09 — Usabilidade: cards flutuantes + reorganização Perfil / "Meu Tanque"**
(pedido do usuário: botões de editar/excluir carro e abastecimento colados demais,
toque acidental). Só frontend, sem mudança de API. Testado com Playwright na PS2
(390px e 1366px): editar/excluir abastecimento, excluir/adicionar carro, definir
padrão, voltar do Android fechando o card.
- `components/BottomSheet.jsx`: card flutuante no padrão do painel do mapa
  (sobe de baixo no celular, modal no desktop) + `SheetButton` (48px, largura
  total) + `SheetDeleteAction` (exclusão em 2 etapas, separada por linha).
- `hooks/useSheet.js`: amarra o card a `?item=`/`?acao=` na URL — abrir empilha
  histórico, então o **voltar do Android fecha o card** (importante no TWA).
- **Nova aba "Meu Tanque"** (`/tanque`, `pages/Tank.jsx`) no lugar da aba Perfil
  (BottomNav/Sidebar), ícone de bomba **provisório** (o usuário vai mandar o SVG
  definitivo → trocar em `constants/nav.jsx`). Sub-abas `?aba=abastecimentos|
  veiculos|favoritos`. Tocar num abastecimento/carro abre o card dele com
  todas as ações (`components/tank/RefuelSheet.jsx`, `VehicleSheet.jsx`);
  edição acontece dentro do card (`RefuelForm.jsx`, `VehicleForm.jsx`).
  "Adicionar carro" virou botão que abre card (antes era form fixo no topo).
  Favoritos: tocar abre o posto; o ✕ da lista saiu (desfavoritar pelo ♥ do posto).
- **Perfil** (`/profile`) agora só tem dados do usuário, "Minhas avaliações" e
  seção Conta (Sair e Excluir conta, ambos confirmados em card). Acesso pelo
  avatar no Topbar (celular) ou pelo avatar/nome no rodapé da Sidebar (desktop).
  Não é mais aba → ganhou botão voltar. `/mapa` passou a não ter botão voltar
  (é aba).
- Pendência antiga, não resolvida aqui: `/refuels/mine` devolve só os 20 mais
  recentes e a lista não pagina.

**2026-11-10 — Perfil: dados pessoais, alterar senha, "Sobre"**
- Backend: `PUT /api/auth/me` (nome + telefone; telefone opcional, 10–11
  dígitos, guardado **só dígitos** — `normalizePhone`, também aplicado no
  cadastro) e `PUT /api/auth/me/password` (exige senha atual, recusa senha
  igual, rate limit `changePasswordLimiter` 10/15min). Senha atual errada
  responde 401 — não desloga porque o interceptor do axios ignora `/auth/*`.
  `POST /auth/login` passou a devolver `phone` e `created_at` (igual ao
  `/auth/me`) — sem isso, um usuário recém-logado abriria "Dados pessoais"
  com telefone vazio e apagaria o telefone ao salvar.
- Frontend: Perfil → Conta ganhou "Dados pessoais" e "Alterar senha" (cards
  `components/profile/PersonalDataForm.jsx` / `ChangePasswordForm.jsx`),
  "No Octa desde <mês/ano>" no topo e seção "Sobre o Octa" (política de
  privacidade, contato). `AuthContext.updateUser`. Máscara em `lib/phone.js`.
  E-mail fica só leitura (troca de e-mail exige reconfirmação — não feito).
- **Política de privacidade e Data safety atualizadas**: o cadastro já
  coletava telefone opcional e nenhum dos dois mencionava — corrigido
  (`privacidade.html` "Última atualização: 10/11/2026"; PLAYSTORE.md seção 7
  ganhou a linha "Número de telefone — opcional").

**2026-12-29 — Card de chegada no posto + avaliações pendentes** (branch
`card-chegada-e-pendencias`, ainda sem deploy)
- ⚠️ **Deploy**: rodar `backend/migrations/2026-12-29-covers-until.sql` no banco
  **antes** de subir o código (o código antigo ignora a coluna; o novo quebra sem ela).
- **Card de chegada** (`useStationArrival.js` + `ArrivalCard.jsx`): abrir o app (ou
  voltar pra ele) a até 200m de um posto mostra a reputação e "Vou abastecer" /
  "Não vou abastecer". Só com GPS novo e preciso, nunca a posição salva. Respondeu,
  não pergunta de novo no mesmo posto por 3h. Com postos vizinhos, deixa trocar.
- **Bomba vermelha no mapa** (`PendingReviewPump.jsx`): lista as pendências. Substitui
  o prompt de tela cheia `PendingReviewPrompt` (apagado). Fica escondida enquanto o
  card está aberto e não aparece no preenchimento do abastecimento; ao concluir, a
  tela de sucesso já oferece as pendências anteriores.
- **Regra de elegibilidade** num lugar só: `reviewEligibilityService.js`. A avaliação
  guarda `covers_until` (created_at do abastecimento avaliado): dá baixa nele e nos
  anteriores do mesmo posto, nunca nos mais novos. Antes, com dois abastecimentos no
  mesmo posto, a avaliação do anterior caía no de hoje. Vale sobre o que está descrito
  em "Sistema de reputação". Pendência não expira mais em 9 dias.

Também existe uma automação de Instagram em construção (pausada),
documentada separadamente em `/opt/SERVIDOR.md` — não faz parte deste
app/repo.

**Nota operacional:** o usuário disse que pode parar/reiniciar o `tanquecerto.service`
direto pra testar, sem precisar montar instância isolada em `127.0.0.1` toda vez —
só tomar cuidado pra não deixar frontend e backend fora de sincronia (rodar
`npm run build` já publica o dist ao vivo, então terminar as duas pontas antes de
buildar).

**2026-12-21 — Backup da produção consertado**: o cron `octa-backup` falhava toda
noite desde a migração de VPS (2026-08-26), sem nenhum dump guardado, porque
`/var/backups/octa` era do root e `backup-db.sh` não era executável. Corrigido
(pasta do `alex`, script com `+x` também no git) e testado. Conferir de vez em
quando: `ssh octa-vps "ls -la /var/backups/octa"`.

**2026-12-21 — Sync da ANP na produção consertado**: mesmo tipo de falha. O cron
`octa-anp-sync` nunca rodou na VPS nova porque o `alex` não podia criar
`/var/log/octa-anp-sync.log` (última sync dos dados: 2026-08-01). Log criado com
dono `alex`; próxima rodada em 2027-01-01, 3h. Além disso, o **DNS da própria ANP
falha de forma intermitente** (`ns1.anp.gov.br` responde `208.91.112.55`, IP de
bloqueio da Fortinet; `ns.embratel.net.br` responde vazio), então o cron da VPS
tenta até 6 vezes, a cada 30 min. Erro `fetch failed` no log costuma ser isso. **Numa futura migração de VPS,
conferir dono e permissão das pastas/logs dos crons.**

## Deploy

**Duas máquinas, não confundir** (descoberto/documentado em 2026-08-09 depois
de uma sessão perder esse contexto e debugar um "bug" que na verdade era
deploy desatualizado na VPS):

| | PS2 (esta máquina) | VPS de produção |
|---|---|---|
| Uso | Onde o Claude Code roda/edita o repo; acesso Tailscale pra testar/trabalhar do celular | **Produção real** — `octa.eco.br`, e-mail transacional, usuários de verdade |
| Path | `/opt/tanquecerto` | `/opt/octa` |
| Service | `tanquecerto.service` | `octa.service` (mesmo padrão: systemd, `node app.js`, Express serve `frontend/dist`) |
| Banco | MariaDB local, db `tanquecerto` | MariaDB local na VPS, db própria |
| Acesso | Tailscale (`ps2.tailb0512a.ts.net`, tailnet only) | `https://octa.eco.br` via Cloudflare (proxied) → IP `2.25.119.168` (Hostinger) |
| SSH a partir daqui | — | `ssh octa-vps` (alias em `~/.ssh/config`, chave `~/.ssh/octa_vps`, usuário `root`) |

Histórico: começou só na PS2 via Tailscale (fase de teste, é o que o
`DEPLOY.md` original descreve). Subiu pra uma primeira VPS Hostinger em
~2026-07-31 e virou a produção de verdade, com domínio próprio e e-mail
configurado. A PS2 continua ativa — é onde a sessão do Claude Code roda e
onde o usuário também acessa via Tailscale do celular quando precisa —
mas **não é mais onde os usuários reais batem**; qualquer fix de UI/bug
reportado pelo usuário no celular provavelmente é sobre a VPS, não a PS2.

**Migração de VPS em 2026-08-26**: trocada por uma VPS menor/mais barata —
a primeira (KVM2, 2 vCPU/8GB) estava usando menos de 10% dos recursos (só o
usuário de teste, ~4 abastecimentos reais, nenhum usuário externo ainda),
sem sentido pagar por capacidade ociosa enquanto a divulgação não traz
volume. Setup replicado do zero (Node 24, MariaDB 10.11, nginx + mesmo
certificado Cloudflare Origin CA, firewall **já nascendo restrito só à
Cloudflare**, systemd, crons de backup/ANP), banco migrado via
`mysqldump`/restore (schema + dados: postos da ANP, usuário, abastecimentos).
Testado ponta a ponta (inclusive com a VPS antiga desligada de propósito,
pra confirmar que nada mais dependia dela) antes de trocar o DNS. A VPS
antiga (`187.77.245.160`, alias `octa-vps-old` em `~/.ssh/config`) ficou
ligada como rede de segurança por alguns dias — **cancelar a assinatura na
Hostinger e remover o alias depois de confirmar estabilidade** (isso ainda
não foi feito na sessão que escreveu esta nota — conferir se já rolou).

**Fluxo de deploy** (as duas ficam em sync manualmente, sem CI/CD):
1. Editar/testar na PS2 (`/opt/tanquecerto`), commit + push pro GitHub
   (`origin` = `github.com/alesk3-wq/tanquecerto-app`, **repositório público** —
   nunca commitar segredo/senha real ali, nem de contas de teste; `.env` já é
   ignorado e nunca foi commitado, conferido em 2026-09-11).
2. `ssh octa-vps "cd /opt/octa && git pull"`.
3. Mudança só de frontend: `cd frontend && npm run build` (Express serve o
   `dist/` na hora, sem restart). Mudança de backend: reiniciar
   `systemctl restart octa.service` na VPS também.
4. Local `npm run build` na PS2 também, se quiser manter as duas máquinas
   com o mesmo `dist/` publicado (não é estritamente necessário pro usuário
   final, só pra consistência quando ele testar via Tailscale).

Detalhes de provisionamento (systemd, MariaDB, Tailscale HTTPS) em
`DEPLOY.md` — escrito na fase só-Tailscale, pode estar desatualizado sobre
a VPS/Cloudflare/domínio; não confiar cegamente, conferir contra a VPS real
se for mexer em infra.

### TLS/firewall da VPS — só Cloudflare fala com a origem

Na VPS, nginx (`/etc/nginx/sites-available/octa.eco.br`) termina TLS na
porta 443 com um **certificado Origin CA da própria Cloudflare**
(`/etc/ssl/cloudflare/octa.eco.br.pem`+`.key`) e faz proxy pra
`127.0.0.1:3000` (Express). Esse certificado só é confiável *pra Cloudflare*
— não é um certificado público. Isso é intencional (modo "Full (strict)" da
Cloudflare), mas só funciona em segurança se **ninguém conseguir bater
direto no IP da VPS** pulando a Cloudflare.

**Incidente original 2026-08-11** (na VPS antiga, `187.77.245.160`, desde
então migrada — ver nota de migração acima): o `ufw` liberava 80/443 pra
"Anywhere" (qualquer IP), então dava pra conectar direto no IP e receber o
certificado Origin CA "errado" — foi exatamente isso que causou erro de
certificado ao abrir o link `octa.eco.br` pelo navegador embutido do
Instagram. Corrigido restringindo 80/443 no `ufw` só aos ranges oficiais da
Cloudflare (`https://www.cloudflare.com/ips-v4` e `ips-v6`). **A VPS nova
(2.25.119.168) já nasceu com essa restrição desde o primeiro dia**, então
esse incidente específico não deveria se repetir — mas se a Cloudflare
atualizar esses ranges no futuro (já aconteceu uma vez, ganhou um bloco v4 a
mais entre 2026-08-11 e 2026-08-26), o firewall da VPS precisa ser
atualizado do mesmo jeito, senão passa a bloquear tráfego legítimo.

Verificação rápida de que está correto:
```bash
# via Cloudflare — deve dar 200
curl -s -o /dev/null -w "%{http_code}\n" https://octa.eco.br/api/health
# direto no IP — deve travar/sem resposta (bloqueado)
curl -sk --max-time 6 --resolve octa.eco.br:443:2.25.119.168 https://octa.eco.br/
```

## Publicação na Google Play (TWA)

Iniciado em 2026-09-09. O usuário já tem conta na Play Console (**conta
pessoal** — cai na regra de teste fechado com 12 testadores por 14 dias antes
de liberar produção). O Octa é PWA, então o caminho é **TWA (Trusted Web
Activity)** empacotado com **Bubblewrap** (CLI oficial do Google) — envolve o
site ao vivo num app Android fino, valida por Digital Asset Links, gera um
`.aab`. Sem reescrever em React Native pro lançamento.

Progresso:
- [x] **Política de privacidade** no ar (`/privacidade`) e **exclusão de conta**
      in-app + web (`/excluir-conta`, `DELETE /api/auth/me`) — ver entrada no
      "Status atual". Deploy PS2 + VPS em 2026-09-09.
- [x] E-mail **`contato@octa.eco.br`** criado pelo usuário (Cloudflare Email
      Routing → Gmail).
- [ ] `assetlinks.json` em `https://octa.eco.br/.well-known/` com o
      SHA-256 da chave de assinatura (depende da chave existir).
- [ ] Instalar Bubblewrap na PS2 (precisa de JDK 17 + Android SDK),
      `bubblewrap init --manifest https://octa.eco.br/manifest.json`,
      definir package name (sugestão `br.eco.octa`), gerar `.aab`.
- [ ] Play App Signing + guardar/backup da upload key.
- [ ] Ficha da loja: ícone 512, feature graphic 1024×500, ≥2 screenshots,
      descrições curta/longa.
- [ ] Formulário de Segurança de Dados (tem que bater com a política:
      localização precisa em primeiro plano, e-mail, nome, atividade no app;
      sem compartilhamento com terceiros pra publicidade; exclusão de conta
      disponível), classificação de conteúdo (IARC), público-alvo (18+).
- [ ] Conta de teste pro time de revisão do Google (o app exige login).
- [ ] Teste fechado: 12 testadores por 14 dias (conta pessoal) → produção.

Detalhe do manifest atual (`frontend/public/manifest.json`): nome "Octa",
ícones 192/512/512-maskable, `display: standalone`, `theme_color`/
`background_color` `#060d1f`, `orientation: portrait`, `scope`/`start_url` `/`.
Já satisfaz o mínimo do Bubblewrap.

## Próximas features planejadas (roadmap)

- Filtro por tipo de combustível no mapa
- Notificações quando próximo de posto suspeito
- Upload de fotos
- Gamificação (pontos por avaliação)
- App mobile (React Native)
- IA para detectar padrões de fraude
