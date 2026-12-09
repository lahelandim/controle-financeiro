- 🎯 **Metas**, 🔔 **notificações push** e **widget** de resumo
<div align="center">

# 💰 Controle Financeiro

**App web instalável (PWA) para controlar receitas e despesas, com sincronização em tempo real entre aparelhos.**

![PWA](https://img.shields.io/badge/PWA-instal%C3%A1vel-00F0FF?style=for-the-badge&labelColor=0D1117)
![JavaScript](https://img.shields.io/badge/JavaScript-vanilla-F7DF1E?style=for-the-badge&labelColor=0D1117&logo=javascript&logoColor=F7DF1E)
![Supabase](https://img.shields.io/badge/Supabase-Auth%20%2B%20Realtime-3ECF8E?style=for-the-badge&labelColor=0D1117&logo=supabase&logoColor=3ECF8E)

</div>

## ✨ Recursos

- 🔐 **Login por e-mail e senha** com Supabase Auth
- 🔄 **Tempo real entre aparelhos**: lance no celular e veja no computador
- 📈 **Gráficos em SVG** do mês, desenhados sem biblioteca externa
- 🗣️ **Julius**, assistente que responde sobre os seus lançamentos, via Supabase Edge Function
- 📱 **Instalável** no celular e no desktop, com Service Worker e `manifest.webmanifest`
- 🌙 Tema escuro, em português (pt-BR)

## 🧱 Stack

| Camada | Tecnologia |
|---|---|
| Interface | HTML, CSS e JavaScript puro |
| Backend | Supabase (Auth, Postgres, Realtime, Edge Functions) |
| Instalação e cache | PWA (Service Worker + manifest) |

## 🚀 Como rodar

1. Crie um projeto no [Supabase](https://supabase.com) e copie a URL e a chave pública.
2. Preencha `config.js` com esses valores (`window.CF_CONFIG`).
3. Sirva a pasta com qualquer servidor estático, por exemplo `npx serve .`
4. Abra no navegador, crie a conta no primeiro acesso e use "Instalar app".

## 👤 Autor

**Lahel Landim** · [GitHub](https://github.com/lahelandim) · [LinkedIn](https://www.linkedin.com/in/lahel-landim/)
