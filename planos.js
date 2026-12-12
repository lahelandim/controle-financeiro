/* Aba Planos: previsão, sonhos, metas e cofres. */
window.criarPlanos = (ctx) => {
"use strict";
const { sb, state, $, $$, esc, brl, iso, parse, pad, todayISO, dim, MESES, net, openModal, closeModal, toast, saldoAte, faixa, addDays, catOf, formMeta, render } = ctx;

Object.assign(state, { sonhos: [], cofres: [], previsao: [], planosOk: null, plSec: "previsao", plMes: 0, plVista: "cal" });

const lerNum = (s) => parseFloat(String(s).replace(/\./g, "").replace(",", "."));
const numTxt = (v) => (v == null ? "" : String(v).replace(".", ","));
const norm = (s) => String(s || "").trim().toLowerCase();
const soma = (a) => a.reduce((t, x) => t + Number(x.valor), 0);
const prefixo = (y, m) => `${y}-${pad(m)}`;
const somaMes = (y, m, i) => { const t = y * 12 + (m - 1) + i; return { y: Math.floor(t / 12), m: (t % 12) + 1 }; };
const mesCurto = (y, m) => `${MESES[m - 1].slice(0, 3)}/${String(y).slice(2)}`;

const pref = {
  get fixas() { try { return localStorage.getItem("cf-prev-fixas") !== "0"; } catch (_) { return true; } },
  set fixas(v) { try { localStorage.setItem("cf-prev-fixas", v ? "1" : "0"); } catch (_) {} },
};

/* ---------- dados ---------- */
async function load() {
  const q = (t) => sb.from(t).select("*").order("created_at", { ascending: true });
  const [s, c, p] = await Promise.all([q("sonhos"), q("cofres"), q("previsao")]);
  state.planosOk = !(s.error || c.error || p.error);
  if (!state.planosOk) return;
  state.sonhos = s.data; state.cofres = c.data; state.previsao = p.data;
  await sincronizarMetas();
}

/* rendimento: % do CDI, juros por dia útil (aprox. 252 por ano) */
const cdiAnual = () => Number(state.cfg.cdi_anual ?? 13.65) || 0;
const dias = (de, ate) => Math.max(0, Math.round((Date.UTC(...ate.split("-").map((v, i) => (i === 1 ? v - 1 : +v))) - Date.UTC(...de.split("-").map((v, i) => (i === 1 ? v - 1 : +v)))) / 864e5));
function fator(de, ate, pct) {
  if (!pct || ate <= de) return 1;
  const d = Math.pow(1 + cdiAnual() / 100, 1 / 252) - 1;
  return Math.pow(1 + d * (pct / 100), (dias(de, ate) * 252) / 365);
}
/* saldo do cofre na data: o que já tinha + guardado - retirado, com rendimento (bruto, antes do IR) */
function saldoCofre(c, ate = todayISO(), rende = true) {
  const pct = rende ? Number(c.rende_cdi) || 0 : 0;
  const ini = String(c.created_at || todayISO()).slice(0, 10);
  let t = Number(c.saldo_inicial) * fator(ini, ate, pct);
  for (const l of state.lanc) if (l.cofre_id === c.id && l.data <= ate) t += -net(l) * fator(l.data, ate, pct);
  return t;
}
const movFuturos = (c) => state.lanc.filter((l) => l.cofre_id === c.id && l.data > todayISO()).reduce((t, l) => t - net(l), 0);
const cofresDaMeta = (id) => state.cofres.filter((c) => c.ativo && c.meta_id === id);
function guardadoMeta(m) {
  const cs = cofresDaMeta(m.id);
  return cs.length ? cs.reduce((t, c) => t + saldoCofre(c), 0) : Number(m.valor_atual);
}
/* mantém metas.valor_atual igual ao cofre, para o Julius enxergar o valor certo */
async function sincronizarMetas() {
  for (const m of state.metas) {
    if (!cofresDaMeta(m.id).length) continue;
    const v = Math.round(guardadoMeta(m) * 100) / 100;
    if (Math.abs(v - Number(m.valor_atual)) < 0.005) continue;
    const { error } = await sb.from("metas").update({ valor_atual: v }).eq("id", m.id);
    if (!error) m.valor_atual = v;
  }
}

/* ---------- previsão ---------- */
function calcPrevisao(n = 12) {
  const hoje = todayISO(), h = parse(hoje);
  let acum = 0;
  const meses = [], projCofre = [];
  for (let i = 0; i < n; i++) {
    const { y, m } = somaMes(h.y, h.m, i), pre = prefixo(y, m), ultimo = iso(y, m, dim(y, m));
    const doMes = state.lanc.filter((l) => l.data.startsWith(pre));
    const reais = doMes.filter((l) => !l.cofre_id), reaisCofre = doMes.filter((l) => l.cofre_id);
    /* não soma de novo o que já foi lançado: mesmo tipo e mesmo valor ou nome */
    const usados = new Set();
    const marca = (l) => { if (l) usados.add(l.id); return !!l; };
    const jaLancado = (tipo, valor, nome, fixaId) => marca(reais.find((l) => !usados.has(l.id) && (
      (fixaId && l.conta_fixa_id === fixaId) ||
      ((l.tipo === "entrada") === (tipo === "entrada") && (Math.abs(Number(l.valor) - valor) < 0.01 || norm(l.descricao) === norm(nome))))));
    const jaGuardado = (p) => marca(reaisCofre.find((l) => !usados.has(l.id) && l.cofre_id === p.cofre_id && l.tipo === p.tipo));
    const extras = [];
    if (pref.fixas) for (const f of state.fixas.filter((f) => f.ativa)) {
      const data = iso(y, m, Math.min(f.dia, dim(y, m)));
      if (!jaLancado("saida", Number(f.valor), f.nome, f.id) && data > hoje) extras.push({ data, tipo: "saida", valor: Number(f.valor), nome: f.nome, origem: "conta fixa", fixaId: f.id });
    }
    for (const p of state.previsao.filter((p) => p.ativo)) {
      const ini = parse(p.inicio), k = (y - ini.y) * 12 + (m - ini.m);
      if (k < 0 || (p.meses && k >= p.meses)) continue;
      const data = iso(y, m, Math.min(ini.d, dim(y, m)));
      if (data < hoje) continue;
      const cofre = p.cofre_id && state.cofres.find((c) => c.id === p.cofre_id);
      if (cofre ? jaGuardado(p) : jaLancado(p.tipo, Number(p.valor), p.nome)) continue;
      const e = { data, tipo: p.tipo, valor: Number(p.valor), nome: p.nome, origem: "simulação", cofre: cofre || null };
      extras.push(e); if (cofre) projCofre.push(e);
    }
    extras.sort((a, b) => (a.data < b.data ? -1 : 1));
    acum += extras.reduce((t, x) => t + net(x), 0);
    const semCofre = extras.filter((x) => !x.cofre);
    const ent = soma(reais.filter((l) => l.tipo === "entrada")) + soma(semCofre.filter((x) => x.tipo === "entrada"));
    const sai = soma(reais.filter((l) => l.tipo !== "entrada")) + soma(semCofre.filter((x) => x.tipo !== "entrada"));
    const guardado = reaisCofre.reduce((t, l) => t - net(l), 0) + extras.filter((x) => x.cofre).reduce((t, x) => t - net(x), 0);
    const cofre = state.cofres.filter((c) => c.ativo).reduce((t, c) => t + saldoCofre(c, ultimo), 0)
      + projCofre.reduce((t, e) => t - net(e) * fator(e.data, ultimo, Number(e.cofre.rende_cdi) || 0), 0);
    meses.push({ y, m, ent, sai, guardado, cofre, extras, reais: doMes, saldo: saldoAte(ultimo) + acum });
  }
  return meses;
}

const nomeMes = (x) => `${MESES[x.m - 1][0].toUpperCase()}${MESES[x.m - 1].slice(1)} ${x.y}`;
const limpo = (nome) => String(nome).replace(/^\dº\s*/, "").replace(/\s*\(estimativa\)/i, "");

/* meses da previsão com quanto tinha no começo e quanto sobrou ou faltou */
function linhasPrevisao() {
  const ms = calcPrevisao(), p = parse(todayISO());
  let antes = saldoAte(addDays(iso(p.y, p.m, 1), -1));
  return ms.map((x) => { const l = { ...x, comecou: antes, sobra: x.saldo - antes }; antes = x.saldo; return l; });
}

/* número sem "R$", para caber na tabela */
const n2 = (v) => Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const SEM = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const corSaldo = (v) => (v < state.cfg.limite_vermelho ? "neg" : v <= state.cfg.limite_amarelo ? "warn" : "pos");

/* itens do mês (lançados + previsão) em ordem, com o saldo depois de cada um */
function itensDoMes(x) {
  const itens = x.reais.map((l) => ({ data: l.data, tipo: l.tipo, valor: Number(l.valor), nome: l.descricao || catOf(l), previsto: false, cofre: !!l.cofre_id }))
    .concat(x.extras.map((e) => ({ data: e.data, tipo: e.tipo, valor: e.valor, nome: limpo(e.nome), previsto: true, cofre: !!e.cofre, fixaId: e.fixaId })))
    .sort((a, b) => a.data.localeCompare(b.data) || (a.tipo === "entrada" ? -1 : 1) - (b.tipo === "entrada" ? -1 : 1));
  let saldo = x.comecou;
  itens.forEach((i) => { saldo += net(i); i.saldo = saldo; i.d = parse(i.data).d; });
  return itens;
}
function resumoDias(x) {
  const itens = itensDoMes(x), out = [];
  let saldo = x.comecou;
  for (let d = 1; d <= dim(x.y, x.m); d++) {
    const it = itens.filter((i) => i.d === d), ini = saldo;
    if (it.length) saldo = it[it.length - 1].saldo;
    out.push({ d, it, ini, saldo,
      ent: it.filter((i) => !i.cofre && i.tipo === "entrada").reduce((t, i) => t + i.valor, 0),
      sai: it.filter((i) => !i.cofre && i.tipo !== "entrada").reduce((t, i) => t + i.valor, 0),
      guard: it.filter((i) => i.cofre).reduce((t, i) => t - net(i), 0) });
  }
  return out;
}
const curto = (v) => { v = Math.abs(v); if (v >= 1000) { const k = v / 1000; return (k >= 10 ? Math.round(k) : Math.round(k * 10) / 10).toLocaleString("pt-BR") + "k"; } return Math.round(v).toLocaleString("pt-BR"); };

function htmlCalendario(x) {
  const ds = resumoDias(x), hoje = todayISO(), vazio = new Date(x.y, x.m - 1, 1).getDay();
  return `<div class="cal">${["D", "S", "T", "Q", "Q", "S", "S"].map((d) => `<div class="cw">${d}</div>`).join("")}
    ${'<div class="cv"></div>'.repeat(vazio)}
    ${ds.map((d) => { const k = iso(x.y, x.m, d.d), prev = d.it.some((i) => i.previsto);
      return `<button type="button" class="cd ${d.it.length ? "tem" : ""} ${k === hoje ? "hoje" : ""} ${k < hoje ? "passado" : ""} ${prev ? "prev" : ""} b-${corSaldo(d.saldo)}" data-dia="${d.d}">
        <span class="n">${d.d}</span>
        ${d.ent ? `<span class="e">+${curto(d.ent)}</span>` : ""}${d.sai ? `<span class="s">−${curto(d.sai)}</span>` : ""}${d.guard ? `<span class="g">🔒${curto(d.guard)}</span>` : ""}
      </button>`; }).join("")}</div>
    <div class="calleg"><span><i class="e"></i>entrou</span><span><i class="s"></i>saiu</span><span>🔒 cofre</span><span><i class="p"></i>tem previsão</span></div>`;
}

function htmlTabelaMes(x) {
  const ds = resumoDias(x).filter((d) => d.it.length);
  return `<div class="tabwrap"><table class="pl"><thead><tr><th>Dia</th><th>Descrição</th><th class="r">Valor</th><th class="r">Saldo</th></tr></thead><tbody>
    ${ds.map((d) => d.it.map((l, j) => `<tr class="${j === 0 ? "nd" : ""}"><td class="dia">${j === 0 ? `<b>${pad(d.d)}</b><small>${SEM[new Date(x.y, x.m - 1, d.d).getDay()]}</small>` : ""}</td>
        <td class="ds">${esc(l.nome)}${l.previsto ? '<span class="tag">previsto</span>' : ""}</td>
        <td class="r ${l.cofre ? "cof" : l.tipo === "entrada" ? "pos" : "neg"}">${l.cofre ? (l.tipo === "entrada" ? "↩ " : "🔒 ") : l.tipo === "entrada" ? "+ " : "− "}${n2(l.valor)}</td>
        <td class="r sd ${corSaldo(l.saldo)}">${n2(l.saldo)}</td></tr>`).join("")).join("") || '<tr><td colspan="4" class="muted">Nada neste mês.</td></tr>'}
  </tbody></table></div>`;
}

function abrirDia(x, n) {
  const d = resumoDias(x)[n - 1], sem = new Date(x.y, x.m - 1, n).toLocaleDateString("pt-BR", { weekday: "long" });
  const bloco = (titulo, lista, sinal, cls) => (lista.length ? `<div class="grupo">${titulo} <b class="${cls}">${sinal} ${brl(lista.reduce((t, i) => t + i.valor, 0))}</b></div>
    ${lista.map((i) => `<div class="row"><div class="main"><div>${esc(i.nome)}${i.previsto ? '<span class="tag">previsto</span>' : ""}</div>${i.fixaId ? `<button class="link small" data-pago="${i.fixaId}" data-valor="${i.valor}" data-nome="${esc(i.nome)}">já paguei</button>` : ""}</div><div class="val ${cls}">${brl(i.valor)}</div></div>`).join("")}` : "");
  const ent = d.it.filter((i) => !i.cofre && i.tipo === "entrada"), sai = d.it.filter((i) => !i.cofre && i.tipo !== "entrada");
  const gua = d.it.filter((i) => i.cofre && i.tipo !== "entrada"), ret = d.it.filter((i) => i.cofre && i.tipo === "entrada");
  openModal(`<h2>${n} de ${MESES[x.m - 1]} · ${sem}</h2>
    <div class="row"><span class="muted">Começa o dia com</span><span class="val">${brl(d.ini)}</span></div>
    ${bloco("Entrou", ent, "+", "pos")}${bloco("Saiu", sai, "−", "neg")}${bloco("Guardou no cofre", gua, "🔒", "cof")}${bloco("Tirou do cofre", ret, "↩", "cof")}
    ${d.it.length ? "" : '<p class="muted">Nada neste dia.</p>'}
    <div class="total"><span>Termina o dia com</span><span class="${corSaldo(d.saldo)}">${brl(d.saldo)}</span></div>
    <div class="actions"><button id="dFechar">Fechar</button></div>`);
  $("#dFechar").onclick = closeModal;
  $$("#sheet [data-pago]").forEach((b) => (b.onclick = async () => {
    const data = iso(x.y, x.m, n) < todayISO() ? iso(x.y, x.m, n) : todayISO();
    if (!confirm(`Lançar "${b.dataset.nome}" (${brl(+b.dataset.valor)}) como pago em ${fmtData(data)}?`)) return;
    const { data: novo, error } = await sb.from("lancamentos").insert({ tipo: "saida", valor: +b.dataset.valor, data, descricao: b.dataset.nome, conta_fixa_id: b.dataset.pago, origem: "app" }).select().single();
    if (error) return toast("Erro: " + error.message);
    state.lanc = state.lanc.concat(novo).sort((a, c) => (a.data < c.data ? -1 : a.data > c.data ? 1 : 0));
    closeModal(); toast("Lançado como pago ✓"); render();
  }));
}
const fmtData = (k) => k.split("-").reverse().join("/");

function htmlPlanosLista() {
  const linha = (p) => { const ini = parse(p.inicio), ent = p.tipo === "entrada", c = p.cofre_id && state.cofres.find((x) => x.id === p.cofre_id);
    return `<div class="pli ${p.ativo ? "" : "off"}">
      <input type="checkbox" data-prev="${p.id}" ${p.ativo ? "checked" : ""} aria-label="Contar ${esc(p.nome)}">
      <div class="main" data-editprev="${p.id}"><div class="t">${esc(limpo(p.nome))}</div>
        <div class="d">${p.meses === 1 ? "uma vez" : p.meses ? p.meses + "x" : "todo mês"} · desde ${mesCurto(ini.y, ini.m)}${c ? ` · ${ent ? "tira do" : "vai pro"} cofre ${esc(c.nome)}` : ""}</div></div>
      <div class="v ${c ? "cof" : ent ? "pos" : "neg"}">${c ? (ent ? "↩" : "🔒") : ent ? "+" : "−"} ${n2(p.valor)}</div></div>`; };
  const ord = [...state.previsao].sort((a, b) => a.inicio.localeCompare(b.inicio));
  const grupos = [["Entradas", ord.filter((p) => !p.cofre_id && p.tipo === "entrada")], ["Saídas", ord.filter((p) => !p.cofre_id && p.tipo !== "entrada")], ["Cofre", ord.filter((p) => p.cofre_id)]];
  return `<div class="card"><div class="monthbar"><h2>Meus planos</h2><button class="link" data-acao="novaPrev">+ novo</button></div>
    <p class="muted small">Desmarque para tirar da conta. Toque para editar.</p>
    ${grupos.map(([t, l]) => (l.length ? `<div class="grupo">${t}</div>${l.map(linha).join("")}` : "")).join("")}
    ${ord.length ? "" : '<p class="muted">Nenhum plano ainda.</p>'}
    <label class="chk"><input type="checkbox" id="pFixas" ${pref.fixas ? "checked" : ""}> Contar também as contas fixas</label></div>`;
}

function htmlPrevisao() {
  const ms = linhasPrevisao();
  const i = Math.min(Math.max(state.plMes || 0, 0), ms.length - 1), x = ms[i];
  const falta = ms.find((m) => m.saldo < 0), temCofre = ms.some((m) => Math.abs(m.cofre) > 0.005);
  return `${falta ? `<div class="alert"><b>Atenção:</b> pelo plano, o saldo fica negativo em ${nomeMes(falta)}.</div>` : ""}
    <div class="mesnav"><button data-mes="${i - 1}" ${i === 0 ? "disabled" : ""} aria-label="Mês anterior">‹</button>
      <div class="meses">${ms.map((m, k) => `<button type="button" data-mes="${k}" class="${k === i ? "on" : ""} ${m.saldo < 0 ? "falta" : ""}">${mesCurto(m.y, m.m)}</button>`).join("")}</div>
      <button data-mes="${i + 1}" ${i === ms.length - 1 ? "disabled" : ""} aria-label="Próximo mês">›</button></div>
    <div class="card planilha">
      <div class="monthbar"><div class="mtit">${nomeMes(x)}</div>
        <div class="seg dois"><button data-acao="vcal" class="${state.plVista !== "lista" ? "on" : ""}">Calendário</button><button data-acao="vlista" class="${state.plVista === "lista" ? "on" : ""}">Lista</button></div></div>
      <div class="kpis">
        <div><span>Começa com</span><b class="${corSaldo(x.comecou)}">${brl(x.comecou)}</b></div>
        <div class="fim"><span>Termina com</span><b class="${corSaldo(x.saldo)}">${brl(x.saldo)}</b></div>
        <div><span>Entra</span><b class="pos">${brl(x.ent)}</b></div>
        <div><span>Sai</span><b class="neg">${brl(x.sai)}</b></div>
        ${temCofre ? `<div class="cofk"><span>No cofre no fim do mês${x.guardado ? ` · guardou ${brl(x.guardado)}` : ""}</span><b class="cof">${brl(x.cofre)}</b></div>` : ""}
      </div>
      <p class="muted small" style="margin:12px 2px 6px">Toque num dia para ver o detalhe.</p>
      ${state.plVista === "lista" ? htmlTabelaMes(x) : htmlCalendario(x)}
    </div>
    <div class="card planilha"><h2>Visão do ano</h2>
      <div class="tabwrap"><table class="pl ano"><thead><tr><th>Mês</th><th class="r">Sobra</th><th class="r">Saldo livre</th>${temCofre ? '<th class="r">Cofre</th>' : ""}</tr></thead><tbody>
      ${ms.map((m, k) => `<tr class="click ${k === i ? "sel" : ""}" data-mes="${k}"><td><b>${mesCurto(m.y, m.m)}</b></td>
        <td class="r ${m.sobra < 0 ? "neg" : "pos"}">${m.sobra < 0 ? "−" : "+"} ${n2(Math.abs(m.sobra))}</td>
        <td class="r sd ${corSaldo(m.saldo)}">${n2(m.saldo)}</td>${temCofre ? `<td class="r cof">${n2(m.cofre)}</td>` : ""}</tr>`).join("")}
      </tbody></table></div>
      <p class="muted small" style="margin:8px 4px 0">Toque num mês para abrir.${temCofre ? " Cofre com rendimento estimado, antes do IR." : ""}</p></div>
    ${htmlPlanosLista()}`;
}

/* formulário genérico: salva em uma tabela da aba */
function formulario({ titulo, tabela, lista, item, campos, montar, excluir }) {
  const novo = !item.id;
  openModal(`<h2>${titulo}</h2>${campos}
    <div class="actions"><button id="xSalvar" class="primary">Salvar</button>${!novo && excluir ? `<button id="xExcluir" class="danger">${excluir.rotulo || "Excluir"}</button>` : ""}<button id="xFechar">Cancelar</button></div>`);
  $("#xFechar").onclick = closeModal;
  if ($("#xExcluir")) $("#xExcluir").onclick = async () => {
    if (!(await excluir.fazer())) return;
    closeModal(); render();
  };
  $("#xSalvar").onclick = async () => {
    const rec = montar(); if (!rec) return;
    const q = novo ? sb.from(tabela).insert(rec).select().single() : sb.from(tabela).update(rec).eq("id", item.id).select().single();
    const { data, error } = await q;
    if (error) return toast("Erro: " + error.message);
    state[lista] = state[lista].filter((x) => x.id !== data.id).concat(data);
    await sincronizarMetas(); closeModal(); toast("Salvo ✓"); render();
  };
}
const apagar = (tabela, lista, id, pergunta) => async () => {
  if (!confirm(pergunta)) return false;
  const { error } = await sb.from(tabela).delete().eq("id", id);
  if (error) { toast("Erro: " + error.message); return false; }
  state[lista] = state[lista].filter((x) => x.id !== id); return true;
};

function formPrev(p) {
  formulario({
    titulo: p.id ? "Editar item da simulação" : "Novo item da simulação", tabela: "previsao", lista: "previsao", item: p,
    excluir: { fazer: apagar("previsao", "previsao", p.id, "Excluir este item?") },
    campos: `<label>Nome <input id="sNome" value="${esc(p.nome || "")}" placeholder="ex.: Salário PJ"></label>
      <label>Tipo <select id="sTipo"><option value="entrada" ${p.tipo === "entrada" ? "selected" : ""}>Entrada</option><option value="saida" ${p.tipo !== "entrada" ? "selected" : ""}>Saída</option></select></label>
      <label>Valor por mês (R$) <input id="sValor" inputmode="decimal" value="${numTxt(p.valor)}"></label>
      <label>Primeira data <input id="sIni" type="date" value="${p.inicio || todayISO()}"></label>
      <label>Por quantos meses (vazio = sempre, 1 = uma vez) <input id="sMeses" type="number" min="1" value="${p.meses || ""}"></label>
      <label>Cofre (opcional: saída = guardar nele, entrada = tirar dele) <select id="sCofre"><option value="">Nenhum</option>${state.cofres.filter((c) => c.ativo).map((c) => `<option value="${c.id}" ${p.cofre_id === c.id ? "selected" : ""}>${esc(c.nome)}</option>`).join("")}</select></label>`,
    montar: () => {
      const rec = { nome: $("#sNome").value.trim(), tipo: $("#sTipo").value, valor: lerNum($("#sValor").value), inicio: $("#sIni").value, meses: $("#sMeses").value ? +$("#sMeses").value : null, cofre_id: $("#sCofre").value || null };
      if (!rec.nome || !(rec.valor >= 0) || !rec.inicio || (rec.meses !== null && !(rec.meses >= 1))) { toast("Confira nome, valor, data e meses"); return null; }
      return rec;
    },
  });
}

/* ---------- sonhos ---------- */
function htmlSonhos() {
  return `<div class="card"><div class="monthbar"><h2>✨ Sonhos</h2><button class="link" data-acao="novoSonho">+ novo</button></div>
    ${state.sonhos.map((s) => { const m = state.metas.find((m) => m.id === s.meta_id); return `<div class="row"><div class="main" data-sonho="${s.id}" style="cursor:pointer;flex:1"><div>${esc(s.nome)}</div><div class="d">${esc(s.nota || "")}</div></div>${m ? '<span class="muted small">virou meta</span>' : `<button data-virar="${s.id}">Virar meta</button>`}</div>`; }).join("") || '<p class="muted">Escreva o que você quer, sem se preocupar com valor ou data.</p>'}
  </div>`;
}
function formSonho(s) {
  formulario({
    titulo: s.id ? "Editar sonho" : "Novo sonho", tabela: "sonhos", lista: "sonhos", item: s,
    excluir: { fazer: apagar("sonhos", "sonhos", s.id, "Excluir este sonho?") },
    campos: `<label>Sonho <input id="dNome" value="${esc(s.nome || "")}" placeholder="ex.: Viajar para o Chile"></label>
      <label>Anotação <textarea id="dNota" rows="3">${esc(s.nota || "")}</textarea></label>`,
    montar: () => {
      const rec = { nome: $("#dNome").value.trim(), nota: $("#dNota").value.trim() || null };
      if (!rec.nome) { toast("Escreva o sonho"); return null; }
      return rec;
    },
  });
}
function virarMeta(s) {
  formMeta({ nome: s.nome, ativa: true }, async (meta) => {
    const { data, error } = await sb.from("sonhos").update({ meta_id: meta.id }).eq("id", s.id).select().single();
    if (error) return toast("Erro: " + error.message);
    state.sonhos = state.sonhos.map((x) => (x.id === s.id ? data : x)); state.plSec = "metas"; render();
  });
}

/* ---------- metas ---------- */
function htmlMetas() {
  const h = parse(todayISO());
  return `<div class="card"><div class="monthbar"><h2>🎯 Metas</h2><button class="link" data-acao="novaMeta">+ nova</button></div>
    ${state.metas.filter((m) => m.ativa).map((m) => {
      const g = guardadoMeta(m), alvo = Number(m.valor_alvo), falta = Math.max(alvo - g, 0), p = Math.min(100, (g / Math.max(alvo, 1)) * 100);
      let ritmo = "";
      if (!falta) ritmo = "Meta atingida 🎉";
      else if (m.prazo) {
        const d = parse(m.prazo), meses = (d.y - h.y) * 12 + (d.m - h.m);
        ritmo = m.prazo < todayISO() ? `Prazo vencido, faltam ${brl(falta)}` : `Guardar ${brl(falta / Math.max(meses, 1))} por mês até ${mesCurto(d.y, d.m)}`;
      } else ritmo = `Faltam ${brl(falta)}`;
      return `<div style="margin-top:14px"><div data-meta="${m.id}" style="cursor:pointer"><div class="row" style="border:0;padding:0"><span>${esc(m.nome)}</span><span class="val">${brl(g)} / ${brl(alvo)}</span></div><div class="bar"><i style="width:${Math.max(p, 0).toFixed(1)}%"></i></div></div>
        <div class="monthbar"><span class="muted small">${ritmo}</span>${cofresDaMeta(m.id).length ? '<span class="muted small">no cofre</span>' : `<button class="link small" data-cofremeta="${m.id}">criar cofre</button>`}</div></div>`;
    }).join("") || '<p class="muted">Nenhuma meta ainda.</p>'}
  </div>`;
}

/* ---------- cofres ---------- */
function htmlCofres() {
  const ativos = state.cofres.filter((c) => c.ativo);
  return `<div class="stat"><div class="l">Total guardado (com rendimento, antes do IR)</div><div class="v pos">${brl(ativos.reduce((t, c) => t + saldoCofre(c), 0))}</div></div>
    <div class="card"><div class="monthbar"><h2>🔒 Cofres</h2><button class="link" data-acao="novoCofre">+ novo</button></div>
    <p class="muted small">Guardar tira do saldo disponível; retirar devolve. Não conta como gasto nem como renda. CDI usado: <b>${n2(cdiAnual())}% ao ano</b> <button class="link small" data-acao="cdi">mudar</button></p>
    ${ativos.map((c) => { const s = saldoCofre(c), futuro = movFuturos(c), m = state.metas.find((m) => m.id === c.meta_id); return `<div style="margin-top:14px">
      <div class="row" style="border:0;padding:0;cursor:pointer" data-cofre="${c.id}"><div class="main"><div>${esc(c.nome)}</div><div class="d">${Number(c.rende_cdi) ? `rende ${n2(c.rende_cdi)}% do CDI · ` : ""}${m ? "meta: " + esc(m.nome) : "sem meta"}${futuro ? " · programado " + brl(futuro) : ""}</div></div><div class="val">${brl(s)}</div></div>
      <div class="actions" style="margin-top:6px"><button data-guardar="${c.id}">Guardar</button><button data-retirar="${c.id}">Retirar</button></div></div>`; }).join("") || '<p class="muted">Crie um cofre, por exemplo "Reserva de emergência".</p>'}
  </div>`;
}
function formCofre(c) {
  formulario({
    titulo: c.id ? "Editar cofre" : "Novo cofre", tabela: "cofres", lista: "cofres", item: c,
    excluir: { rotulo: "Arquivar", fazer: async () => {
      if (Math.abs(saldoCofre(c)) >= 0.005 || Math.abs(movFuturos(c)) >= 0.005) { toast("Retire o dinheiro antes de arquivar"); return false; }
      if (!confirm("Arquivar este cofre? O histórico continua.")) return false;
      const { data, error } = await sb.from("cofres").update({ ativo: false }).eq("id", c.id).select().single();
      if (error) { toast("Erro: " + error.message); return false; }
      state.cofres = state.cofres.map((x) => (x.id === c.id ? data : x)); return true;
    } },
    campos: `<label>Nome <input id="oNome" value="${esc(c.nome || "")}" placeholder="ex.: Reserva de emergência"></label>
      <label>Meta ligada <select id="oMeta"><option value="">Nenhuma</option>${state.metas.filter((m) => m.ativa).map((m) => `<option value="${m.id}" ${c.meta_id === m.id ? "selected" : ""}>${esc(m.nome)}</option>`).join("")}</select></label>
      <label>Já tinha guardado fora do saldo do app (R$) <input id="oIni" inputmode="decimal" value="${numTxt(c.saldo_inicial || 0)}"></label>
      <label>Rende quanto do CDI (%)? Ex.: 115 <input id="oCdi" inputmode="decimal" value="${numTxt(c.rende_cdi || 0)}"></label>`,
    montar: () => {
      const rec = { nome: $("#oNome").value.trim(), meta_id: $("#oMeta").value || null, saldo_inicial: lerNum($("#oIni").value || "0"), rende_cdi: lerNum($("#oCdi").value || "0") || 0 };
      if (!rec.nome || !(rec.saldo_inicial >= 0)) { toast("Confira nome e valor"); return null; }
      return rec;
    },
  });
}
function movimentar(c, guardar) {
  openModal(`<h2>${guardar ? "Guardar em" : "Retirar de"} ${esc(c.nome)}</h2>
    <label>Valor (R$) <input id="vValor" inputmode="decimal" placeholder="0,00"></label>
    <label>Data <input id="vData" type="date" value="${todayISO()}"></label>
    <div class="actions"><button id="vSalvar" class="primary">Confirmar</button><button id="vFechar">Cancelar</button></div>`);
  $("#vFechar").onclick = closeModal;
  $("#vSalvar").onclick = async () => {
    const valor = lerNum($("#vValor").value), data = $("#vData").value;
    if (!(valor > 0) || !data) return toast("Informe valor e data");
    if (!guardar && valor > saldoCofre(c, data) + 0.005) return toast("O cofre não tem esse valor");
    $("#vSalvar").disabled = true;
    const rec = { tipo: guardar ? "saida" : "entrada", valor, data, descricao: (guardar ? "Cofre: " : "Resgate do cofre: ") + c.nome, categoria: "Cofre", cofre_id: c.id, origem: "app" };
    const { data: novo, error } = await sb.from("lancamentos").insert(rec).select().single();
    if (error) { $("#vSalvar").disabled = false; return toast("Erro: " + error.message); }
    state.lanc = state.lanc.concat(novo).sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
    await sincronizarMetas(); closeModal(); toast(guardar ? "Guardado ✓" : "Retirado ✓"); render();
  };
}

function formCdi() {
  openModal(`<h2>CDI usado nas contas</h2><p class="muted small">Taxa ao ano. Em dez/2026 estava em 13,65%.</p>
    <label>CDI ao ano (%) <input id="cdiV" inputmode="decimal" value="${numTxt(cdiAnual())}"></label>
    <div class="actions"><button id="cdiS" class="primary">Salvar</button><button id="cdiF">Cancelar</button></div>`);
  $("#cdiF").onclick = closeModal;
  $("#cdiS").onclick = async () => {
    const v = lerNum($("#cdiV").value); if (!(v >= 0)) return toast("Valor inválido");
    const { error } = await sb.from("config").upsert({ user_id: state.user.id, cdi_anual: v });
    if (error) return toast("Erro: " + error.message);
    state.cfg.cdi_anual = v; closeModal(); toast("Salvo ✓"); render();
  };
}

/* ---------- tela ---------- */
const SECOES = { previsao: ["Previsão", htmlPrevisao], sonhos: ["Sonhos", htmlSonhos], metas: ["Metas", htmlMetas], cofres: ["Cofres", htmlCofres] };
function renderTela() {
  const box = $("#tab-planos");
  if (!state.planosOk) {
    box.innerHTML = `<div class="card"><p class="muted">${state.planosOk === null ? "Carregando..." : "Falta criar as tabelas: rode o arquivo supabase/planos.sql no SQL Editor do Supabase e abra o app de novo."}</p></div>`;
    return;
  }
  box.innerHTML = `<div class="seg quatro">${Object.entries(SECOES).map(([k, [nome]]) => `<button data-sec="${k}" class="${state.plSec === k ? "on" : ""}">${nome}</button>`).join("")}</div>${SECOES[state.plSec][1]()}`;
  const em = (attr, fn) => $$(`[data-${attr}]`, box).forEach((el) => (el.onclick = () => fn(el.dataset[attr])));
  const achar = (lista, id) => state[lista].find((x) => x.id === id);
  em("sec", (k) => { state.plSec = k; renderTela(); });
  em("mes", (i) => { state.plMes = +i; renderTela(); if (+i >= 0) { const c = $(".card.planilha", box); if (c && c.getBoundingClientRect().top < 0) c.scrollIntoView({ block: "start" }); } });
  em("acao", (a) => ({ cdi: formCdi, vcal: () => { state.plVista = "cal"; renderTela(); }, vlista: () => { state.plVista = "lista"; renderTela(); }, novaPrev: () => formPrev({}), novoSonho: () => formSonho({}), novaMeta: () => formMeta({}), novoCofre: () => formCofre({}) })[a]());
  em("dia", (n) => abrirDia(linhasPrevisao()[Math.min(Math.max(state.plMes || 0, 0), 11)], +n));
  em("editprev", (id) => formPrev(achar("previsao", id)));
  em("sonho", (id) => formSonho(achar("sonhos", id)));
  em("virar", (id) => virarMeta(achar("sonhos", id)));
  em("meta", (id) => formMeta(achar("metas", id)));
  em("cofremeta", (id) => formCofre({ nome: achar("metas", id).nome, meta_id: id, saldo_inicial: Number(achar("metas", id).valor_atual) || 0 }));
  em("cofre", (id) => formCofre(achar("cofres", id)));
  em("guardar", (id) => movimentar(achar("cofres", id), true));
  em("retirar", (id) => movimentar(achar("cofres", id), false));
  $$("[data-prev]", box).forEach((el) => (el.onchange = async () => {
    const { data, error } = await sb.from("previsao").update({ ativo: el.checked }).eq("id", el.dataset.prev).select().single();
    if (error) return toast("Erro: " + error.message);
    state.previsao = state.previsao.map((x) => (x.id === data.id ? data : x)); renderTela();
  }));
  const chip = $(".meses button.on", box); if (chip) chip.parentElement.scrollLeft = chip.offsetLeft - chip.parentElement.clientWidth / 2 + chip.clientWidth / 2;
  if ($("#pFixas")) $("#pFixas").onchange = (e) => { pref.fixas = e.target.checked; renderTela(); };
}

return { load, render: renderTela, sincronizarMetas };
};
