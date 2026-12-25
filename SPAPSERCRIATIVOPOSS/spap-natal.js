/* SPAP — Época festiva nos carrinhos
   • 1 a 25 de Dezembro ...... «Feliz Natal»: chapéu de Pai Natal em todos os carrinhos + neve
   • 26 a 31 de Dezembro ..... «Festas Felizes»: chapéu de festa + neve com brilhos dourados
   • 1 de Janeiro em diante .. tudo volta ao normal (sozinho, sem publicar nada)
   Leve e seguro: uma só animação para todas as zonas de neve, ~30 imagens/s, pára com a app
   escondida, nunca apanha cliques (pointer-events:none) e respeita «reduzir movimento».
   Teste: ?festivo=natal | festas | nao  (fica só nesse separador). */
(function () {
  'use strict';
  if (window.__spapNatal) return; window.__spapNatal = true;

  var BASE = (function () { try { var s = document.currentScript && document.currentScript.src; return s ? s.replace(/[^/]*$/, '') : ''; } catch (e) { return ''; } })();
  var doc = document.documentElement;

  function faseDe(d) {
    if (d.getMonth() !== 11) return '';
    return d.getDate() <= 25 ? 'natal' : 'festas';
  }
  function faseActual() {
    try {
      var q = new URLSearchParams(location.search).get('festivo');
      if (q) sessionStorage.setItem('spap_festivo', q);
      var f = sessionStorage.getItem('spap_festivo');
      if (f === 'natal' || f === 'festas') return f;
      if (f === 'nao') return '';
    } catch (e) {}
    return faseDe(new Date());
  }

  var TXT = { natal: '🎄 Feliz Natal', festas: '🎉 Festas Felizes' };
  var fase = '';
  var reduzir = false;
  try { reduzir = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}

  // ---------------- estilos ----------------
  var estilo = null;
  function css() {
    var u = function (n) { return 'url("' + BASE + 'icons3d/' + n + '")'; };
    return '' +
      /* todos os carrinhos 3D (login, ecrã de entrada, produtos sem foto, listas…) ganham o chapéu */
      'html.spap-natal img[src*="icons3d/cart.png"]{content:' + u('cart-natal.png') + ';}' +
      'html.spap-festas img[src*="icons3d/cart.png"]{content:' + u('cart-festas.png') + ';}' +
      /* neve: nunca apanha cliques */
      '.spap-neve{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none!important;display:block;border-radius:inherit;}' +
      '.spap-neve.atras{z-index:-1;}.spap-neve.frente{z-index:6;}' +
      '.spap-neve-host{isolation:isolate;}' +
      /* mensagem */
      '.spap-selo{display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:999px;font:800 12px/1.2 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;letter-spacing:.3px;color:#fff;white-space:nowrap;pointer-events:none;' +
        'box-shadow:0 6px 16px rgba(185,28,28,.28),inset 0 1px 0 rgba(255,255,255,.35);background:linear-gradient(135deg,#dc2626,#b91c1c 55%,#15803d);animation:spapSelo 3.2s ease-in-out infinite;}' +
      'html.spap-festas .spap-selo{background:linear-gradient(135deg,#f59e0b,#d97706 50%,#1d4ed8);box-shadow:0 6px 16px rgba(217,119,6,.3),inset 0 1px 0 rgba(255,255,255,.4);}' +
      '.spap-selo.sob{display:flex;width:max-content;margin:2px auto 8px;}' +
      '#tela-carregando>.spap-selo{margin:6px auto 2px;}' +
      '@keyframes spapSelo{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}' +
      /* grinalda de luzes no topo do carrinho de vendas */
      '.spap-grinalda{position:absolute;left:0;right:0;top:0;height:9px;pointer-events:none;z-index:3;overflow:hidden;border-radius:inherit;}' +
      '.spap-grinalda:before,.spap-grinalda:after{content:"";position:absolute;inset:0;background-repeat:repeat-x;background-size:44px 9px;}' +
      '.spap-grinalda:before{background-image:radial-gradient(circle at 6px 4px,#ef4444 0 3px,transparent 3.6px),radial-gradient(circle at 20px 5px,#22c55e 0 3px,transparent 3.6px),radial-gradient(circle at 34px 4px,#f59e0b 0 3px,transparent 3.6px),linear-gradient(#0000 3px,rgba(21,128,61,.55) 3px 4px,#0000 4px);}' +
      '.spap-grinalda:after{background-image:radial-gradient(circle at 6px 4px,rgba(255,255,255,.95) 0 1.4px,transparent 2px),radial-gradient(circle at 34px 4px,rgba(255,255,255,.95) 0 1.4px,transparent 2px);animation:spapPisca 1.6s steps(2,end) infinite;}' +
      'html.spap-festas .spap-grinalda:before{background-image:radial-gradient(circle at 6px 4px,#f59e0b 0 3px,transparent 3.6px),radial-gradient(circle at 20px 5px,#3b82f6 0 3px,transparent 3.6px),radial-gradient(circle at 34px 4px,#e11d48 0 3px,transparent 3.6px),linear-gradient(#0000 3px,rgba(180,130,20,.6) 3px 4px,#0000 4px);}' +
      '@keyframes spapPisca{50%{opacity:.15}}' +
      /* chapéu por cima do 🛒 dos títulos e do ícone do carrinho */
      '.spap-chapeu{position:relative;display:inline-block;}' +
      '.spap-chapeu:after{content:"";position:absolute;left:-22%;top:-38%;width:78%;height:60%;background:' + u('chapeu-natal.png') + ' center/contain no-repeat;pointer-events:none;transform:rotate(-12deg);}' +
      'html.spap-festas .spap-chapeu:after{background-image:' + u('chapeu-festas.png') + ';left:-4%;top:-55%;transform:rotate(-8deg);}' +
      /* com a app pesada (definições abertas) a neve pára; com «reduzir movimento» fica parada */
      '@media (prefers-reduced-motion:reduce){.spap-selo,.spap-grinalda:after{animation:none!important}}';
  }

  // ---------------- neve (um só motor para todas as zonas) ----------------
  var campos = [], rafId = 0, ultimo = 0, PASSO = 1000 / 30;
  var DPR = Math.min(window.devicePixelRatio || 1, 1.5);
  var sprites = null;

  function criarSprites() {
    function sp(tam, desenhar) { var c = document.createElement('canvas'); c.width = c.height = tam; desenhar(c.getContext('2d'), tam); return c; }
    var bola = sp(32, function (g, t) {
      var r = g.createRadialGradient(t / 2, t / 2, 0, t / 2, t / 2, t / 2);
      r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.42, 'rgba(255,255,255,1)');
      r.addColorStop(.58, 'rgba(150,175,220,.85)'); r.addColorStop(.8, 'rgba(150,175,220,.25)'); r.addColorStop(1, 'rgba(150,175,220,0)');
      g.fillStyle = r; g.fillRect(0, 0, t, t);
    });
    var cristal = sp(48, function (g, t) {
      g.translate(t / 2, t / 2); g.lineCap = 'round';
      for (var pass = 0; pass < 2; pass++) {
        g.strokeStyle = pass ? 'rgba(255,255,255,1)' : 'rgba(110,145,205,.8)'; g.lineWidth = pass ? 2.2 : 5;
        for (var i = 0; i < 6; i++) {
          g.save(); g.rotate(i * Math.PI / 3);
          g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -t * .42);
          g.moveTo(0, -t * .24); g.lineTo(-t * .09, -t * .32); g.moveTo(0, -t * .24); g.lineTo(t * .09, -t * .32);
          g.stroke(); g.restore();
        }
      }
    });
    var ouro = sp(24, function (g, t) {
      var r = g.createRadialGradient(t / 2, t / 2, 0, t / 2, t / 2, t / 2);
      r.addColorStop(0, 'rgba(255,248,200,1)'); r.addColorStop(.35, 'rgba(250,204,21,.95)'); r.addColorStop(1, 'rgba(250,204,21,0)');
      g.fillStyle = r; g.fillRect(0, 0, t, t);
    });
    return { bola: bola, cristal: cristal, ouro: ouro };
  }

  function novoFloco(c, emCima) {
    var big = Math.random() < c.cristais;
    var t = big ? (c.tam[1] * (0.9 + Math.random() * 0.6)) : (c.tam[0] + Math.random() * (c.tam[1] - c.tam[0]));
    return {
      x: Math.random() * c.w, y: emCima ? -t - Math.random() * c.h * 0.3 : Math.random() * c.h,
      t: t, vy: (0.35 + Math.random() * 0.65) * c.vel * (0.6 + t / (c.tam[1] * 1.6)),
      fase: Math.random() * 6.28, amp: 0.3 + Math.random() * 0.9, rot: Math.random() * 6.28, vr: (Math.random() - .5) * 0.03,
      a: 0.55 + Math.random() * 0.45,
      s: big ? 'cristal' : (fase === 'festas' && Math.random() < 0.28 ? 'ouro' : 'bola')
    };
  }

  function medir(c) {
    var r = c.host.getBoundingClientRect();
    var w = Math.round(c.fixo ? window.innerWidth : r.width), h = Math.round(c.fixo ? window.innerHeight : r.height);
    if (w === c.w && h === c.h) return;
    var sx = c.w ? w / c.w : 1, sy = c.h ? h / c.h : 1;
    c.w = w; c.h = h;
    c.cv.width = Math.max(1, Math.round(w * DPR)); c.cv.height = Math.max(1, Math.round(h * DPR));
    c.g.setTransform(DPR, 0, 0, DPR, 0, 0);
    var alvo = Math.max(c.min, Math.min(c.max, Math.round(w * h * c.dens / 10000)));
    c.flocos.forEach(function (f) { f.x *= sx; f.y *= sy; });
    while (c.flocos.length < alvo) c.flocos.push(novoFloco(c, false));
    c.flocos.length = alvo;
    if (reduzir) desenhar(c, 0);
  }

  function desenhar(c, dt) {
    var g = c.g, w = c.w, h = c.h;
    g.clearRect(0, 0, w, h);
    var vento = Math.sin(performance.now() / 4000) * 0.25;
    for (var i = 0; i < c.flocos.length; i++) {
      var f = c.flocos[i];
      if (dt) {
        f.fase += 0.02 * dt; f.y += f.vy * dt; f.x += (Math.sin(f.fase) * f.amp * 0.35 + vento) * dt; f.rot += f.vr * dt;
        if (f.y > h + f.t) { c.flocos[i] = f = novoFloco(c, true); }
        if (f.x < -f.t) f.x = w + f.t; else if (f.x > w + f.t) f.x = -f.t;
      }
      g.globalAlpha = f.a * c.alfa;
      var im = sprites[f.s];
      if (f.s === 'cristal') { g.save(); g.translate(f.x, f.y); g.rotate(f.rot); g.drawImage(im, -f.t / 2, -f.t / 2, f.t, f.t); g.restore(); }
      else g.drawImage(im, f.x - f.t / 2, f.y - f.t / 2, f.t, f.t);
    }
    g.globalAlpha = 1;
  }

  function parado() { return document.hidden || doc.classList.contains('def-aberta') || doc.classList.contains('spap-descanso'); }
  function ciclo(agora) {
    rafId = 0;
    if (!campos.length || reduzir) return;
    if (parado()) return;                         // volta a andar com visibilitychange
    rafId = requestAnimationFrame(ciclo);
    var dt = agora - ultimo; if (dt < PASSO - 2) return;
    dt = Math.min(dt, 80) / 16.7; ultimo = agora;
    for (var i = 0; i < campos.length; i++) {
      var c = campos[i];
      if (!c.host.isConnected) { c.morto = true; continue; }
      if (!c.visivel || !c.w || !c.h) continue;
      desenhar(c, dt);
    }
    if (campos.some(function (c) { return c.morto; })) campos = campos.filter(function (c) { return !c.morto; });
  }
  function arrancar() { if (!rafId && !reduzir && !parado() && campos.length) { ultimo = performance.now(); rafId = requestAnimationFrame(ciclo); } }

  window.addEventListener('spap-acordou', function () { arrancar(); });

  var ro = window.ResizeObserver ? new ResizeObserver(function (es) { es.forEach(function (e) { var c = e.target.__spapNeve; if (c) medir(c); }); }) : null;
  var io = window.IntersectionObserver ? new IntersectionObserver(function (es) { es.forEach(function (e) { var c = e.target.__spapNeve; if (c) { c.visivel = e.isIntersecting; if (c.visivel) { medir(c); arrancar(); } } }); }) : null;

  function nevar(host, o) {
    if (!host || host.__spapNeve) return;
    if (doc.classList.contains('spap-leve')) return;          // «Modo leve»: sem neve (o chapéu fica)
    o = o || {};
    var fixo = host === document.body;
    var cv = document.createElement('canvas');
    cv.className = 'spap-neve ' + (o.frente ? 'frente' : 'atras'); cv.setAttribute('aria-hidden', 'true');
    if (fixo) { cv.style.position = 'fixed'; cv.style.zIndex = '2147483000'; }
    else {
      var p = getComputedStyle(host).position;
      if (p === 'static') host.style.position = 'relative';
      if (!o.frente) host.classList.add('spap-neve-host');
    }
    host.insertBefore(cv, host.firstChild);
    var c = { host: host, cv: cv, g: cv.getContext('2d'), w: 0, h: 0, flocos: [], fixo: fixo, visivel: true,
      dens: o.dens || 1, min: o.min || 8, max: o.max || 60, tam: o.tam || [3, 7], vel: o.vel || 1, cristais: o.cristais == null ? 0.12 : o.cristais, alfa: o.alfa || 1 };
    host.__spapNeve = c; campos.push(c);
    medir(c);
    if (fixo) window.addEventListener('resize', function () { medir(c); });
    else { if (ro) ro.observe(host); if (io) io.observe(host); }
    arrancar();
  }

  // ---------------- onde aparece ----------------
  function selo(host, antes) {
    if (!host || host.querySelector(':scope>.spap-selo')) return;
    var s = document.createElement('div'); s.className = 'spap-selo'; s.setAttribute('aria-hidden', 'true'); s.textContent = TXT[fase];
    if (antes) host.insertBefore(s, antes); else host.appendChild(s);
  }
  function seloSob(cena) {
    var n = cena.nextElementSibling; if (n && n.classList.contains('spap-selo')) return;
    var s = document.createElement('div'); s.className = 'spap-selo sob'; s.setAttribute('aria-hidden', 'true'); s.textContent = TXT[fase];
    cena.parentNode.insertBefore(s, cena.nextSibling);
  }
  function grinalda(host) {
    if (!host || host.querySelector(':scope>.spap-grinalda')) return;
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    var g = document.createElement('div'); g.className = 'spap-grinalda'; g.setAttribute('aria-hidden', 'true');
    host.appendChild(g);
  }
  // 🛒 dentro de títulos: o emoji ganha um chapéu
  function chapeuNoEmoji(el) {
    if (!el || el.querySelector('.spap-chapeu')) return;
    var w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null), n;
    while ((n = w.nextNode())) {
      var i = n.nodeValue.indexOf('🛒'); if (i < 0) continue;
      var resto = n.splitText(i); resto.splitText(2);
      var s = document.createElement('span'); s.className = 'spap-chapeu'; s.textContent = '🛒';
      resto.parentNode.replaceChild(s, resto); return;
    }
  }
  var vigias = [], vigiados = [];
  function vigiarEmoji(el) {
    if (!el || el.__spapVigia) return; el.__spapVigia = true; vigiados.push(el);
    chapeuNoEmoji(el);
    if (window.MutationObserver) { var m = new MutationObserver(function () { chapeuNoEmoji(el); }); m.observe(el, { childList: true, subtree: true, characterData: true }); vigias.push(m); }
  }

  function decorarCenas() {
    var q = function (s) { return document.querySelectorAll(s); };
    q('.pc-cena').forEach(function (e) { if (e.querySelector('.pc-c')) { nevar(e, { frente: true, dens: 6, min: 45, max: 120, tam: [3.5, 9], vel: 1.1, cristais: .22 }); if (e.parentNode) seloSob(e); } });
    q('.tc-cena').forEach(function (e) { if (e.querySelector('.tc-carro')) nevar(e, { frente: true, dens: 6, min: 45, max: 120, tam: [3.5, 9], vel: 1.1, cristais: .22 }); });
    var tc = document.getElementById('tela-carregando');
    if (tc) { var cena = tc.querySelector('.tc-cena'); if (cena) { nevar(tc, { dens: 0.9, min: 30, max: 120, tam: [3, 9], vel: 1, cristais: .15 }); selo(tc, cena); } }
  }
  function decorar() {
    var q = function (s) { return document.querySelectorAll(s); };
    decorarCenas();
    // cenas do carrinho a andar (entrada / registo / ecrã de abertura): MUITA neve à frente
    // páginas de entrada: neve suave por cima de tudo (não apanha cliques)
    if (document.querySelector('.pc-cena')) nevar(document.body, { dens: 0.3, min: 24, max: 90, tam: [3, 7], vel: .8, cristais: .14, alfa: .9 });
    // carrinho da venda: neve leve atrás dos produtos + grinalda de luzes
    ['#m2-cart', '.carrinho', '#folha-carrinho .cab', '.barra-carrinho'].forEach(function (s) {
      q(s).forEach(function (e) { nevar(e, { dens: 1.1, min: 12, max: 80, tam: [3, 8], vel: .75, cristais: .2 }); grinalda(e); });
    });
    // chapéu no ícone do título «Carrinho atual» e nos 🛒 dos títulos
    q('#m2-cart .m2-cart-top [data-ico="cart"]').forEach(function (e) { e.classList.add('spap-chapeu'); });
    ['.carrinho-titulo', '#folha-carrinho .cab h3', '.nav a .ic'].forEach(function (s) { q(s).forEach(vigiarEmoji); });
  }

  function limpar() {
    campos.forEach(function (c) { try { c.cv.remove(); delete c.host.__spapNeve; c.host.classList.remove('spap-neve-host'); if (ro) ro.unobserve(c.host); if (io) io.unobserve(c.host); } catch (e) {} });
    campos = [];
    vigias.forEach(function (m) { m.disconnect(); }); vigias = [];
    document.querySelectorAll('.spap-selo,.spap-grinalda').forEach(function (e) { e.remove(); });
    document.querySelectorAll('.spap-chapeu').forEach(function (e) {
      if (e.hasAttribute('data-ico')) e.classList.remove('spap-chapeu'); else e.replaceWith(document.createTextNode(e.textContent));
    });
    vigiados.forEach(function (e) { delete e.__spapVigia; }); vigiados = [];
    doc.classList.remove('spap-natal', 'spap-festas', 'spap-festivo');
  }

  function aplicar() {
    var f = faseActual();
    if (f === fase) return;
    if (fase) limpar();
    fase = f;
    if (!fase) return;
    if (!estilo) { estilo = document.createElement('style'); estilo.id = 'spap-natal-css'; estilo.textContent = css(); (document.head || doc).appendChild(estilo); }
    doc.classList.add('spap-festivo', 'spap-' + fase);
    if (!sprites) sprites = criarSprites();
    // pré-carrega as imagens novas (troca sem piscar)
    [fase === 'natal' ? 'cart-natal.png' : 'cart-festas.png', fase === 'natal' ? 'chapeu-natal.png' : 'chapeu-festas.png'].forEach(function (n) { var i = new Image(); i.src = BASE + 'icons3d/' + n; });
    if (document.readyState !== 'loading') decorar();
    else {
      // carregado no <head>: decora as cenas (ecrã de apresentação, entrada) logo que aparecem,
      // para o carrinho ter chapéu e neve desde o primeiro instante até ao fim
      var mo = window.MutationObserver ? new MutationObserver(function () { if (document.body) decorarCenas(); }) : null;   // antes de pintar
      if (mo) mo.observe(doc, { childList: true, subtree: true });
      document.addEventListener('DOMContentLoaded', function () { if (mo) mo.disconnect(); decorar(); });
    }
  }

  // «Modo leve» ligado depois de abrir: a neve sai e a animação pára
  window.addEventListener('spap-leve', function () {
    campos.forEach(function (c) { try { c.cv.remove(); delete c.host.__spapNeve; c.host.classList.remove('spap-neve-host'); if (ro) ro.unobserve(c.host); if (io) io.unobserve(c.host); } catch (e) {} });
    campos = []; if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  });
  // «Modo leve» desligado nas Definições: a neve volta logo
  window.addEventListener('spap-leve-off', function () { if (fase && document.body) { decorar(); arrancar(); } });
  aplicar();
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { aplicar(); arrancar(); } });
  // quando fecham as definições (def-aberta) a neve volta
  if (window.MutationObserver) new MutationObserver(function () { arrancar(); }).observe(doc, { attributes: true, attributeFilter: ['class'] });
  // à meia-noite de 26/12 e de 1/1 muda sozinho (verifica de 5 em 5 minutos)
  setInterval(aplicar, 5 * 60 * 1000);
  // elementos que só aparecem depois (ex.: carrinho do modo novo) — tenta mais umas vezes no arranque
  [1500, 4000, 9000].forEach(function (t) { setTimeout(function () { if (fase && document.body) decorar(); }, t); });

  window.spapNatal = { fase: function () { return fase; }, faseDe: faseDe, aplicar: aplicar };
})();
