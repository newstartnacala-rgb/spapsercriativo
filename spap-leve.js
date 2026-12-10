/* SPAP — «Modo leve» para aparelhos com pouca memória ou lentos
   Liga-se sozinho quando:
     • a app Android diz que o telemóvel tem pouca memória (≤ 3 GB, «low RAM» ou memória a acabar);
     • o navegador indica ≤ 2 GB (ou ≤ 4 GB com processador de ≤ 4 núcleos);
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
    if (dm && dm <= 2) return 'memória ' + dm + ' GB';
    if (dm && dm <= 4 && hc && hc <= 4) return 'memória ' + dm + ' GB · ' + hc + ' núcleos';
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
    try { t.getAnimations().forEach(function (a) { if (!e.animationName || a.animationName === e.animationName) pararUma(a); }); } catch (x) {}
  }

  // ---------- 2) vidro (desfoque): fundo sólido equivalente ----------
  function maisOpaco(txt) {
    return String(txt).replace(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)/g, function (m, r, g, b, a) {
      if (a == null) return m;
      var v = /%$/.test(a) ? parseFloat(a) / 100 : parseFloat(a);
      if (v >= 0.9) return m;
      return 'rgba(' + r + ',' + g + ',' + b + ',' + Math.max(v, 0.94) + ')';
    });
  }
  // a:hover, b::before  ->  a:hover:not(#v1):not(#v2):not(#v3), b:not(#v1):not(#v2):not(#v3)::before
  function reforcar(sel) {
    var partes = [], prof = 0, ini = 0;
    for (var i = 0; i < sel.length; i++) { var ch = sel[i]; if (ch === '(') prof++; else if (ch === ')') prof--; else if (ch === ',' && !prof) { partes.push(sel.slice(ini, i)); ini = i + 1; } }
    partes.push(sel.slice(ini));
    var mais = ':not(#v1):not(#v2):not(#v3)';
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
  function vidroInline(raiz) {
    try {
      (raiz || document).querySelectorAll('[style*="backdrop-filter"]').forEach(function (e) {
        var bg = e.style.background || e.style.backgroundColor; if (bg && /rgba/.test(bg)) e.style.background = maisOpaco(bg);
      });
    } catch (x) {}
  }

  // ---------- 3) imagens só quando aparecem ----------
  function imagensPreguicosas(raiz) {
    try {
      (raiz || document).querySelectorAll('img:not([loading])').forEach(function (i) {
        if (i.closest('#tela-carregando,#carregando,.pc-cena,.tc-cena')) return;
        i.setAttribute('loading', 'lazy'); if (!i.hasAttribute('decoding')) i.setAttribute('decoding', 'async');
      });
    } catch (e) {}
  }

  var CSS = '' +
    'html.spap-leve:not(#l1):not(#l2):not(#l3) *:not(#l4):not(#l5),html.spap-leve:not(#l1):not(#l2):not(#l3) *:not(#l4):not(#l5)::before,html.spap-leve:not(#l1):not(#l2):not(#l3) *:not(#l4):not(#l5)::after{backdrop-filter:none!important;-webkit-backdrop-filter:none!important;}' +
    'html.spap-leve .spap-neve{display:none!important;}' +
    /* sombras enormes e desfocadas custam memória gráfica: ficam mais simples */
    'html.spap-leve .spap-grinalda:after{animation:none!important;}' +
    '#spap-leve-aviso{position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:2147483600;display:flex;align-items:center;gap:10px;' +
      'background:#0f172a;color:#fff;font:600 13px/1.3 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:10px 12px 10px 14px;border-radius:14px;box-shadow:0 8px 24px rgba(0,0,0,.25);max-width:calc(100vw - 24px);}' +
    '#spap-leve-aviso button{border:0;border-radius:9px;padding:6px 10px;font:700 12px system-ui,sans-serif;background:#334155;color:#fff;cursor:pointer;}';

  var obs = null, pend = false;
  function aoMudarDom(muts) {
    if (pend) return; pend = true;
    setTimeout(function () { pend = false; if (!ligado) return; imagensPreguicosas(); vidroInline(); }, 400);
  }

  function aviso() {
    if (LS.get('spap_leve_avisado') === '1' || !document.body) return;
    LS.set('spap_leve_avisado', '1');
    var a = document.createElement('div'); a.id = 'spap-leve-aviso'; a.setAttribute('role', 'status');
    a.innerHTML = '<span>⚡ Modo leve ligado: este aparelho tem pouca memória, por isso o sistema ficou mais leve.</span><button type="button">Desligar</button>';
    a.querySelector('button').onclick = function () { spapLeve.desligar(true); };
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
  }
  function desligar(lembrar) {
    if (lembrar) { LS.set('spap_leve', '0'); LS.set('spap_leve_auto', null); }
    location.reload();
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

  window.spapLeve = {
    ligar: function (porque) { ligar(porque || 'manual'); if ((porque || 'manual') === 'manual') LS.set('spap_leve', '1'); },
    desligar: desligar,
    ativo: function () { return ligado; },
    motivo: function () { return motivo; }
  };

  var forc = LS.get('spap_leve');
  if (forc === '1') ligar('ligado à mão');
  else if (forc !== '0') { var m = motivoAparelho(); if (m) ligar(m); }
  // aparelhos que parecem bons: confirma a medir uma vez, 7 s depois de abrir (a apresentação já acabou)
  if (!ligado && forc !== '0') window.addEventListener('load', function () { setTimeout(medir, 7000); });
})();
