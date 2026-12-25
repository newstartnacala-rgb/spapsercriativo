/* SPAP — «Modo leve» para aparelhos com pouca memória ou lentos
   Liga-se sozinho quando:
     • a app Android diz que o telemóvel tem pouca memória (≤ 3 GB, «low RAM» ou memória a acabar);
     • o navegador indica ≤ 4 GB de memória;
     • o aparelho mostra que não aguenta (imagem a saltar: medido uma vez; fica lembrado).
   O que faz (as funções ficam todas iguais):
     • pára as animações decorativas que nunca acabam (brilhos, «água», moedas, pontos a pulsar);
       a apresentação do carrinho, os carregamentos e as animações curtas continuam;
     • troca o efeito de vidro (desfoque) por um fundo sólido equivalente;
     • desliga a neve de Natal (o chapéu fica) e carrega as imagens só quando aparecem.
   Manual: ?leve=1 / ?leve=0 (fica guardado) · spapLeve.ligar() / spapLeve.desligar() */
(function () {
  'use strict';
  if (window.spapLeve) return;
  var doc = document.documentElement;
  var LS = { get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: function (k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} } };

  try { var q = new URLSearchParams(location.search).get('leve'); if (q === '1' || q === '0') LS.set('spap_leve', q); } catch (e) {}

  function motivoAparelho() {
    try {
      if (window.SPAPNative && SPAPNative.memoria) {
        var m = JSON.parse(SPAPNative.memoria() || '{}');
        if (m.baixa || m.aperto) return 'memória baixa (Android)';
        if (m.totalMB && m.totalMB <= 3200) return 'memória ' + Math.round(m.totalMB / 1024 * 10) / 10 + ' GB';
      }
    } catch (e) {}
    var dm = navigator.deviceMemory, hc = navigator.hardwareConcurrency;
    if (dm && dm <= 4) return 'memória ' + dm + ' GB' + (hc ? ' · ' + hc + ' núcleos' : '');
    if (LS.get('spap_leve_auto') === '1') return 'aparelho lento (medido)';
    return '';
  }

  var ligado = false, motivo = '';

  // ---------- 1) animações decorativas infinitas: param ----------
  // fica a correr: apresentação do carrinho, ecrãs de carregar, rodinhas de espera
  var MANTER = '#tela-carregando,#carregando,.pc-cena,.tc-cena,.spinner,.loader,[class*="spinner"],[class*="carregar"],[aria-busy="true"]';
  var NOME_MANTER = /spin|girar|rodar|rotat|loading|carreg|tc-|pc-/i;
  function eInfinita(a) { try { return a.effect && a.effect.getTiming && a.effect.getTiming().iterations === Infinity; } catch (e) { return false; } }
  function pararUma(a) {
    if (!a || a.playState === 'idle' || !eInfinita(a)) return;
    var alvo = a.effect && a.effect.target, nome = a.animationName || '';
    if (NOME_MANTER.test(nome)) return;
    if (alvo && alvo.closest && alvo.closest(MANTER)) return;
    try { a.cancel(); } catch (e) {}
  }
  function pararTodas() { if (!ligado || !document.getAnimations) return; try { document.getAnimations().forEach(pararUma); } catch (e) {} }
  function aoComecar(e) {
    if (!ligado) return;
    var t = e.target; if (!t || !t.getAnimations) return;
    // brilhos feitos com ::before/::after: só aparecem com {subtree:true} (sem isto nunca paravam)
    try {
      (e.pseudoElement ? t.getAnimations({ subtree: true }) : t.getAnimations()).forEach(function (a) {
        if (a.effect && a.effect.target !== t) return;
        if (!e.animationName || a.animationName === e.animationName) pararUma(a);
      });
    } catch (x) {}
  }

  // ---------- 2) vidro (desfoque): fundo sólido equivalente ----------
  function maisOpaco(txt) {
    return String(txt).replace(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)/g, function (m, r, g, b, a) {
      if (a == null) return m;
      var v = /%$/.test(a) ? parseFloat(a) / 100 : parseFloat(a);
      if (v >= 0.9) return m;
      // véus escuros por trás de janelas e menus (ex.: rgba(10,16,30,.26)) ficam como estão: só os painéis ganham fundo
      var lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      if (lum < 0.4 && v < 0.5) return m;
      return 'rgba(' + r + ',' + g + ',' + b + ',' + Math.max(v, 0.94) + ')';
    });
  }
  // reescreve a lista de seletores (mantém a mesma força)
  function reforcar(sel) {
    var partes = [], prof = 0, ini = 0;
    for (var i = 0; i < sel.length; i++) { var ch = sel[i]; if (ch === '(') prof++; else if (ch === ')') prof--; else if (ch === ',' && !prof) { partes.push(sel.slice(ini, i)); ini = i + 1; } }
    partes.push(sel.slice(ini));
    var mais = '';   // mesma força da regra original: ganha só por vir depois (as variantes de tema mais específicas continuam a mandar)
    return partes.map(function (p) { p = p.trim(); var k = p.indexOf('::'); return k >= 0 ? p.slice(0, k) + mais + p.slice(k) : p + mais; }).join(',');
  }
  var estiloVidro = null;
  function vidroSolido() {
    var regras = [];
    function varrer(lista) {
      for (var i = 0; i < lista.length; i++) {
        var r = lista[i];
        if (r.cssRules && !r.selectorText) { try { varrer(r.cssRules); } catch (e) {} continue; }   // @media, @supports
        if (!r.style || !r.selectorText) continue;
        // cores de vidro guardadas em variáveis (--svc, --svc2): ficam quase opacas
        for (var k = 0; k < r.style.length; k++) {
          var pn = r.style[k];
          if (/^--svc2?$/.test(pn)) { var pv = r.style.getPropertyValue(pn); if (/rgba|hsla/.test(pv)) regras.push(reforcar(r.selectorText) + '{' + pn + ':' + maisOpaco(pv) + ' !important}'); }
        }
        var bf = r.style.getPropertyValue('backdrop-filter') || r.style.getPropertyValue('-webkit-backdrop-filter');
        if (!bf || bf === 'none') continue;
        var bg = r.style.getPropertyValue('background') || r.style.getPropertyValue('background-color') || r.style.getPropertyValue('background-image');
        if (bg && /rgba|hsla|\//.test(bg)) regras.push(reforcar(r.selectorText) + '{background:' + maisOpaco(bg) + ' !important}');
      }
    }
    for (var s = 0; s < document.styleSheets.length; s++) { try { var fo = document.styleSheets[s]; if (fo.ownerNode && fo.ownerNode.id === 'spap-leve-vidro') continue; varrer(fo.cssRules); } catch (e) {} }
    if (!estiloVidro) { estiloVidro = document.createElement('style'); estiloVidro.id = 'spap-leve-vidro'; }
    estiloVidro.textContent = regras.join('\n');
    (document.head || doc).appendChild(estiloVidro);   // sempre no fim: ganha às folhas que chegaram depois
  }
  // elementos dentro da raiz (e a própria raiz, se servir)
  function comRaiz(raiz, sel) {
    var l = Array.prototype.slice.call((raiz || document).querySelectorAll(sel));
    if (raiz && raiz.matches && raiz.matches(sel)) l.push(raiz);
    return l;
  }
  function vidroInline(raiz) {
    try {
      comRaiz(raiz, '[style*="backdrop-filter"]').forEach(function (e) {
        var bg = e.style.background || e.style.backgroundColor; if (bg && /rgba/.test(bg)) e.style.background = maisOpaco(bg);
      });
    } catch (x) {}
  }

  // ---------- 3) imagens só quando aparecem ----------
  function imagensPreguicosas(raiz) {
    try {
      comRaiz(raiz, 'img:not([loading])').forEach(function (i) {
        if (i.closest('#tela-carregando,#carregando,.pc-cena,.tc-cena')) return;
        i.setAttribute('loading', 'lazy'); if (!i.hasAttribute('decoding')) i.setAttribute('decoding', 'async');
      });
    } catch (e) {}
  }

  var CSS = '' +
    'html.spap-leve:not(#l1):not(#l2):not(#l3) *:not(#l4):not(#l5),html.spap-leve:not(#l1):not(#l2):not(#l3) *:not(#l4):not(#l5)::before,html.spap-leve:not(#l1):not(#l2):not(#l3) *:not(#l4):not(#l5)::after{backdrop-filter:none!important;-webkit-backdrop-filter:none!important;}' +
    'html.spap-leve .spap-neve{display:none!important;}' +
    /* Monitor: as listas não repetem a animação de entrada a cada venda */
    'html.spap-leve .t10-anim,html.spap-leve .uv-anim,html.spap-leve .t10-anim .t10-img,html.spap-leve .t10-anim .t10-barra i{animation:none!important;}' +
    /* sombras enormes e desfocadas custam memória gráfica: ficam mais simples */
    'html.spap-leve .spap-grinalda:after{animation:none!important;}' +
    '#spap-leve-aviso{position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:2147483600;display:flex;align-items:center;gap:10px;' +
      'background:#0f172a;color:#fff;font:600 13px/1.3 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:10px 12px 10px 14px;border-radius:14px;box-shadow:0 8px 24px rgba(0,0,0,.25);max-width:calc(100vw - 24px);}' +
    '#spap-leve-aviso button{border:0;border-radius:9px;padding:6px 10px;font:700 12px system-ui,sans-serif;background:#334155;color:#fff;cursor:pointer;}';

  // só examina o que entrou de novo na página (antes voltava a percorrer a página inteira a cada mudança)
  var obs = null, pend = false, novos = [];
  function aoMudarDom(muts) {
    for (var i = 0; i < muts.length; i++) { var a = muts[i].addedNodes; for (var j = 0; j < a.length; j++) if (a[j].nodeType === 1) novos.push(a[j]); }
    if (pend || !novos.length) return; pend = true;
    setTimeout(function () {
      pend = false; var l = novos; novos = []; if (!ligado) return;
      l.forEach(function (n) { if (n.isConnected) { imagensPreguicosas(n); vidroInline(n); } });
    }, 400);
  }

  // ---------- 4) descanso: 20 s sem ninguém tocar → os enfeites param (em TODOS os aparelhos) ----------
  // Só os enfeites desta lista (alarmes, chamadas, rodinhas de espera e avisos nunca param). Ao primeiro toque, continuam.
  var ENFEITE = /^(agua-|kpi-|vr[A-Z]|vv-|uvCarro|carro|su-(flutua|brilho)|m2GvBrilho|m2EdBrilho|m2-sos-pulse|t10Brilha|trofeu|coroa|salToca|nav-ico|bt-brilho|pgBrilho|npPulso|pulsar$|spapPisca|spapSelo)/;
  var ultToque = Date.now(), dormindo = false, paradas = [];
  function descansar() {
    if (ligado || document.hidden || !document.getAnimations || Date.now() - ultToque < 20000) return;
    try {
      document.getAnimations().forEach(function (a) {
        if (a.playState !== 'running' || !ENFEITE.test(a.animationName || '') || !eInfinita(a)) return;
        a.pause(); paradas.push(a);
      });
    } catch (e) {}
    if (!dormindo) { dormindo = true; doc.classList.add('spap-descanso'); }
  }
  function acordar() {
    ultToque = Date.now(); if (!dormindo) return;
    dormindo = false; doc.classList.remove('spap-descanso');
    var l = paradas; paradas = [];
    l.forEach(function (a) { try { if (a.playState === 'paused' && a.effect && a.effect.target && a.effect.target.isConnected) a.play(); } catch (e) {} });
    try { window.dispatchEvent(new CustomEvent('spap-acordou')); } catch (e) {}
  }
  ['pointerdown', 'pointermove', 'touchstart', 'keydown', 'wheel'].forEach(function (n) { window.addEventListener(n, acordar, { capture: true, passive: true }); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) acordar(); });
  setInterval(descansar, 5000);

  function aviso() {
    if (LS.get('spap_leve_avisado') === '1' || !document.body) return;
    LS.set('spap_leve_avisado', '1');
    var a = document.createElement('div'); a.id = 'spap-leve-aviso'; a.setAttribute('role', 'status');
    a.innerHTML = '<span>⚡ Modo leve ligado: este aparelho tem pouca memória, por isso o sistema ficou mais leve.</span><button type="button">Desligar</button>';
    a.querySelector('button').onclick = function () { desligar(true); };
    document.body.appendChild(a);
    setTimeout(function () { try { a.remove(); } catch (e) {} }, 7000);
  }

  function ligar(porque) {
    if (ligado) return;
    if (LS.get('spap_leve') === '0' && porque !== 'manual' && porque !== 'memoria') return;   // o utilizador desligou
    ligado = true; motivo = porque || motivo || 'manual';
    doc.classList.add('spap-leve');
    var st = document.createElement('style'); st.id = 'spap-leve-css'; st.textContent = CSS; (document.head || doc).appendChild(st);
    document.addEventListener('animationstart', aoComecar, true);
    document.addEventListener('animationiteration', aoComecar, true);
    // o «vidro» fica com o mesmo aspecto mas sem desfoque: fundo sólido (ver vidroSolido)
    var semVidro = function () {};
    var pronto = function () {
      semVidro(); pararTodas(); vidroSolido(); vidroInline(); imagensPreguicosas();
      if (window.MutationObserver && !obs) { obs = new MutationObserver(aoMudarDom); obs.observe(document.body, { childList: true, subtree: true }); }
      setTimeout(function () { semVidro(); pararTodas(); }, 1500); setTimeout(function () { semVidro(); pararTodas(); vidroSolido(); }, 5000);   // folhas de estilo que chegam depois
      setTimeout(aviso, 6000);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', pronto); else pronto();
    try { window.dispatchEvent(new CustomEvent('spap-leve', { detail: { motivo: motivo } })); } catch (e) {}
    pintar();
  }
  function desligar(lembrar) {
    if (lembrar) { LS.set('spap_leve', '0'); LS.set('spap_leve_auto', null); }
    if (!ligado) { pintar(); return; }
    ligado = false;
    doc.classList.remove('spap-leve');
    document.removeEventListener('animationstart', aoComecar, true);
    document.removeEventListener('animationiteration', aoComecar, true);
    if (obs) { obs.disconnect(); obs = null; }
    ['spap-leve-css', 'spap-leve-vidro'].forEach(function (id) { var e = document.getElementById(id); if (e) e.remove(); });
    estiloVidro = null;
    var av = document.getElementById('spap-leve-aviso'); if (av) av.remove();
    // as animações que estavam paradas voltam a andar (sem recarregar a página: o carrinho não se perde)
    var st = document.createElement('style'); st.textContent = '*,*::before,*::after{animation-name:none!important}';
    (document.head || doc).appendChild(st); void doc.offsetHeight; getComputedStyle(doc).color;
    requestAnimationFrame(function () { st.remove(); });
    try { window.dispatchEvent(new CustomEvent('spap-leve-off')); } catch (e) {}
    pintar();
  }

  // ---------- medição: o aparelho aguenta? (uma vez, depois da abertura) ----------
  function medir() {
    if (ligado || LS.get('spap_leve') === '0' || LS.get('spap_leve_medido') === '1') return;
    if (document.hidden) { document.addEventListener('visibilitychange', function f() { if (!document.hidden) { document.removeEventListener('visibilitychange', f); setTimeout(medir, 3000); } }); return; }
    var n = 0, t0 = 0, lento = 0, ult = 0;
    function passo(t) {
      if (!t0) { t0 = ult = t; }
      var d = t - ult; ult = t; n++;
      if (d > 50) lento++;                       // fotograma a saltar (< 20 por segundo)
      if (t - t0 < 4000 && !document.hidden) return requestAnimationFrame(passo);
      if (document.hidden) return;              // interrompido: mede noutra altura
      LS.set('spap_leve_medido', '1');
      var fps = n / ((t - t0) / 1000);
      if (fps < 24 || lento > n * 0.35) { LS.set('spap_leve_auto', '1'); ligar('aparelho lento (' + Math.round(fps) + ' imagens/s)'); }
    }
    requestAnimationFrame(passo);
  }

  // ---------- interruptor «Modo leve» nas Definições (engrenagem + interruptor) ----------
  var CSS_SW = '' +
    '.slv{display:flex;align-items:center;gap:12px;padding:12px;margin:0 0 12px;border-radius:16px;background:#fff;border:1.5px solid #e2e8f0;cursor:pointer;user-select:none;-webkit-user-select:none;text-align:left;width:100%;box-sizing:border-box;font:inherit;color:#0f172a;-webkit-tap-highlight-color:transparent;}' +
    '.slv:focus-visible{outline:3px solid rgba(37,99,235,.35);outline-offset:2px;}' +
    '.slv.on{border-color:#f59e0b;}' +
    '.slv-eng{width:42px;height:42px;border-radius:13px;display:grid;place-items:center;background:linear-gradient(135deg,#f8fafc,#e2e8f0);color:#334155;flex-shrink:0;transition:transform .5s cubic-bezier(.3,1.3,.5,1),background .2s;}' +
    '.slv.on .slv-eng{transform:rotate(180deg);background:linear-gradient(135deg,#fde68a,#fbbf24 55%,#f59e0b);color:#1f2937;}' +
    '.slv-t{flex:1;min-width:0;}.slv-t b{display:block;font-size:14px;color:#0f172a;}.slv-t small{display:block;font-size:12px;color:#64748b;margin-top:2px;line-height:1.4;}' +
    '.slv-sw{position:relative;width:46px;height:27px;border-radius:999px;background:#cbd5e1;flex-shrink:0;transition:background .2s;}' +
    '.slv-sw:after{content:"";position:absolute;top:3px;left:3px;width:21px;height:21px;border-radius:50%;background:#fff;box-shadow:0 2px 5px rgba(0,0,0,.2);transition:left .2s;}' +
    '.slv.on .slv-sw{background:#f59e0b;}.slv.on .slv-sw:after{left:22px;}' +
    /* escuro (Banca/Monitor em modo escuro, Loja escura) */
    'html.dark .slv,body.escuro .slv,body.dark .slv,body.m2-escuro .slv,body.banca-escuro .slv{background:#1e293b;border-color:#334155;color:#e2e8f0;}' +
    'html.dark .slv-t b,body.escuro .slv-t b,body.dark .slv-t b,body.m2-escuro .slv-t b,body.banca-escuro .slv-t b{color:#f1f5f9;}' +
    /* na barra lateral da Loja: mais compacto */
    '.slv.slv-compacto{padding:9px 10px;margin:4px 0 10px;border-radius:12px;gap:10px;}.slv.slv-compacto .slv-eng{width:34px;height:34px;border-radius:10px;}.slv.slv-compacto .slv-t b{font-size:13px;}.slv.slv-compacto .slv-t small{font-size:11px;}' +
    '.slv.slv-compacto .slv-sw{width:40px;height:23px;}.slv.slv-compacto .slv-sw:after{width:17px;height:17px;}.slv.on.slv-compacto .slv-sw:after{left:20px;}';
  var ENG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';

  function pintar() {
    var fraco = !!motivoAparelho();
    document.querySelectorAll('.slv').forEach(function (b) {
      b.classList.toggle('on', ligado); b.setAttribute('aria-checked', ligado ? 'true' : 'false');
      var t = b.querySelector('.slv-txt'); if (!t) return;
      t.textContent = ligado ? 'Ligado — mais leve, funções iguais.'
        : (fraco ? 'Desligado — recomendado neste aparelho.' : 'Desligado — com animações e efeitos.');
    });
  }
  function trocar() {
    if (ligado) { desligar(true); aviso2('Modo leve desligado'); }
    else { LS.set('spap_leve', '1'); ligar('ligado à mão'); aviso2('⚡ Modo leve ligado'); }
  }
  // confirmação curta (usa o aviso da própria página se existir)
  function aviso2(txt) {
    try { if (typeof window.toast === 'function') { window.toast(txt, 'ok'); return; } } catch (e) {}
    try { if (typeof window.mostrarToast === 'function') { window.mostrarToast(txt); return; } } catch (e) {}
  }
  function interruptor(compacto) {
    var b = document.createElement('div');
    b.className = 'slv' + (compacto ? ' slv-compacto' : ''); b.setAttribute('role', 'switch'); b.tabIndex = 0;
    b.innerHTML = '<span class="slv-eng">' + ENG + '</span><span class="slv-t"><b>Modo leve</b><small class="slv-txt"></small></span><i class="slv-sw"></i>';
    b.addEventListener('click', function (e) { e.stopPropagation(); trocar(); });
    b.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); trocar(); } });
    return b;
  }
  // põe o interruptor nas Definições de cada app (Loja, Monitor, Banca, Monitor da Banca)
  function montar() {
    if (!document.getElementById('spap-leve-sw-css')) { var c = document.createElement('style'); c.id = 'spap-leve-sw-css'; c.textContent = CSS_SW; (document.head || doc).appendChild(c); }
    var feito = false;
    var bvd = document.getElementById('bvd');                                   // Banca: logo a seguir ao «Modo vidro»
    if (bvd && !document.querySelector('#folha-definicoes .slv')) { bvd.parentNode.insertBefore(interruptor(), bvd.nextSibling); feito = true; }
    var bmc = document.querySelector('#folha-definicoes .conteudo');            // Monitor da Banca: no topo das Definições
    if (!bvd && bmc && !bmc.querySelector('.slv')) { bmc.insertBefore(interruptor(), bmc.firstChild); feito = true; }
    var dl = document.querySelector('#def-sheet .def-lista');                   // Monitor: a seguir ao «Modo escuro»
    if (dl && !dl.querySelector('.slv')) {
      var esc = document.getElementById('def-escuro-sw'); var depois = esc && esc.closest('.def-item');
      var it = interruptor(); it.style.margin = '6px 0';
      if (depois && depois.nextSibling) dl.insertBefore(it, depois.nextSibling); else dl.insertBefore(it, dl.firstChild);
      feito = true;
    }
    var m2 = document.getElementById('m2-def-painel');                          // Loja: barra lateral → Definições
    if (m2 && !m2.querySelector('.slv')) {
      var tits = m2.querySelectorAll('.m2-def-titulo'), op = null;
      for (var i = 0; i < tits.length; i++) if (/Op/.test(tits[i].textContent)) op = tits[i];
      m2.insertBefore(interruptor(true), op ? op.nextSibling : null); feito = true;
    }
    if (feito) pintar();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montar); else montar();
  setTimeout(montar, 2500);

  window.spapLeve = {
    ligar: function (porque) { ligar(porque || 'manual'); if ((porque || 'manual') === 'manual') LS.set('spap_leve', '1'); },
    desligar: desligar,
    ativo: function () { return ligado; },
    trocar: trocar, montar: montar, interruptor: interruptor,
    motivo: function () { return motivo; }
  };

  var forc = LS.get('spap_leve');
  if (forc === '1') ligar('ligado à mão');
  else if (forc !== '0') { var m = motivoAparelho(); if (m) ligar(m); }
  // aparelhos que parecem bons: confirma a medir uma vez, 7 s depois de abrir (a apresentação já acabou)
  if (!ligado && forc !== '0') window.addEventListener('load', function () { setTimeout(medir, 7000); });
})();
