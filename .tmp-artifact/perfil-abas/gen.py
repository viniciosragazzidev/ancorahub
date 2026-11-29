import io, os
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "project")
STYLE = """body{margin:0;background:#fff}
.gx{--surface:#fff;--surface-muted:#f1f1f5;--foreground:#0b0b12;--text-secondary:#4b4b59;--text-muted:#666674;--border:rgb(16 16 40 / .08);--action:oklch(62% .2 255);--action-soft:oklch(62% .2 255 / .1);--action-text:oklch(48% .2 258);--success:#0f7a4d;--warning:#a15c00;--danger:#d4263a;font-family:Inter,system-ui,sans-serif;color:var(--foreground);background:#fff;letter-spacing:-.01em;-webkit-font-smoothing:antialiased}
.gx *{box-sizing:border-box}.num{font-variant-numeric:tabular-nums}
.card{display:flex;flex-direction:column;gap:14px;padding:18px 20px;background:var(--surface);border:1px solid var(--border);border-radius:1.5rem}
.head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.t{margin:0;font-size:16px;font-weight:500}.m{margin:0;font-size:12px;color:var(--text-muted);line-height:1.5}
.pill{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:0 18px;border-radius:9999px;border:0;font:inherit;font-size:14px;font-weight:500;white-space:nowrap}
.pri{background:var(--action);color:#fff}.qu{background:#fff;border:1px solid var(--border);color:var(--foreground)}.sm{min-height:36px;padding:0 14px}
.badge{display:inline-flex;align-items:center;min-height:24px;padding:0 10px;border-radius:9999px;font-size:12px;font-weight:500;background:var(--surface-muted);color:var(--text-secondary);white-space:nowrap}
.good{background:color-mix(in oklab,var(--success) 10%,white);color:var(--success)}.warn{background:color-mix(in oklab,var(--warning) 10%,white);color:var(--warning)}.bad{background:color-mix(in oklab,var(--danger) 9%,white);color:var(--danger)}.info{background:var(--action-soft);color:var(--action-text)}
.seg{display:inline-flex;padding:3px;border-radius:9999px;background:var(--surface-muted);border:1px solid var(--border)}.sb{min-height:38px;padding:0 14px;border:1px solid transparent;border-radius:9999px;background:transparent;font:inherit;font-size:14px;font-weight:500;color:var(--text-muted)}.on{background:#fff;color:var(--foreground);border-color:var(--border)}
.row{display:flex;align-items:center;gap:12px;min-height:56px;padding:6px 12px 6px 8px;border-radius:9999px}
.chk{display:grid;place-items:center;width:28px;height:28px;margin:8px;border-radius:9999px;border:1.5px solid rgb(16 16 40 / .25);background:#fff;flex:none}
.body{display:flex;flex-direction:column;gap:2px;flex:1;min-width:0}.rt{font-size:14px;font-weight:500}.rm{font-size:12px;color:var(--text-muted)}
.av{display:grid;place-items:center;width:36px;height:36px;border-radius:9999px;background:var(--surface-muted);font-size:12px;font-weight:500;color:var(--text-secondary);flex:none}
.di{display:grid;place-items:center;width:36px;height:36px;border-radius:12px;background:var(--surface-muted);color:var(--text-secondary);flex:none}
.dr{display:flex;align-items:center;gap:12px;padding:10px 4px;border-top:1px solid rgb(16 16 40 / .06)}
.bar{height:6px;border-radius:9999px;background:var(--surface-muted);overflow:hidden}.bar span{display:block;height:100%;width:33%;background:var(--success);border-radius:9999px}
.drop{display:flex;flex-direction:column;gap:10px;padding:16px;border:1px dashed rgb(16 16 40 / .16);border-radius:1.25rem}
.in{min-height:44px;padding:0 16px;border-radius:9999px;border:1px solid var(--border);background:var(--surface-muted);font:inherit;font-size:14px;width:100%}
.thread{display:flex;flex-direction:column;gap:6px;padding:12px;border-radius:1.25rem;background:var(--surface-muted)}
.bub{display:flex;flex-direction:column;gap:4px;max-width:78%;padding:9px 12px 7px;border-radius:16px;background:#fff;font-size:14px;line-height:1.45}.out{align-self:flex-end;background:var(--action-soft)}.bt{align-self:flex-end;font-size:12px;color:var(--text-muted)}
.menu{width:300px;padding:8px;border-radius:1.5rem;background:#fff;border:1px solid var(--border);box-shadow:0 16px 40px rgb(16 16 40 / .14)}
.mg{display:flex;flex-direction:column;gap:2px;padding:4px 0}.mg+.mg{border-top:1px solid var(--border)}.mt{margin:4px 12px 2px;font-size:12px;color:var(--text-muted)}
.mi{display:flex;align-items:center;min-height:44px;padding:0 14px;border-radius:9999px;font-size:14px}.danger .mi{color:var(--danger)}
.aib{display:flex;flex-direction:column;gap:10px;padding-top:14px;border-top:1px solid var(--border)}.chip{display:inline-flex;align-items:center;min-height:24px;padding:0 10px;border-radius:9999px;border:1px solid var(--border);font-size:12px;color:var(--text-secondary)}
.co{display:flex;flex-direction:column;gap:6px;padding:12px 14px;border-radius:16px;background:var(--surface-muted)}
.person{display:flex;align-items:center;gap:12px;padding:12px 14px;border:1px solid var(--border);border-radius:1.25rem}
"""

def page(title, w, h, body):
    return ("<!doctype html>\n<html lang=\"pt-BR\">\n<head>\n<meta charset=\"utf-8\">\n<title>" + title + "</title>\n"
            "<script src=\"./support.js\"></script>\n</head>\n<body>\n<x-dc>\n<helmet>\n"
            "<link rel=\"preconnect\" href=\"https://fonts.googleapis.com\">\n"
            "<link href=\"https://fonts.googleapis.com/css2?family=Inter:wght@400;500&amp;display=swap\" rel=\"stylesheet\">\n"
            "<style>\n" + STYLE + "</style>\n</helmet>\n"
            "<div class=\"gx\" style=\"width:" + str(w) + "px;min-height:" + str(h) + "px;padding:24px;display:flex;flex-direction:column;gap:16px\">\n"
            + body + "\n</div>\n</x-dc>\n"
            "<script type=\"text/x-dc\" data-dc-script data-props='{\"$preview\":{\"width\":" + str(w) + ",\"height\":" + str(h) + "}}'>\n"
            "class Component extends DCLogic { renderVals() { return {}; } }\n</script>\n</body>\n</html>\n")

FILE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3h7l5 5v13H7zM14 3v5h5"></path></svg>'
REQ = '<span style="font-weight:400;color:var(--text-muted)">· obrigatório</span>'
LINK = 'style="color:var(--action-text);text-decoration:none"'

boards = {
"Tarefas.dc.html": ("Aba Tarefas", 800, 420, """<section class="card" aria-label="Tarefas">
<div class="head"><div class="seg" role="group" aria-label="Tarefas"><button type="button" class="sb on">Abertas 2</button><button type="button" class="sb">Concluídas 1</button></div><button type="button" class="pill pri">Nova tarefa</button></div>
<div class="row"><button type="button" class="chk" aria-label="Concluir Confirmar rede na Tijuca"></button><span class="body"><span class="rt">Confirmar rede na Tijuca</span><span class="rm num"><span style="color:var(--warning);font-weight:500">Venceu 27/11 às 12:00</span> · Vitória Augusto</span></span></div>
<div class="row"><button type="button" class="chk" aria-label="Concluir Enviar cotação"></button><span class="body"><span class="rt">Enviar cotação Amil S380</span><span class="rm num">Prazo 28/11 às 16:00 · Vitória Augusto</span></span><span class="badge bad">Urgente</span></div>
</section>"""),
"Documentos.dc.html": ("Aba Documentos", 800, 780, f"""<section class="card"><div class="head"><div><p class="t">1 de 3 obrigatórios aprovados</p><p class="m">Faltam 2 para avançar.</p></div><span class="badge num">33%</span></div><div class="bar"><span></span></div></section>
<section class="card">
<div class="dr" style="border-top:0"><span class="di">{FILE}</span><span class="body"><span class="rt">RG ou CNH do titular {REQ}</span><span class="rm"><a href="#doc" {LINK}>rg-mariana.pdf</a></span></span><span class="badge good">Aprovado</span><button type="button" class="pill qu sm">Trocar</button></div>
<div class="dr"><span class="di">{FILE}</span><span class="body"><span class="rt">Comprovante de residência {REQ}</span><span class="rm"><a href="#doc" {LINK}>conta-luz-out.pdf</a></span></span><span class="badge warn">Em revisão</span><button type="button" class="pill qu sm">Trocar</button></div>
<div class="dr"><span class="di">{FILE}</span><span class="body"><span class="rt">Certidão dos dependentes {REQ}</span><span class="rm">Ainda não enviado</span></span><span class="badge">Falta enviar</span><button type="button" class="pill qu sm">Enviar</button></div>
</section>
<section class="card"><div class="head"><p class="t">Outros documentos</p><span class="m num">1</span></div>
<div class="dr" style="border-top:0"><span class="di">{FILE}</span><span class="body"><span class="rt">carteirinha-antiga.jpg</span><span class="rm">Mariana Souza Lima · Plano anterior</span></span><span class="badge warn">Em revisão</span></div>
<div class="drop"><div style="display:flex;gap:10px"><label style="flex:1;display:flex;flex-direction:column;gap:6px;font-size:12px;color:var(--text-muted)">Pessoa<select class="in"><option>Mariana Souza Lima (titular)</option></select></label><label style="flex:1;display:flex;flex-direction:column;gap:6px;font-size:12px;color:var(--text-muted)">Categoria<select class="in"><option>Outros</option></select></label></div><input class="in" placeholder="Observação (opcional)" aria-label="Observação"><button type="button" class="pill qu">Escolher arquivos</button><p class="m">PDF ou imagem, até 10 MB cada.</p></div>
</section>"""),
"Cotacoes.dc.html": ("Aba Cotações", 800, 420, """<section class="card"><div class="head"><p class="t">Cotações <span class="m num">2</span></p><button type="button" class="pill pri">Nova cotação</button></div>
<div class="row"><span class="body"><span class="rt">Cotação de 28/11 às 10:40</span><span class="rm num">3 vidas · Enviada 28/11 às 10:42</span></span><span class="num" style="font-size:14px;font-weight:500">R$ 1.284,90/mês</span><span class="badge info">Enviada</span></div>
<div class="row"><span class="body"><span class="rt">Cotação de 27/11 às 18:20</span><span class="rm num">3 vidas</span></span><span class="num" style="font-size:14px;font-weight:500">R$ 1.412,30/mês</span><span class="badge">Rascunho</span></div>
</section>
<section class="card"><p class="t">Valores do lead</p><p class="m">Valor mensal e vidas, editáveis como hoje.</p></section>"""),
"Pessoas.dc.html": ("Aba Pessoas", 800, 460, """<section class="card"><div class="head"><p class="t">Pessoas no plano <span class="m num">3</span></p><button type="button" class="pill qu sm">Editar pessoas</button></div>
<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px">
<div class="person"><span class="av">MS</span><span class="body"><span class="rt">Mariana Souza Lima</span><span class="rm num">Titular · 34 anos</span></span></div>
<div class="person"><span class="av">PL</span><span class="body"><span class="rt">Pedro Lima</span><span class="rm num">Cônjuge · 36 anos</span></span></div>
<div class="person"><span class="av">LL</span><span class="body"><span class="rt">Lucas Lima</span><span class="rm num">Filho ou filha · 6 anos</span></span></div>
</div></section>
<section class="card"><dl style="margin:0;display:flex;flex-direction:column;font-size:14px"><div style="display:flex;justify-content:space-between;padding-bottom:10px"><dt style="color:var(--text-muted)">Cadastro</dt><dd class="num" style="margin:0">26/11 às 14:06</dd></div><div style="display:flex;justify-content:space-between;padding:10px 0;border-top:1px solid rgb(16 16 40 / .06)"><dt style="color:var(--text-muted)">Consentimento LGPD</dt><dd style="margin:0">Dado</dd></div><div style="display:flex;justify-content:space-between;padding-top:10px;border-top:1px solid rgb(16 16 40 / .06)"><dt style="color:var(--text-muted)">Documentos</dt><dd class="num" style="margin:0">3</dd></div></dl></section>"""),
"Conversa.dc.html": ("Aba Conversa", 800, 460, """<section class="card"><div class="head"><p class="t">Conversa no WhatsApp <span class="m num">2</span></p><a href="#conversas" class="pill pri sm" style="text-decoration:none">Abrir na Conversas</a></div>
<div class="thread"><div class="bub out"><span>Perfeito, Mariana! Vou montar a cotação para vocês três e te mando amanhã.</span><span class="bt num">27/11 às 18:31 · Vitória Augusto</span></div><div class="bub"><span>Oi! A carência para parto é de quanto tempo nessa Amil?</span><span class="bt num">28/11 às 09:12</span></div></div>
<p class="m">Últimas mensagens. Para responder, abra na Conversas.</p></section>"""),
"Menu.dc.html": ("Menu do lead aberto", 360, 640, """<div class="menu" role="menu">
<div class="mg"><p class="mt">Atribuição</p><div class="mi">Redistribuir para outro corretor</div></div>
<div class="mg"><p class="mt">Etapa</p><div class="mi">Alterar etapa</div><div class="mi">Marcar em atendimento</div></div>
<div class="mg"><p class="mt">Qualificação</p><div class="mi">Qualificar com a IA</div></div>
<div class="mg"><p class="mt">Venda</p><div class="mi">Registrar venda</div></div>
<div class="mg"><p class="mt">Dados e LGPD</p><div class="mi">Exportar dados do titular</div><div class="mi">Anonimizar</div></div>
<div class="mg danger"><p class="mt">Excluir</p><div class="mi">Excluir lead</div></div>
</div>"""),
"Analise.dc.html": ("Análise da IA na coluna lateral", 360, 800, """<section class="card"><p class="t">Qualificação</p>
<div class="aib"><span style="font-size:14px;font-weight:500">Análise da IA</span><p class="m" style="font-size:14px;color:var(--text-secondary)">Analisa as mensagens do WhatsApp a cada conversa com o corretor.</p><button type="button" class="pill qu sm" style="width:100%">Analisar agora</button></div>
</section>
<section class="card"><p class="t">Qualificação</p>
<div class="aib"><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span style="font-size:14px;font-weight:500">Análise da IA</span><span class="badge">Montando cotação</span></div>
<div style="display:flex;gap:6px;flex-wrap:wrap"><span class="chip">Sentimento positivo</span><span class="chip">Alta intenção</span></div>
<p style="margin:0;font-size:14px;line-height:1.5">Família de 3 vidas quer plano com obstetrícia e rede na Tijuca, começando em dezembro.</p>
<div><p class="m" style="color:var(--warning);font-weight:500">Objeções</p><ul style="margin:0;padding-left:18px;font-size:14px;color:var(--text-secondary)"><li>Carência para parto</li><li>Preço acima de R$ 1.300</li></ul></div>
<div><p class="m">Próximo passo do corretor</p><p style="margin:0;font-size:14px;color:var(--text-secondary)">Responder a carência do parto e mandar a cotação ainda hoje.</p></div>
<div class="co"><p style="margin:0;font-size:14px;font-weight:500">Sugestão: mover para Cotação enviada</p><p class="m">Confiança de 82%</p><div style="display:flex;gap:8px"><button type="button" class="pill qu sm" style="flex:1">Recusar</button><button type="button" class="pill pri sm" style="flex:1">Mover</button></div></div>
</div></section>"""),
}
for name, (title, w, h, body) in boards.items():
    with io.open(os.path.join(root, name), "w", encoding="utf-8") as f:
        f.write(page(title, w, h, body))
print("ok", len(boards))
