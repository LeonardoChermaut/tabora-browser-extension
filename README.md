# Tabora

> **Idioma:** Português (BR) · [English](./README.en.md)

**Tabora** é uma extensão para Chrome (Manifest V3, v1.1.0) que também roda como aplicação web em Next.js. Ela centraliza a organização de abas, a personalização visual de páginas por URL e ferramentas rápidas de inspeção sem depender da abertura do DevTools completo do navegador.

---

## Por que o Tabora existe

Quem trabalha com dezenas de abas abertas costuma esbarrar em três atritos recorrentes: perder contexto entre guias parecidas, não conseguir identificar rápido uma aba específica e precisar abrir o DevTools inteiro só para conferir um cookie, um cabeçalho de rede ou testar uma requisição.

O Tabora resolve isso mantendo tudo acessível em três superfícies que compartilham o mesmo núcleo de interface e estado:

1. **Popup da extensão** — acesso rápido pelo ícone na barra do navegador.
2. **Painel flutuante (Float)** — janela sobreposta à própria página via Shadow DOM, que pode ser arrastada, redimensionada, minimizada em uma barra discreta ou configurada para acompanhar você ao trocar de aba.
3. **Painel completo** — visão ampla em página dedicada para organizar sessões, coleções e ferramentas de desenvolvimento com mais espaço.

---

## O que o sistema faz hoje

### Abas, Sessões e Customização
- **Gerenciamento de abas:** listar, ativar, fechar, fixar (pin), favoritar, duplicar e mover abas entre janelas.
- **Sessões:** salvar conjuntos de abas abertas, restaurar, atualizar, duplicar, excluir e importar/exportar em JSON.
- **Customização por URL (sem reload):** alterar título (substituição, prefixo ou sufixo), favicon e cor da página diretamente pelo *content script* e restaurar o estado original quando quiser.
- **Captura de tela:** ação direta na aba **Recursos** (no popup e no painel flutuante) para capturar a aba visível e baixar a imagem.

### Painel Flutuante (Shadow DOM)
- **Toolbar única e controles de janela:** barra superior arrastável com área livre, botões de minimizar e fechar agrupados à direita e link direto para o painel completo no rodapé.
- **Arraste e redimensionamento unificados:** lógica única baseada em Pointer Events com `setPointerCapture` e `requestAnimationFrame`, gravando posição e tamanho no storage apenas ao soltar o ponteiro.
- **Modo minimizado ocioso (*idle*):** ao minimizar, o `iframe` interno é desmontado para não manter listeners nem consumo em segundo plano; ao maximizar novamente, o painel carrega os dados da aba atual sob demanda.
- **Aba persistente:** opção nas configurações (tanto no painel flutuante quanto na tela de Configurações) que faz o float acompanhar as trocas de aba — atualizando o conteúdo quando maximizado, acompanhando em modo ocioso quando minimizado e pausando automaticamente em abas restritas do navegador (como `chrome://`), retomando na próxima aba normal.

### Coleções e Dados do Navegador
- **Coleções locais:** notas, snippets de código, workspaces e clipboard de sessão.
- **Integração com APIs do Chrome:** leitura e gerenciamento de favoritos (`bookmarks`), histórico (`history`), downloads (`downloads`) e captura de eventos de área de transferência.

### Ferramentas de Inspeção (sem `eval`)
- **Storage & Cookies:** leitura, edição, criação e remoção de `localStorage`, `sessionStorage` e cookies por domínio.
- **Rede, HTML e Console:** inspeção injetada via `chrome.scripting` (captura de requisições, metadados/DOM da página e executor de console seguro compatível com a CSP `script-src 'self'` do MV3).
- **Testador de API e utilitários locais:** envio de requisições HTTP com cabeçalhos e corpo editáveis, além de utilitários rápidos de texto/dados.

### Navegação, Busca e Idioma
- **Busca global (Command Palette):** acessível pelo botão de busca, com botão fechar (`X`), clique fora e retorno automático de foco ao fechar.
- **Internacionalização (i18n):** interface completa em **Português (BR)** e **Inglês (EN)**, além de temas claro e escuro sincronizados.

---

## Como funciona por baixo dos panos (Arquitetura & UML)

O projeto segue uma arquitetura em camadas orientada por *features*: **`Presentation → Application → Domain ← Infrastructure`**. Cada *feature* é isolada (uma feature não importa outra), enquanto contratos, UI base, i18n e adaptadores transversais ficam em `shared/`.

Como o Service Worker do Manifest V3 é efêmero, **nenhum estado durável fica apenas em memória**: preferências e estado do painel flutuante passam pelo `StorageService` (que abstrai `chrome.storage.local`/`session` na extensão e `localStorage` no modo web).

### 1. Visão em Camadas e Contextos MV3

```mermaid
flowchart TD
  subgraph UI["Presentation (React 19 + Next.js App Router)"]
    Dash["Painel Completo"]
    Popup["Popup & Iframe do Float"]
    SettingsUI["Configurações & Busca Global"]
  end

  subgraph Content["Content Script (Página Web)"]
    OverlayCtrl["FloatingOverlayController"]
    DragCtrl["DragResizeController"]
    Shadow["Shadow DOM + Iframe Isolado"]
    CustSession["CustomizationSession"]
  end

  subgraph SW["Background Service Worker (MV3)"]
    Router["MessageRouter + Handlers"]
    TabListener["TabEventsListener (Debounce + Last-Wins)"]
    Delivery["FloatingDeliveryService"]
  end

  subgraph Shared["Domain & Shared Infrastructure"]
    Storage["StorageService (chrome.storage / localStorage)"]
    ChromeAdapters["Chrome Adapters (tabs, scripting, action, etc.)"]
    Domain["Regras Puras (Geometria, Transições, URLs Restritas)"]
  end

  UI -->|"runtime.sendMessage / Storage"| Router
  Popup <-->|"window.postMessage (drag, minimize, close)"| OverlayCtrl
  OverlayCtrl --> DragCtrl
  OverlayCtrl --> Shadow
  TabListener --> Delivery
  Delivery -->|"tabs.sendMessage / scripting.executeScript"| OverlayCtrl
  Router --> ChromeAdapters
  OverlayCtrl --> Storage
  TabListener --> Storage
  UI --> Storage
  OverlayCtrl -.-> Domain
  Delivery -.-> Domain
```

### 2. Fluxo de Troca de Aba com "Aba Persistente"

Quando a opção **Aba persistente** está ligada, o Background coordena a mudança de aba aplicando *debounce* e controle de sequência ("a última vence") para evitar duplicatas ou painéis fantasma em trocas rápidas:

```mermaid
sequenceDiagram
  actor User as Usuário
  participant Chrome as Chrome Tabs API
  participant Listener as TabEventsListener (SW)
  participant Delivery as FloatingDeliveryService
  participant OldTab as Aba Anterior (content.js)
  participant NewTab as Nova Aba (content.js)

  User->>Chrome: Troca rapidamente para outra aba
  Chrome->>Listener: onActivated(tabId, windowId)
  Note over Listener: Debounce de 60ms + seq monotônica
  Listener->>Listener: Lê floatingPersistentTab e floatingState do StorageService
  Listener->>Delivery: detachTransient(previousTabId)
  Delivery->>OldTab: CONTENT_FLOATING_CLOSE { transient: true }
  OldTab-->>OldTab: Desmonta Shadow DOM (sem gravar closed)

  alt Nova aba é restrita (chrome:// ou extensão)
    Listener-->>Listener: Ignora injeção e mantém estado no storage
  else Aba normal
    Listener->>Delivery: deliverCommand(tabId, CONTENT_FLOATING_OPEN, { preserveMinimized: true })
    Delivery->>NewTab: Envia comando (ou injeta content.js antes)
    alt Estado minimized === true
      NewTab-->>NewTab: Monta apenas a barra minimizada (iframe desmontado / idle)
    else Estado minimized === false
      NewTab-->>NewTab: Monta painel e iframe sob demanda com dados da nova aba
    end
  end
```

### 3. Ciclo de Estados do Painel Flutuante

```mermaid
stateDiagram-v2
  [*] --> Closed

  Closed --> Maximized: Abrir pelo popup / botão flutuante
  Maximized --> Minimized: Clicar em Minimizar (desmonta iframe -> modo idle)
  Minimized --> Maximized: Clicar na barra minimizada (monta iframe sob demanda)

  Maximized --> Closed: Clicar em Fechar
  Minimized --> Closed: Clicar em Fechar na barra

  state "Aba Persistente Ligada" as Persist {
    Maximized --> Maximized: Troca de aba normal (move e atualiza estado)
    Minimized --> Minimized: Troca de aba normal (move em modo idle)
  }
```

### Estrutura de Diretórios

- `app/` — rotas Next.js (`/`, `/popup`) e estilos globais.
- `extension/` — entrypoints MV3 (`background/` com composition root, router, handlers, listeners e services; `content/` com content script).
- `features/` — módulos isolados por domínio (`floating`, `popup`, `tabs`, `sessions`, `customization`, `collections`, `clipboard`, `developer`, `settings`, `profile`, `i18n`, `browser`).
- `shared/` — `StorageService`, adaptadores Chrome, constantes de mensagens/chaves, hooks, i18n e componentes base de UI.
- `scripts/` — build de produção da extensão (`dist/`), geração de ícones e verificadores de qualidade.
- `images/` — diretório reservado para imagens e capturas visuais da documentação.

---

## Exemplo visual: como importar a extensão no navegador

Antes de seguir o passo a passo abaixo, veja como o processo aparece no Google Chrome:

1. **Ative o Modo do desenvolvedor (1) e clique em Carregar sem compactação (2):**

   ![Ativar Modo do desenvolvedor e Carregar sem compactação em chrome://extensions](./images/chrome-developer-mode.jpg)

2. **Selecione a pasta `dist` (3), confirme o cartão do Tabora e fixe o ícone na barra (4):**

   ![Selecionar a pasta dist, confirmar o cartão Tabora e fixar na barra](./images/chrome-load-unpacked.jpg)

---

## Como instalar e usar

### Pré-requisitos
- **Node.js** (versão LTS recomendada)
- **pnpm** (`corepack enable` ou `npm i -g pnpm`)
- **Google Chrome** ou navegador baseado em Chromium (**versão 116 ou superior**, exigida pelo `manifest.json`)

### Passo a passo — Modo Extensão (Chrome)

1. **Clone o repositório e entre na pasta do projeto:**
   ```bash
   git clone <url-do-repositorio>
   cd tabora-extension
   ```

2. **Instale as dependências:**
   ```bash
   pnpm install
   ```

3. **Gere o pacote da extensão (`dist/`):**
   ```bash
   pnpm build:extension
   ```
   > Esse comando exporta a interface Next.js de forma estática, compila os scripts de background/content com TypeScript, adapta os assets para a CSP do Manifest V3 e gera tudo pronto dentro de `dist/`.

4. **Abra a página de extensões do navegador:**
   - Na barra de endereços do Chrome, digite exatamente `chrome://extensions` e pressione **Enter**.
   - *(Em navegadores baseados em Chromium, o caminho equivalente também funciona: `edge://extensions` no Edge ou `brave://extensions` no Brave).*

5. **Ative o Modo do desenvolvedor:**
   - No canto superior direito da tela, ligue a chave **Modo do desenvolvedor** (*Developer mode*) conforme indicado no marcador **1** da imagem acima.
   - Assim que ativar, uma barra superior aparecerá com o botão **Carregar sem compactação** (*Load unpacked*).

6. **Importe a pasta `dist`:**
   - Clique em **Carregar sem compactação** (*Load unpacked* — marcador **2**).
   - Na janela de seleção de pasta, entre no diretório do projeto e selecione a pasta **`dist`** (por exemplo: `D:\Code\tabora-extension\dist` no Windows ou `~/tabora-extension/dist` no Linux/macOS — marcador **3**). Não selecione a pasta raiz do repositório, pois o `manifest.json` final pronto para execução fica dentro de `dist/`.

7. **Confirme e fixe o Tabora na barra:**
   - O cartão **Tabora 1.1.0** aparecerá ativado na lista (marcador **4**).
   - Clique no ícone de **quebra-cabeça** (Extensões) no canto superior direito do navegador e clique no **alfinete (Fixar)** ao lado de **Tabora** para mantê-lo visível na barra.

> **Para atualizar após alterar o código:** rode `pnpm build:extension` novamente e clique no botão de recarregar (ícone de seta circular) dentro do cartão do Tabora em `chrome://extensions`.

> **Nota sobre páginas restritas:** por regra de segurança do próprio Chrome, nenhuma extensão pode injetar painéis flutuantes em páginas internas (`chrome://`, `chrome-extension://`, Chrome Web Store). Nessas páginas, o Tabora recorre automaticamente ao popup padrão.

### Passo a passo — Modo Web (Desenvolvimento de UI)

Se você quiser visualizar ou desenvolver a interface rapidamente no navegador sem precisar recompilar a extensão a cada mudança:

```bash
pnpm install
pnpm dev
```

- **Painel completo:** `http://localhost:3000`
- **Popup / Float:** `http://localhost:3000/popup`

No modo web, a persistência funciona normalmente usando `localStorage` via `StorageService`.

---

## Scripts disponíveis

| Comando | O que faz |
|---|---|
| `pnpm dev` | Inicia o servidor de desenvolvimento Next.js na porta `3000`. |
| `pnpm build` | Executa o build padrão do Next.js (dispara `pnpm lint` antes via `prebuild`). |
| `pnpm build:extension` | Gera o pacote completo da extensão MV3 na pasta `dist/`. |
| `pnpm build:all` | Roda `pnpm lint`, `next build` e `build:extension` em sequência. |
| `pnpm lint` | Executa o ESLint em `app`, `components`, `features`, `hooks`, `lib`, `shared` e `extension`. |

---

## Licença

Software proprietário — **Todos os Direitos Reservados**. Consulte o arquivo [LICENSE](./LICENSE) para os termos completos de autoria e restrições de uso.
