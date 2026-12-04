# Manual rápido para a TI: liberar o AncoraHub na caixa adiantamentos@

Objetivo: o AncoraHub precisa ler os e-mails que chegam em `adiantamentos@ancorasaude.com.br` e responder na
mesma conversa. Tempo estimado: 10 minutos. Precisa ser feito por um administrador do Google Workspace.

## Passo 1: criar a conta de serviço (Google Cloud Console)

1. Abra https://console.cloud.google.com e escolha (ou crie) um projeto da empresa, por exemplo `ancorahub`.
2. Menu **APIs e serviços › Biblioteca**: procure **Gmail API** e clique em **Ativar**.
3. Menu **IAM e administrador › Contas de serviço › Criar conta de serviço**.
   - Nome: `ancorahub-adiantamentos`.
   - Papéis no projeto: **nenhum** (pule essa etapa).
4. Abra a conta criada e anote o **ID exclusivo** (um número comprido, na aba Detalhes).
5. Aba **Chaves › Adicionar chave › Criar nova chave › JSON**. O arquivo baixa sozinho.
6. Entregue esse arquivo ao responsável pelo AncoraHub por um canal seguro (gerenciador de senhas ou arquivo
   compartilhado com acesso restrito). Não mande por e-mail comum nem por WhatsApp. Depois apague a cópia local.

## Passo 2: liberar a delegação (Admin Console)

1. Abra https://admin.google.com.
2. **Segurança › Controles de acesso e de dados › Controles de API › Gerenciar delegação em todo o domínio**.
3. **Adicionar novo**:
   - ID do cliente: o número anotado no passo 1.4.
   - Escopos OAuth (copie exatamente, com a vírgula):
     ```
     https://www.googleapis.com/auth/gmail.readonly,https://www.googleapis.com/auth/gmail.send
     ```
4. **Autorizar**. Pode levar alguns minutos para valer.

## Passo 3: conferir a caixa

`adiantamentos@ancorasaude.com.br` precisa ser um **usuário** do Workspace (com caixa própria). Se hoje for um
grupo ou um alias, avise: o AncoraHub precisa saber qual usuário recebe esses e-mails de fato.

Pronto. Avise o responsável pelo AncoraHub, que coloca a chave no servidor e liga a leitura.

---

## É seguro? O que o AncoraHub pode e não pode fazer

**Pode, e só isto:**
- Ler os e-mails da caixa configurada (`gmail.readonly`).
- Enviar e-mail por ela (`gmail.send`), usado só para responder "aprovado, previsão de pagamento dd/mm" ou
  "recusado, motivo" na mesma conversa do pedido.

**Não pode:**
- Apagar, mover, marcar ou alterar e-mails (o acesso é de leitura; envio não dá poder de mexer na caixa).
- Ver Drive, Agenda, Contatos ou qualquer outro serviço do Google.
- Mudar senhas, usuários, grupos ou configurações do Workspace (a conta de serviço não tem nenhum papel de administrador).

**Ponto de atenção, dito com clareza:** a delegação do Google vale para o domínio inteiro, ou seja, tecnicamente a
chave permitiria ler e enviar e-mail de qualquer usuário da `ancorasaude.com.br`. O Google não tem como travar
isso em uma única caixa. As proteções são:
- O AncoraHub só usa a caixa configurada (`adiantamentos@`), e cada leitura e resposta fica registrada na auditoria do sistema.
- A chave fica guardada só como variável protegida no servidor do AncoraHub (Coolify), fora do código e fora do navegador.
- Os escopos são os mínimos para a tarefa (ler e enviar), sem "modificar" nem acesso total ao Gmail.

**Para desligar a qualquer momento (efeito imediato):**
- Admin Console › Delegação em todo o domínio › apagar a linha do ID do cliente; ou
- Cloud Console › Contas de serviço › `ancorahub-adiantamentos` › Chaves › excluir a chave (ou desativar a conta).

Recomendação: revisar essa delegação a cada 6 meses e trocar a chave se alguém com acesso a ela sair da empresa.
