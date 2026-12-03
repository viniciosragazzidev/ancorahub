# Reavaliar os convertidos sem venda registrada

Criado em 03/12/2026. A Christiane Moté virou Convertido porque disse "só paguei uma mensalidade" do plano
antigo. Desde então palavra-chave não converte mais sozinha, e esta rota relê os convertidos antigos.

Não é tarefa agendada: roda à mão, no terminal do serviço CRM no Coolify.

## O que faz

Para cada lead **Convertido sem venda ativa registrada**, a IA lê a conversa inteira e diz se esta venda
aconteceu, citando o trecho. O trecho é conferido com as mensagens reais.

- Venda comprovada: fica como está.
- Sem prova e **convertido pela IA**: volta para a etapa de antes da conversão (ou Negociação), pelo
  sistema, sem aviso a ninguém. O marcador de venda da IA sai, então uma venda real depois converte de novo.
  Fica a nota no histórico do lead e `aiSaleReview` em `qualification_details`.
- Sem prova e **marcado por uma pessoa**: nunca muda. Sai na lista como `check_by_hand` para conferir.
- IA fora do ar: `skipped`, nada muda.

## 1. Prévia (não muda nada)

```sh
next=""; : > /tmp/reavaliacao.jsonl
while :; do
  r=$(curl --fail --silent --show-error --max-time 290 -H "Authorization: Bearer $CRON_SECRET" \
    "http://127.0.0.1:3000/api/internal/jobs/reavaliar-convertidos?depois=$next")
  echo "$r" >> /tmp/reavaliacao.jsonl
  next=$(echo "$r" | sed -n 's/.*"next":"\([^"]*\)".*/\1/p')
  [ -z "$next" ] && break
done
grep -o '"name":"[^"]*","broker":[^}]*"action":"\(would_revert\|check_by_hand\)"[^}]*' /tmp/reavaliacao.jsonl
```

## 2. Aplicar

Mesmo comando com `?aplicar=1&depois=$next`. Pode repetir: quem voltou não é mais Convertido e não entra de novo.

Parâmetros: `aplicar=1`, `depois=<id do lead>`, `limite` (padrão 40 por chamada), `empresa=<tenant id>`.
Precisa de `CRON_SECRET`.

## Fechamento (Documentação pendente e Em análise)

Mesma rota com `etapa=fechamento`. Relê cada lead nessas etapas (não arquivado) e diz se está mesmo em fechamento.

- `closing` (está em fechamento) ou `unclear`: fica.
- `earlier` (ainda cotando ou negociando) e **foi a IA que moveu**: volta para a etapa de antes (Negociação se a de
  antes também era de fechamento). Na prévia aparece `would_revert`.
- `earlier` movido por pessoa, `sold` (já parece venda) ou `gave_up` (desistiu, vai esperar): `check_by_hand`.
  Nunca muda sozinho: a pessoa registra a venda ou marca perdido.

```sh
n=""; : > /tmp/f.jsonl; while :; do r=$(curl -fsS --max-time 290 -H "Authorization: Bearer $CRON_SECRET" "http://127.0.0.1:3000/api/internal/jobs/reavaliar-convertidos?etapa=fechamento&depois=$n"); echo "$r" >> /tmp/f.jsonl; n=$(echo "$r" | sed -n 's/.*"next":"\([^"]*\)".*/\1/p'); [ -z "$n" ] && break; done; echo FIM
```

Para aplicar: `etapa=fechamento&aplicar=1&depois=$n`.

Desde 03/12 entrevista só feita não converte; entrevista aprovada pela operadora continua convertendo.
