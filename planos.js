/* Aba Planos: previsão, sonhos, metas e cofres. */
window.criarPlanos = (ctx) => {
"use strict";
const { sb, state, $, $$, esc, brl, iso, parse, pad, todayISO, dim, MESES, net, openModal, closeModal, toast, chartSvg, saldoAte, faixa, formMeta, render } = ctx;

Object.assign(state, { sonhos: [], cofres: [], previsao: [], planosOk: null, plSec: "previsao" });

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

/* saldo do cofre: o que já tinha + guardado - retirado, até a data */
function saldoCofre(c, ate = todayISO()) {
  return state.lanc.filter((l) => l.cofre_id === c.id && l.data <= ate).reduce((t, l) => t - net(l), Number(c.saldo_inicial));
}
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
  const meses = [];
  for (let i = 0; i < n; i++) {
    const { y, m } = somaMes(h.y, h.m, i), pre = prefixo(y, m), ultimo = iso(y, m, dim(y, m));
    const reais = state.lanc.filter((l) => l.data.startsWith(pre) && !l.cofre_id);
    /* não soma de novo o que já foi lançado: mesmo tipo e mesmo valor ou nome */
    const usados = new Set();
    const jaLancado = (tipo, valor, nome, fixaId) => {
      const achou = reais.find((l) => !usados.has(l.id) && (
        (fixaId && l.conta_fixa_id === fixaId) ||
        ((l.tipo === "entrada") === (tipo === "entrada") && (Math.abs(Number(l.valor) - valor) < 0.01 || norm(l.descricao) === norm(nome)))));
      if (achou) usados.add(achou.id);
      return !!achou;
    };
    const extras = [];
    if (pref.fixas) for (const f of state.fixas.filter((f) => f.ativa)) {
      const data = iso(y, m, Math.min(f.dia, dim(y, m)));
      if (!jaLancado("saida", Number(f.valor), f.nome, f.id) && data > hoje) extras.push({ data, tipo: "saida", valor: Number(f.valor), nome: f.nome, origem: "conta fixa" });
    }
    for (const p of state.previsao.filter((p) => p.ativo)) {
      const ini = parse(p.inicio), k = (y - ini.y) * 12 + (m - ini.m);
      if (k < 0 || (p.meses && k >= p.meses)) continue;
      const data = iso(y, m, Math.min(ini.d, dim(y, m)));
      if (!jaLancado(p.tipo, Number(p.valor), p.nome) && data >= hoje) extras.push({ data, tipo: p.tipo, valor: Number(p.valor), nome: p.nome, origem: "simulação" });
    }
    extras.sort((a, b) => (a.data < b.data ? -1 : 1));
    acum += extras.reduce((t, x) => t + net(x), 0);
    const ent = soma(reais.filter((l) => l.tipo === "entrada")) + soma(extras.filter((x) => x.tipo === "entrada"));
    const sai = soma(reais.filter((l) => l.tipo !== "entrada")) + soma(extras.filter((x) => x.tipo !== "entrada"));
    meses.push({ y, m, ent, sai, extras, reais, saldo: saldoAte(ultimo) + acum });
  }
  return meses;
}

function htmlPrevisao() {
  const ms = calcPrevisao(), fim = ms[ms.length - 1], menor = ms.reduce((a, b) => (b.saldo < a.saldo ? b : a));
  return `
    <div class="grid2">
      <div class="stat"><div class="l">Saldo em ${mesCurto(fim.y, fim.m)}</div><div class="v ${fim.saldo < 0 ? "neg" : "pos"}">${brl(fim.saldo)}</div></div>
      <div class="stat"><div class="l">Menor fim de mês (${mesCurto(menor.y, menor.m)})</div><div class="v ${menor.saldo < 0 ? "neg" : ""}">${brl(menor.saldo)}</div></div>
    </div>
    <div class="card"><h2>Próximos 12 meses</h2>${chartSvg(ms, 0)}
      <table><thead><tr><th>Mês</th><th>Entra</th><th>Sai</th><th>Saldo</th></tr></thead><tbody>
      ${ms.map((x, i) => `<tr class="click" data-mes="${i}"><td>${mesCurto(x.y, x.m)}</td><td class="pos">${x.ent ? brl(x.ent) : ""}</td><td class="neg">${x.sai ? brl(x.sai) : ""}</td><td class="s ${faixa(x.saldo)}">${brl(x.saldo)}</td></tr>`).join("")}
      </tbody></table>
    </div>
    <div class="card"><div class="monthbar"><h2>E se... (simulação)</h2><button class="link" data-acao="novaPrev">+ item</button></div>
      <p class="muted small">Não cria lançamentos. Desmarque um item para ver a previsão sem ele.</p>
      ${state.previsao.map((p) => `<div class="row"><input type="checkbox" data-prev="${p.id}" ${p.ativo ? "checked" : ""} style="width:auto" aria-label="Incluir ${esc(p.nome)}">
        <div class="main" data-editprev="${p.id}" style="cursor:pointer;flex:1"><div>${esc(p.nome)}</div><div class="d">desde ${p.inicio.split("-").reverse().join("/")} · ${p.meses === 1 ? "uma vez" : p.meses ? p.meses + " meses" : "todo mês"}</div></div>
        <div class="val ${p.tipo === "entrada" ? "pos" : "neg"}">${brl(p.valor)}</div></div>`).join("") || '<p class="muted">Ex.: salário PJ, imposto, contadora, gasto do dia a dia.</p>'}
      <label style="margin-top:10px"><span><input type="checkbox" id="pFixas" ${pref.fixas ? "checked" : ""} style="width:auto"> Contar contas fixas ainda não lançadas</span></label>
    </div>`;
}

function abrirMesPrev(i) {
  const x = calcPrevisao()[i];
  openModal(`<h2>${MESES[x.m - 1]} ${x.y}</h2>
    <p class="muted small">Lançamentos já feitos: ${x.reais.length}. Somado só na previsão:</p>
    ${x.extras.map((e) => `<div class="row"><div class="main"><div>${esc(e.nome)}</div><div class="d">dia ${parse(e.data).d} · ${e.origem}</div></div><div class="val ${e.tipo === "entrada" ? "pos" : "neg"}">${brl(e.valor)}</div></div>`).join("") || '<p class="muted">Nada além do que já está lançado.</p>'}
    <div class="actions"><button id="pFechar">Fechar</button></div>`);
  $("#pFechar").onclick = closeModal;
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
      <label>Por quantos meses (vazio = sempre, 1 = uma vez) <input id="sMeses" type="number" min="1" value="${p.meses || ""}"></label>`,
    montar: () => {
      const rec = { nome: $("#sNome").value.trim(), tipo: $("#sTipo").value, valor: lerNum($("#sValor").value), inicio: $("#sIni").value, meses: $("#sMeses").value ? +$("#sMeses").value : null };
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
  return `<div class="stat"><div class="l">Total guardado</div><div class="v pos">${brl(ativos.reduce((t, c) => t + saldoCofre(c), 0))}</div></div>
    <div class="card"><div class="monthbar"><h2>🔒 Cofres</h2><button class="link" data-acao="novoCofre">+ novo</button></div>
    <p class="muted small">Guardar tira do saldo disponível; retirar devolve. Não conta como gasto nem como renda.</p>
    ${ativos.map((c) => { const s = saldoCofre(c), futuro = saldoCofre(c, "9999-12-31") - s, m = state.metas.find((m) => m.id === c.meta_id); return `<div style="margin-top:14px">
      <div class="row" style="border:0;padding:0;cursor:pointer" data-cofre="${c.id}"><div class="main"><div>${esc(c.nome)}</div><div class="d">${m ? "meta: " + esc(m.nome) : "sem meta"}${futuro ? " · programado " + brl(futuro) : ""}</div></div><div class="val">${brl(s)}</div></div>
      <div class="actions" style="margin-top:6px"><button data-guardar="${c.id}">Guardar</button><button data-retirar="${c.id}">Retirar</button></div></div>`; }).join("") || '<p class="muted">Crie um cofre, por exemplo "Reserva de emergência".</p>'}
  </div>`;
}
function formCofre(c) {
  formulario({
    titulo: c.id ? "Editar cofre" : "Novo cofre", tabela: "cofres", lista: "cofres", item: c,
    excluir: { rotulo: "Arquivar", fazer: async () => {
      if (Math.abs(saldoCofre(c, "9999-12-31")) >= 0.005) { toast("Retire o dinheiro antes de arquivar"); return false; }
      if (!confirm("Arquivar este cofre? O histórico continua.")) return false;
      const { data, error } = await sb.from("cofres").update({ ativo: false }).eq("id", c.id).select().single();
      if (error) { toast("Erro: " + error.message); return false; }
      state.cofres = state.cofres.map((x) => (x.id === c.id ? data : x)); return true;
    } },
    campos: `<label>Nome <input id="oNome" value="${esc(c.nome || "")}" placeholder="ex.: Reserva de emergência"></label>
      <label>Meta ligada <select id="oMeta"><option value="">Nenhuma</option>${state.metas.filter((m) => m.ativa).map((m) => `<option value="${m.id}" ${c.meta_id === m.id ? "selected" : ""}>${esc(m.nome)}</option>`).join("")}</select></label>
      <label>Já tinha guardado fora do saldo do app (R$) <input id="oIni" inputmode="decimal" value="${numTxt(c.saldo_inicial || 0)}"></label>`,
    montar: () => {
      const rec = { nome: $("#oNome").value.trim(), meta_id: $("#oMeta").value || null, saldo_inicial: lerNum($("#oIni").value || "0") };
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
    if (!guardar && valor > Math.min(saldoCofre(c, data), saldoCofre(c, "9999-12-31")) + 0.005) return toast("O cofre não tem esse valor");
    $("#vSalvar").disabled = true;
    const rec = { tipo: guardar ? "saida" : "entrada", valor, data, descricao: (guardar ? "Cofre: " : "Resgate do cofre: ") + c.nome, categoria: "Cofre", cofre_id: c.id, origem: "app" };
    const { data: novo, error } = await sb.from("lancamentos").insert(rec).select().single();
    if (error) { $("#vSalvar").disabled = false; return toast("Erro: " + error.message); }
    state.lanc = state.lanc.concat(novo).sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
    await sincronizarMetas(); closeModal(); toast(guardar ? "Guardado ✓" : "Retirado ✓"); render();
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
  em("mes", (i) => abrirMesPrev(+i));
  em("acao", (a) => ({ novaPrev: () => formPrev({}), novoSonho: () => formSonho({}), novaMeta: () => formMeta({}), novoCofre: () => formCofre({}) })[a]());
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
  if ($("#pFixas")) $("#pFixas").onchange = (e) => { pref.fixas = e.target.checked; renderTela(); };
}

return { load, render: renderTela, sincronizarMetas };
};
