# Manual rápido para a TI: liberar o botão "Conectar conta Google" do AncoraHub

Objetivo: o AncoraHub precisa ler os e-mails que chegam em `adiantamentos@ancorasaude.com.br` e responder na
mesma conversa. Desde 07/12/2026 isso é feito como nos outros apps: o financeiro clica em **Conectar conta Google**,
entra com a conta da caixa e clica em **Permitir**. A TI só cria, uma vez, o cliente OAuth do AncoraHub.
Tempo estimado: 10 minutos. Precisa de alguém com acesso ao Google Cloud da empresa.

## Passo 1: projeto e Gmail API (Google Cloud Console)

1. Abra https://console.cloud.google.com e escolha (ou crie) um projeto **da organização ancorasaude.com.br**,
   por exemplo `ancorahub`. O projeto precisa estar dentro da organização do Workspace (passo 2).
2. Menu **APIs e serviços › Biblioteca**: procure **Gmail API** e clique em **Ativar**.

## Passo 2: tela de permissão (Google Auth Platform)

1. Menu **Google Auth Platform** (ou "Tela de consentimento OAuth").
2. **Branding**: nome do app `AncoraHub`, e-mail de suporte da empresa.
3. **Público**: escolha **Interno**. Assim só contas `@ancorasaude.com.br` podem conectar, o Google não exige
   revisão do app e a conexão não expira sozinha.

## Passo 3: cliente OAuth

1. **Google Auth Platform › Clientes › Criar cliente**.
   - Tipo: **Aplicativo da Web**. Nome: `AncoraHub CRM`.
   - URIs de redirecionamento autorizados (exatamente):
     ```
     https://crm.ancorasaude.cloud/api/integrations/google/gmail/callback
     ```
2. Copie o **ID do cliente** e a **Chave secreta do cliente**. Entregue ao responsável pelo AncoraHub por canal
   seguro (gerenciador de senhas). Não mande por e-mail comum nem por WhatsApp.

Pronto. O responsável coloca os dois valores no servidor e o financeiro conecta a caixa pela tela.

---

## É seguro? O que o AncoraHub pode e não pode fazer

**Pode, e só isto, e só na conta que alguém conectar e autorizar na tela do Google:**
- Ler os e-mails dessa caixa (`gmail.readonly`).
- Enviar e-mail por ela (`gmail.send`), usado só para responder "aprovado, previsão de pagamento dd/mm" ou
  "recusado, motivo" na mesma conversa do pedido.

**Não pode:**
- Ler ou enviar e-mail de nenhuma outra caixa. Diferente da conta de serviço com delegação, o cliente OAuth não
  dá acesso ao domínio: cada caixa só é lida se o dono dela entrar e clicar em Permitir.
- Apagar, mover, marcar ou alterar e-mails.
- Ver Drive, Agenda, Contatos ou qualquer outro serviço do Google.

**Onde fica o acesso:** o AncoraHub guarda só o token de acesso da conta conectada, criptografado no banco. O ID e a
chave secreta do cliente ficam como variáveis protegidas no servidor (Coolify), fora do código e do navegador.

**Para desligar a qualquer momento (efeito imediato):**
- No AncoraHub: Financeiro › Solicitações › **Desconectar**; ou
- Na conta `adiantamentos@`: https://myaccount.google.com/permissions › AncoraHub › Remover acesso; ou
- Admin Console › Segurança › Controles de API › Acesso de apps de terceiros › bloquear o AncoraHub.

Se uma conta de serviço com delegação já tinha sido criada para isso (versão de 04/12), ela não é mais necessária:
pode apagar a linha em Admin Console › Delegação em todo o domínio e excluir a chave da conta de serviço.
