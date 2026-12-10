/* SPAP — VIDEOCHAMADAS entre o Monitor (dono) e a Loja (balcão).
   • Vídeo e voz vão DIRECTAMENTE de aparelho para aparelho (WebRTC, cifrado). O Supabase só passa os
     «sinais» da chamada (tocar, atender, desligar…) por Realtime Broadcast + Presence: não grava nada na
     base de dados nem ocupa o Postgres (sem tabelas, sem consultas).
   • Uso: spapVideo.iniciar({ lojaId, userId, papel:'monitor'|'loja', nome, nomeLoja });
          spapVideo.cartao(elemento)   → cartão profissional com o estado (online / offline) e o botão Ligar
          spapVideo.trocarLoja(lojaId) → o Monitor mudou de loja
   ES2017 (computadores antigos). */
(function () {
  'use strict';
  if (window.spapVideo) return;

  var ICE_PADRAO = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun2.l.google.com:19302'] }, { urls: 'stun:global.stun.twilio.com:3478' }];
  var TOQUE_MAX = 45000;          // sem resposta em 45 s → «Não atendeu»
  var cfg = null, canal = null, topico = '', meuId = '', presentes = {}, cartoes = [], ouvintes = [], iceExtra = null, aLigar = false;
  var ch = null;                  // chamada em curso
  var cidsFeitos = {};            // chamadas já tratadas aqui (o toque repetido não volta a tocar)
  try { meuId = sessionStorage.getItem('spap_vc_id') || ''; } catch (e) {}
  if (!meuId) { meuId = 'd' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); try { sessionStorage.setItem('spap_vc_id', meuId); } catch (e) {} }

  function cliente() { try { return window.supabaseClient || (typeof supabaseClient !== 'undefined' ? supabaseClient : null); } catch (e) { return null; } }
  function outroPapel() { return cfg && cfg.papel === 'monitor' ? 'loja' : 'monitor'; }
  function nomeOutro() { return cfg && cfg.papel === 'monitor' ? 'Loja' : 'Monitor (dono)'; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function suporta() { return !!(window.RTCPeerConnection && navigator.mediaDevices && navigator.mediaDevices.getUserMedia); }
  function aviso(t, erro) { try { if (window.mostrarNotif) return mostrarNotif(t, !!erro); if (window.toast) return toast(t, erro ? 'erro' : 'ok'); } catch (e) {} }

  // tópico só conhecido pelos aparelhos da própria conta (loja + conta do dono)
  function sha(txt) {
    try { if (window.crypto && crypto.subtle) return crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt)).then(function (b) { return Array.from(new Uint8Array(b)).slice(0, 12).map(function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }); } catch (e) {}
    var h = 0; for (var i = 0; i < txt.length; i++) { h = ((h << 5) - h + txt.charCodeAt(i)) | 0; } return Promise.resolve('h' + (h >>> 0).toString(16));
  }

  // ---------- estilo ----------
  var CSS = ''
    + '.svc-card{display:flex;align-items:center;gap:14px;padding:16px;border-radius:18px;background:linear-gradient(135deg,#0f172a,#1e293b);color:#fff;box-shadow:0 10px 28px rgba(15,23,42,.22);font-family:inherit;text-align:left;margin:0 0 14px;position:relative;overflow:hidden}'
    + '.svc-card .svc-ic{flex:0 0 auto;width:54px;height:54px;border-radius:16px;display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#22c55e,#15803d);box-shadow:0 8px 18px rgba(34,197,94,.35)}'
    + '.svc-card .svc-ic svg{width:28px;height:28px;fill:#fff}'
    + '.svc-card .svc-tx{flex:1;min-width:0}'
    + '.svc-card .svc-t{font-size:16.5px;font-weight:800;line-height:1.2;color:#fff}'
    + '.svc-card .svc-s{display:flex;align-items:center;gap:7px;margin-top:5px;font-size:13px;font-weight:600;color:#cbd5e1}'
    + '.svc-card .svc-s i{width:9px;height:9px;border-radius:50%;background:#64748b;flex:0 0 auto}'
    + '.svc-card.on .svc-s i{background:#22c55e;box-shadow:0 0 0 4px rgba(34,197,94,.22)}'
    + '.svc-card .svc-b{flex:0 0 auto;border:0;border-radius:14px;padding:12px 18px;font:inherit;font-size:14.5px;font-weight:800;color:#fff;background:#16a34a;cursor:pointer;display:flex;align-items:center;gap:8px;box-shadow:0 6px 16px rgba(22,163,74,.35)}'
    + '.svc-card .svc-b svg{width:18px;height:18px;fill:#fff}'
    + '.svc-card .svc-b:disabled{background:#475569;box-shadow:none;cursor:default;opacity:.9}'
    + '@media (max-width:420px){.svc-card{flex-wrap:wrap}.svc-card .svc-b{width:100%;justify-content:center}}'
    // ecrã da chamada
    + '#svc{position:fixed;inset:0;z-index:2147483000;background:#0b1220;color:#fff;display:flex;flex-direction:column;font-family:Inter,"Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif;-webkit-user-select:none;user-select:none}'
    + '#svc .svc-palco{position:relative;flex:1;overflow:hidden;background:radial-gradient(1200px 600px at 50% 30%,#1e293b,#0b1220)}'
    + '#svc video{background:#000}'
    + '#svc #svc-rem{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000;opacity:0;transition:opacity .3s}'
    + '#svc.ligado #svc-rem{opacity:1}'
    + '#svc #svc-loc{position:absolute;right:16px;bottom:16px;width:min(28vw,180px);aspect-ratio:3/4;object-fit:cover;border-radius:16px;border:2px solid rgba(255,255,255,.85);box-shadow:0 10px 28px rgba(0,0,0,.5);transform:scaleX(-1);z-index:2}'
    + '#svc.cam-tras #svc-loc{transform:none}'
    + '#svc.sem-cam #svc-loc,#svc:not(.com-loc) #svc-loc{visibility:hidden}'
    + '#svc .svc-info{position:absolute;left:0;right:0;top:0;padding:calc(env(safe-area-inset-top) + 18px) 20px 40px;background:linear-gradient(180deg,rgba(2,6,23,.75),rgba(2,6,23,0));z-index:3;display:flex;align-items:center;gap:12px}'
    + '#svc .svc-info img{width:42px;height:42px;border-radius:50%;background:#fff;object-fit:contain;padding:2px;flex:0 0 auto}'
    + '#svc .svc-nome{font-size:18px;font-weight:800}'
    + '#svc .svc-est{font-size:13.5px;font-weight:600;color:#cbd5e1;margin-top:2px;font-variant-numeric:tabular-nums}'
    + '#svc .svc-min{margin-left:auto;width:42px;height:42px;border-radius:50%;border:0;background:rgba(255,255,255,.14);color:#fff;font-size:18px;cursor:pointer;display:flex;align-items:center;justify-content:center}'
    + '#svc .svc-centro{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;z-index:1;text-align:center;padding:24px}'
    + '#svc.ligado .svc-centro{display:none}'
    + '#svc .svc-av{width:116px;height:116px;border-radius:50%;background:#fff;display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 10px rgba(34,197,94,.14),0 0 0 22px rgba(34,197,94,.07)}'
    + '#svc.toca .svc-av,#svc.chama .svc-av{animation:svcPulso 1.6s ease-in-out infinite}'
    + '#svc .svc-av img{width:92px;height:92px;object-fit:contain}'
    + '#svc .svc-ct{font-size:24px;font-weight:800} #svc .svc-cs{font-size:15px;color:#cbd5e1;font-weight:600}'
    + '#svc .svc-barra{display:flex;justify-content:center;align-items:center;gap:18px;padding:18px 16px calc(env(safe-area-inset-bottom) + 22px);background:#0b1220}'
    + '#svc .svc-bt{width:62px;height:62px;border-radius:50%;border:0;background:rgba(255,255,255,.14);color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:3px;font:inherit}'
    + '#svc .svc-bt svg{width:26px;height:26px;fill:currentColor}'
    + '#svc .svc-bt small{display:none}'
    + '#svc .svc-bt.off{background:#fff;color:#0f172a}'
    + '#svc .svc-bt.desl{background:#dc2626;width:70px;height:70px}'
    + '#svc .svc-bt.desl svg{transform:rotate(135deg)}'
    + '#svc .svc-bt.atender{background:#16a34a;width:74px;height:74px;animation:svcBat 1.2s ease-in-out infinite}'
    + '#svc .svc-rot{display:flex;flex-direction:column;align-items:center;gap:6px;font-size:12.5px;font-weight:700;color:#cbd5e1}'
    + '#svc .svc-sinal{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);z-index:3;background:rgba(2,6,23,.7);padding:7px 14px;border-radius:999px;font-size:13px;font-weight:700;display:none}'
    + '#svc.religa .svc-sinal{display:block}'
    // minimizado: janela pequena que se pode arrastar (continua a trabalhar)
    + '#svc.mini{inset:auto;right:14px;bottom:84px;width:min(46vw,240px);height:auto;border-radius:18px;overflow:hidden;box-shadow:0 18px 40px rgba(0,0,0,.45);cursor:grab;touch-action:none}'
    + '#svc.mini .svc-palco{flex:none;aspect-ratio:3/4}'
    + '#svc.mini .svc-info,#svc.mini .svc-centro .svc-cs,#svc.mini #svc-loc,#svc.mini .svc-rot small{display:none}'
    + '#svc.mini .svc-av{width:64px;height:64px;box-shadow:none} #svc.mini .svc-av img{width:50px;height:50px} #svc.mini .svc-ct{font-size:14px}'
    + '#svc.mini .svc-barra{padding:8px;gap:10px} #svc.mini .svc-bt{width:40px;height:40px} #svc.mini .svc-bt svg{width:18px;height:18px} #svc.mini .svc-bt.desl{width:44px;height:44px}'
    + '#svc.mini .svc-maxi{display:flex} #svc .svc-maxi{display:none;position:absolute;top:8px;right:8px;z-index:4;width:32px;height:32px;border-radius:50%;border:0;background:rgba(2,6,23,.6);color:#fff;cursor:pointer;align-items:center;justify-content:center;font-size:15px}'
    // Loja: janela pequena desde o toque até ao fim (no canto de baixo à esquerda; arrasta-se para qualquer lado)
    + '#svc.mini.compacto{right:auto;left:14px;bottom:14px;width:min(70vw,260px)}'
    + '#svc.mini:not(.ligado) .svc-palco{aspect-ratio:auto;height:150px}'
    + '#svc.mini.ligado .svc-palco{aspect-ratio:4/3}'
    + '#svc.mini .svc-centro{gap:8px;padding:12px}'
    + '#svc.mini.toca{box-shadow:0 0 0 3px #22c55e,0 18px 40px rgba(0,0,0,.45);animation:svcAlerta 1.4s ease-in-out infinite}'
    + '#svc.mini .svc-bt.atender{width:46px;height:46px} #svc.mini .svc-bt.atender svg{width:20px;height:20px}'
    + '#svc.mini .svc-ct{font-size:14px;line-height:1.25}'
    + '@keyframes svcAlerta{0%,100%{box-shadow:0 0 0 3px #22c55e,0 18px 40px rgba(0,0,0,.45)}50%{box-shadow:0 0 0 7px rgba(34,197,94,.45),0 18px 40px rgba(0,0,0,.45)}}'
    + '@keyframes svcPulso{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}'
    + '@keyframes svcBat{0%,100%{transform:scale(1)}50%{transform:scale(1.08)}}'
    // partilha de ecrã, som, mensagens de rede
    + '#svc.a-partilhar #svc-loc{transform:none;object-fit:contain;aspect-ratio:16/10;width:min(34vw,240px);background:#0b1220}'
    + '#svc .svc-tag{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 74px);transform:translateX(-50%);z-index:4;background:rgba(2,6,23,.78);padding:7px 14px;border-radius:999px;font-size:13px;font-weight:700;white-space:nowrap;display:none}'
    + '#svc.ecra-remoto .svc-tag.t-ecra,#svc.a-partilhar .svc-tag.t-part{display:block}'
    + '#svc.mini .svc-tag{top:6px;font-size:11px;padding:4px 10px}'
    + '#svc .svc-som{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:5;border:0;border-radius:999px;padding:12px 18px;font:inherit;font-size:14px;font-weight:800;color:#0f172a;background:#fff;box-shadow:0 10px 26px rgba(0,0,0,.4);cursor:pointer}'
    + '#svc .svc-bt.part{background:#2563eb}'
    + '#svc .svc-cs.aviso{color:#fde68a;max-width:420px;line-height:1.45}'
    + '#svc.mini .svc-barra{gap:6px;flex-wrap:wrap} #svc.mini .svc-bt{width:36px;height:36px}'
    + 'html.escuro #svc,html.escuro .svc-card{filter:invert(1) hue-rotate(180deg)} html.escuro #svc video{filter:none}';
  function estilo() { if (document.getElementById('svc-css')) return; var s = document.createElement('style'); s.id = 'svc-css'; s.textContent = CSS; (document.head || document.documentElement).appendChild(s); }

  var IC = {
    cam: '<svg viewBox="0 0 24 24"><path d="M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11l-4 4z"/></svg>',
    camOff: '<svg viewBox="0 0 24 24"><path d="M21 6.5l-4 4V7a1 1 0 0 0-1-1H9.8L21 17.2V6.5zM3.3 2 2 3.3 4.7 6H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12c.2 0 .4-.1.6-.2l3.1 3.2 1.3-1.3L3.3 2z"/></svg>',
    mic: '<svg viewBox="0 0 24 24"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-3.1a7 7 0 0 0 6-6.9h-2z"/></svg>',
    micOff: '<svg viewBox="0 0 24 24"><path d="M19 11h-2c0 .9-.2 1.7-.6 2.4l1.5 1.5c.7-1.1 1.1-2.5 1.1-3.9zm-4 .2V5a3 3 0 0 0-5.9-.7L15 10.2zM4.3 3 3 4.3l6 6V11a3 3 0 0 0 4.5 2.6l1.6 1.6A5 5 0 0 1 7 11H5a7 7 0 0 0 6 6.9V21h2v-3.1c.9-.1 1.8-.4 2.6-.9l4.1 4.1 1.3-1.3L4.3 3z"/></svg>',
    tel: '<svg viewBox="0 0 24 24"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.2c1.1.4 2.3.6 3.6.6a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.3.2 2.5.6 3.6a1 1 0 0 1-.3 1l-2.2 2.2z"/></svg>',
    alto: '<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>',
    altoOff: '<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.6 3 2.7-2.7-1.4-1.4-2.7 2.7-2.7-2.7-1.4 1.4 2.7 2.7-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4-2.7-2.7z"/></svg>',
    ecra: '<svg viewBox="0 0 24 24"><path d="M20 3H4a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h6v2H8v2h8v-2h-2v-2h6a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm0 13H4V5h16v11zm-8-9-4 4h3v3h2v-3h3l-4-4z"/></svg>',
    ecraOff: '<svg viewBox="0 0 24 24"><path d="M20 3H4a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h6v2H8v2h8v-2h-2v-2h6a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm0 13H4V5h16v11zM9 8h6v6H9z"/></svg>',
    virar: '<svg viewBox="0 0 24 24"><path d="M20 5h-3.2L15 3H9L7.2 5H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm-8 13a5 5 0 0 1-4.9-4H5l2.7-2.7L10.4 14H8.2a3.9 3.9 0 0 0 6.5 1.8l.8.8A5 5 0 0 1 12 18zm4.3-4.3L13.6 11h2.2a3.9 3.9 0 0 0-6.5-1.8l-.8-.8A5 5 0 0 1 16.9 11H19l-2.7 2.7z"/></svg>'
  };

  // ---------- som (toque e sinal de chamada), sem ficheiros ----------
  var som = { ctx: null, t: null };
  function tocar(tipo) {
    pararSom();
    try {
      var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      som.ctx = som.ctx || new AC(); if (som.ctx.state === 'suspended') som.ctx.resume();
      var bip = function () {
        var c = som.ctx, ag = c.currentTime, freqs = tipo === 'toque' ? [[880, 0], [660, 0.22], [880, 0.44], [660, 0.66]] : [[425, 0]];
        freqs.forEach(function (f) {
          var o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.value = f[0];
          var dur = tipo === 'toque' ? 0.2 : 1.0;
          g.gain.setValueAtTime(0, ag + f[1]); g.gain.linearRampToValueAtTime(tipo === 'toque' ? 0.22 : 0.08, ag + f[1] + 0.02);
          g.gain.setValueAtTime(tipo === 'toque' ? 0.22 : 0.08, ag + f[1] + dur - 0.04); g.gain.linearRampToValueAtTime(0, ag + f[1] + dur);
          o.connect(g); g.connect(c.destination); o.start(ag + f[1]); o.stop(ag + f[1] + dur + 0.02);
        });
        if (tipo === 'toque') { try { if (navigator.vibrate) navigator.vibrate([400, 200, 400]); } catch (e) {} }
      };
      bip(); som.t = setInterval(bip, tipo === 'toque' ? 2200 : 4000);
    } catch (e) {}
  }
  function pararSom() { if (som.t) { clearInterval(som.t); som.t = null; } try { if (navigator.vibrate) navigator.vibrate(0); } catch (e) {} }

  // ---------- canal (só sinais: broadcast + presence) ----------
  function ligarCanal() {
    var c = cliente(); if (!c || !c.channel || !cfg || !cfg.lojaId) return Promise.resolve();
    desligarCanal();
    return sha('spap-vc|' + cfg.lojaId + '|' + (cfg.userId || '')).then(function (h) {
      topico = 'spap-vc-' + h;
      canal = c.channel(topico, { config: { broadcast: { self: false, ack: false }, presence: { key: meuId } } });
      canal.on('broadcast', { event: 'vc' }, function (m) { try { receber(m && m.payload); } catch (e) {} });
      canal.on('presence', { event: 'sync' }, function () {
        var st = {}; try { st = canal.presenceState() || {}; } catch (e) {}
        presentes = {};
        Object.keys(st).forEach(function (k) { var m = (st[k] || [])[0]; if (m && k !== meuId) presentes[k] = m; });
        pintarCartoes();
      });
      canal.subscribe(function (s) {
        if (s === 'SUBSCRIBED') { try { canal.track({ papel: cfg.papel, nome: cfg.nome || '', loja: cfg.nomeLoja || '', desde: Date.now() }); } catch (e) {} }
        pintarCartoes();
      });
    });
  }
  function desligarCanal() { var c = cliente(); if (canal) { try { canal.untrack(); } catch (e) {} try { c && c.removeChannel(canal); } catch (e) {} canal = null; } presentes = {}; }
  function enviar(msg) { if (!canal) return; msg.de = meuId; msg.papelDe = cfg.papel; try { canal.send({ type: 'broadcast', event: 'vc', payload: msg }); } catch (e) {} }
  function outrosOnline() { var n = 0, p = outroPapel(); Object.keys(presentes).forEach(function (k) { if (presentes[k].papel === p) n++; }); return n; }

  // ---------- cartões ----------
  function pintarCartoes() {
    cartoes = cartoes.filter(function (el) { return el && el.isConnected; });
    var n = outrosOnline(), on = n > 0, ocupado = !!ch;
    ouvintes.forEach(function (fn) { try { fn({ on: on, n: n, ocupado: ocupado, suporta: suporta() }); } catch (e) {} });
    cartoes.forEach(function (el) {
      el.classList.toggle('on', on);
      var s = el.querySelector('.svc-s span'), b = el.querySelector('.svc-b');
      if (s) s.textContent = ocupado ? 'Chamada em curso' : (on ? (cfg.papel === 'monitor' ? (n === 1 ? 'Loja online · 1 balcão' : 'Loja online · ' + n + ' balcões') : 'Monitor online') : (nomeOutro() + ' offline'));
      if (b) { b.disabled = !on || ocupado || !suporta(); b.title = !suporta() ? 'Este aparelho não suporta videochamadas' : ''; }
    });
  }
  function cartao(el) {
    if (!el) return; estilo();
    el.classList.add('svc-card'); el.setAttribute('role', 'group');
    el.innerHTML = '<div class="svc-ic">' + IC.cam + '</div>'
      + '<div class="svc-tx"><div class="svc-t">Videochamada ' + (cfg && cfg.papel === 'monitor' ? 'com a Loja' : 'com o Monitor') + '</div><div class="svc-s"><i></i><span>A verificar…</span></div></div>'
      + '<button type="button" class="svc-b" disabled>' + IC.cam + '<span>Ligar</span></button>';
    el.querySelector('.svc-b').addEventListener('click', function (e) { e.stopPropagation(); ligar(); });
    if (cartoes.indexOf(el) < 0) cartoes.push(el);
    pintarCartoes();
  }

  // ---------- ecrã da chamada ----------
  function ecra() {
    estilo();
    var d = document.getElementById('svc'); if (d) return d;
    d = document.createElement('div'); d.id = 'svc'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Videochamada');
    d.innerHTML = '<div class="svc-palco"><video id="svc-rem" autoplay playsinline></video><video id="svc-loc" autoplay playsinline muted></video>'
      + '<div class="svc-info"><img src="ssteam-logo.png" alt=""><div><div class="svc-nome"></div><div class="svc-est"></div></div><button type="button" class="svc-min" title="Minimizar" aria-label="Minimizar">▾</button></div>'
      + '<div class="svc-centro"><div class="svc-av"><img src="ssteam-logo.png" alt=""></div><div class="svc-ct"></div><div class="svc-cs"></div></div>'
      + '<div class="svc-sinal">A religar…</div><button type="button" class="svc-maxi" title="Abrir" aria-label="Abrir">⤢</button>'
      + '<div class="svc-tag t-ecra">🖥 A ver o ecrã partilhado</div><div class="svc-tag t-part">🖥 A partilhar o seu ecrã</div></div>'
      + '<div class="svc-barra"></div>';
    if (cfg && cfg.compacto) d.classList.add('mini', 'compacto');
    document.body.appendChild(d);
    d.querySelector('.svc-min').onclick = function () { d.classList.add('mini'); };
    d.querySelector('.svc-maxi').onclick = function (e) { e.stopPropagation(); d.classList.remove('mini'); d.style.left = d.style.top = ''; d.style.right = ''; d.style.bottom = ''; };
    arrastavel(d);
    return d;
  }
  function arrastavel(d) {
    var o = null;
    d.addEventListener('pointerdown', function (e) { if (!d.classList.contains('mini') || e.target.closest('button')) return; var r = d.getBoundingClientRect(); o = { x: e.clientX - r.left, y: e.clientY - r.top }; try { d.setPointerCapture(e.pointerId); } catch (er) {} });
    d.addEventListener('pointermove', function (e) { if (!o) return; d.style.right = 'auto'; d.style.bottom = 'auto'; d.style.left = Math.max(4, Math.min(innerWidth - d.offsetWidth - 4, e.clientX - o.x)) + 'px'; d.style.top = Math.max(4, Math.min(innerHeight - d.offsetHeight - 4, e.clientY - o.y)) + 'px'; });
    d.addEventListener('pointerup', function () { o = null; });
  }
  function botao(cls, ic, rot, fn) { return '<div class="svc-rot"><button type="button" class="svc-bt ' + cls + '" data-a="' + fn + '" aria-label="' + esc(rot) + '">' + ic + '</button><small>' + esc(rot) + '</small></div>'; }
  function barra(tipo) {
    var d = ecra(), b = d.querySelector('.svc-barra');
    if (tipo === 'toca') b.innerHTML = botao('desl', IC.tel, 'Recusar', 'recusar') + botao('atender', IC.tel, 'Atender', 'atender');
    else if (tipo === 'chama') b.innerHTML = botao('desl', IC.tel, 'Cancelar', 'desligar');
    else {
      var alto = !ch || ch.alto !== false, part = !!(ch && ch.ecra);
      b.innerHTML = botao('', IC.mic, 'Microfone', 'mic') + botao('', IC.cam, 'Câmara', 'cam') + (multiCam ? botao('', IC.virar, 'Virar', 'virar') : '')
        + botao(alto ? '' : 'off', alto ? IC.alto : IC.altoOff, 'Altifalante', 'alto')
        + (podeEcra() ? botao(part ? 'part' : '', part ? IC.ecraOff : IC.ecra, part ? 'Parar ecrã' : 'Partilhar ecrã', 'ecra') : '')
        + botao('desl', IC.tel, 'Desligar', 'desligar');
      // os botões de microfone/câmara mantêm o estado ao redesenhar a barra
      if (ch && ch.local) {
        var at = ch.local.getAudioTracks()[0], vt = ch.local.getVideoTracks()[0];
        var bm = b.querySelector('[data-a="mic"]'); if (bm && at && !at.enabled) { bm.classList.add('off'); bm.innerHTML = IC.micOff; }
        var bc = b.querySelector('[data-a="cam"]'); if (bc && vt && !vt.enabled) { bc.classList.add('off'); bc.innerHTML = IC.camOff; }
      }
    }
    b.querySelectorAll('[data-a]').forEach(function (x) { x.onclick = function (e) { e.stopPropagation(); acao(x.getAttribute('data-a'), x); }; });
    b.querySelectorAll('.svc-rot').forEach(function (r) { r.querySelector('small').style.display = 'block'; });
  }
  function textos(t, s, cl) {
    var d = ecra();
    d.querySelector('.svc-nome').textContent = ch ? ch.nomeOutro : nomeOutro();
    d.querySelector('.svc-est').textContent = cl === 'aviso' ? '' : (s || '');
    d.querySelector('.svc-ct').textContent = t || '';
    var cs = d.querySelector('.svc-cs'); cs.textContent = s || ''; cs.classList.toggle('aviso', cl === 'aviso');
    d.classList.remove('toca', 'chama', 'ligado'); if (cl && cl !== 'aviso') d.classList.add(cl);
  }
  function fecharEcra(msg, sub) {
    var d = document.getElementById('svc'); if (!d) return;
    if (!msg) { d.remove(); return; }
    textos(msg, sub || '', sub ? 'aviso' : ''); d.querySelector('.svc-barra').innerHTML = '';
    setTimeout(function () { var x = document.getElementById('svc'); if (x && !ch) x.remove(); }, sub ? 7000 : 1800);
  }

  function acao(a, el) {
    if (a === 'atender') return atender();
    if (a === 'recusar') return recusar();
    if (a === 'desligar') return desligar(true);
    if (!ch || !ch.local) return;
    if (a === 'mic') { var at = ch.local.getAudioTracks()[0]; if (at) { at.enabled = !at.enabled; el.classList.toggle('off', !at.enabled); el.innerHTML = at.enabled ? IC.mic : IC.micOff; } }
    if (a === 'cam') { var vt = ch.local.getVideoTracks()[0]; if (vt) { vt.enabled = !vt.enabled; el.classList.toggle('off', !vt.enabled); el.innerHTML = vt.enabled ? IC.cam : IC.camOff; ecra().classList.toggle('sem-cam', !vt.enabled); } }
    if (a === 'virar') virarCamara();
    if (a === 'alto') { ch.alto = ch.alto === false; aplicarAlto(); barra('ligado'); }
    if (a === 'ecra') { if (ch.ecra) pararEcra(); else partilharEcra(); }
  }

  // ---------- altifalante ----------
  // Android: som pelo altifalante (alto) ou pelo auscultador (ao ouvido). Computador: liga/desliga o som da outra pessoa.
  function aplicarAlto() {
    if (!ch) return;
    var alto = ch.alto !== false;
    try { if (window.SPAPNative && SPAPNative.altifalante) { SPAPNative.altifalante(alto); return; } } catch (e) {}
    var v = document.getElementById('svc-rem'); if (v) { v.muted = !alto; if (alto) tocarRemoto(v); }
  }

  // ---------- partilhar o ecrã (Loja, no computador) ----------
  function podeEcra() {
    return !!(cfg && cfg.papel === 'loja' && navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia && !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent));
  }
  function senderVideo() {
    if (!ch || !ch.pc || !ch.pc.getTransceivers) return null;
    var l = ch.pc.getTransceivers().filter(function (t) { return t.mid != null && t.receiver && t.receiver.track && t.receiver.track.kind === 'video' && !t.stopped; });
    return l[0] ? l[0].sender : null;
  }
  function partilharEcra() {
    if (!ch || ch.estado !== 'ligado' || !podeEcra()) return;
    navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 12, max: 15 }, width: { max: 1920 }, height: { max: 1080 } }, audio: false }).then(function (s) {
      var tr = s.getVideoTracks()[0], snd = senderVideo();
      if (!ch || !tr || !snd) { s.getTracks().forEach(function (t) { t.stop(); }); if (ch) aviso('Não foi possível partilhar o ecrã nesta chamada.', true); return; }
      try { tr.contentHint = 'detail'; } catch (e) {}
      return snd.replaceTrack(tr).then(function () {
        ch.ecra = s; tr.onended = pararEcra;
        var v = document.getElementById('svc-loc'); if (v) { v.srcObject = s; tocarVideo(v); }
        var d = ecra(); d.classList.add('a-partilhar', 'com-loc'); d.classList.remove('sem-cam');
        enviar({ t: 'ecra', cid: ch.cid, para: ch.outro, on: true });
        barra('ligado'); aviso('🖥 A partilhar o ecrã com o ' + (ch.nomeOutro || 'Monitor'));
      });
    }).catch(function (e) { if (e && e.name !== 'NotAllowedError' && e.name !== 'AbortError') aviso('Não foi possível partilhar o ecrã.', true); });
  }
  function pararEcra() {
    if (!ch || !ch.ecra) return;
    var s = ch.ecra; ch.ecra = null;
    try { s.getTracks().forEach(function (t) { t.onended = null; t.stop(); }); } catch (e) {}
    var cam = ch.local && ch.local.getVideoTracks()[0], snd = senderVideo();
    if (snd) snd.replaceTrack(cam || null).catch(function () {});
    var d = ecra(); d.classList.remove('a-partilhar');
    var v = document.getElementById('svc-loc'); if (v) { v.srcObject = ch.local || null; d.classList.toggle('sem-cam', !cam || !cam.enabled); }
    enviar({ t: 'ecra', cid: ch.cid, para: ch.outro, on: false });
    barra('ligado');
  }

  // ---------- vídeo da outra pessoa: toca sempre ----------
  // Se o aparelho bloquear o som automático, o vídeo começa sem som e aparece «Toque para ouvir».
  function tocarRemoto(v) {
    try {
      var pr = v.play();
      if (pr && pr.catch) pr.catch(function (er) {
        // só quando o aparelho bloqueia o som automático (não quando a chamada acabou ou o vídeo mudou)
        if (!ch || !er || er.name !== 'NotAllowedError' || v.srcObject == null) return;
        v.muted = true; try { v.play().catch(function () {}); } catch (e) {}
        var d = ecra(); if (d.querySelector('.svc-som')) return;
        var b = document.createElement('button'); b.type = 'button'; b.className = 'svc-som'; b.textContent = '🔊 Toque para ouvir';
        b.onclick = function (e) { e.stopPropagation(); v.muted = !(ch && ch.alto === false) ? false : true; try { v.play(); } catch (x) {} b.remove(); };
        d.querySelector('.svc-palco').appendChild(b);
      });
    } catch (e) {}
  }

  // ---------- media ----------
  var multiCam = false;
  function obterMedia(frente) {
    var v = { facingMode: frente === false ? 'environment' : 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } };
    var a = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    return navigator.mediaDevices.getUserMedia({ video: v, audio: a }).catch(function () {
      return navigator.mediaDevices.getUserMedia({ video: false, audio: a }).then(function (s) { aviso('📷 Câmara indisponível: a chamada segue só com voz.'); return s; });
    }).then(function (s) {
      try { navigator.mediaDevices.enumerateDevices().then(function (l) { multiCam = l.filter(function (x) { return x.kind === 'videoinput'; }).length > 1; if (ch && ch.estado === 'ligado') barra('ligado'); }); } catch (e) {}
      return s;
    });
  }
  function tocarVideo(v) { try { var pr = v.play(); if (pr && pr.catch) pr.catch(function () {}); } catch (e) {} }
  function mostrarLocal() { var v = document.getElementById('svc-loc'); if (v && ch && ch.local) { v.srcObject = ch.local; ecra().classList.add('com-loc'); ecra().classList.toggle('sem-cam', !ch.local.getVideoTracks().length); tocarVideo(v); } }
  function virarCamara() {
    if (!ch || !ch.local) return;
    ch.frente = !ch.frente;
    navigator.mediaDevices.getUserMedia({ video: { facingMode: ch.frente ? 'user' : 'environment', width: { ideal: 640 }, height: { ideal: 480 } } }).then(function (s) {
      var nova = s.getVideoTracks()[0], velha = ch.local.getVideoTracks()[0];
      var snd = ch.pc && ch.pc.getSenders().filter(function (x) { return x.track && x.track.kind === 'video'; })[0];
      if (snd) snd.replaceTrack(nova);
      if (velha) { ch.local.removeTrack(velha); velha.stop(); }
      ch.local.addTrack(nova); mostrarLocal();
      ecra().classList.toggle('cam-tras', !ch.frente);
    }).catch(function () { ch.frente = !ch.frente; aviso('Não foi possível trocar de câmara.', true); });
  }
  // Servidor de retransmissão (TURN), definido pelo Super Admin no Painel (config_global «video_turn»).
  // Sem ele, aparelhos em dados móveis (4G) muitas vezes não conseguem ligar o vídeo directamente.
  // Aceita: chave da Metered/Open Relay ({"apiKey":"…","app":"…"}), um endereço https que devolve a lista,
  // ou a lista de servidores em JSON ([{"urls":"turn:…","username":"…","credential":"…"}]).
  var iceQuando = 0;
  function lerTurn(v) {
    try {
      if (typeof v === 'string') { var t = v.trim(); if (!t) return Promise.resolve([]); v = /^https?:\/\//i.test(t) ? { url: t } : JSON.parse(t); }
    } catch (e) { return Promise.resolve([]); }
    if (Array.isArray(v)) return Promise.resolve(v.filter(function (x) { return x && x.urls; }));
    if (v && v.iceServers) return Promise.resolve(v.iceServers);
    if (v && (v.url || v.apiKey)) {
      var url = v.url || ('https://' + (v.app || 'openrelayproject') + '.metered.live/api/v1/turn/credentials?apiKey=' + encodeURIComponent(v.apiKey));
      return fetch(url, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : []; })
        .then(function (l) { return Array.isArray(l) ? l : ((l && l.iceServers) || []); }).catch(function () { return []; });
    }
    return Promise.resolve([]);
  }
  function servidoresIce() {
    if (iceExtra && iceExtra.length && Date.now() - iceQuando < 10 * 60 * 1000) return Promise.resolve(ICE_PADRAO.concat(iceExtra));
    var c = cliente(); if (!c) return Promise.resolve(ICE_PADRAO);
    return Promise.resolve(c.from('config_global').select('valor').eq('chave', 'video_turn').maybeSingle())
      .then(function (r) { return lerTurn(r && r.data && r.data.valor); })
      .then(function (l) { iceExtra = l || []; iceQuando = Date.now(); return ICE_PADRAO.concat(iceExtra); }, function () { return ICE_PADRAO; });
  }
  // Painel Admin: confirma que o servidor de retransmissão responde (procura caminhos «relay»)
  function testarTurn(valor) {
    return lerTurn(valor).then(function (l) {
      if (!l.length) return { ok: false, servidores: 0, relay: 0, msg: 'Não foi possível obter servidores (chave ou endereço errado?)' };
      return new Promise(function (ok) {
        var pc, relay = 0, fim = false;
        function acabar() { if (fim) return; fim = true; try { pc.close(); } catch (e) {} ok({ ok: relay > 0, servidores: l.length, relay: relay, msg: relay > 0 ? 'Servidor de vídeo a funcionar' : 'Os servidores não responderam (credenciais erradas ou rede bloqueada)' }); }
        try {
          pc = new RTCPeerConnection({ iceServers: l, iceTransportPolicy: 'relay' });
          pc.createDataChannel('t');
          pc.onicecandidate = function (e) { if (!e.candidate) return acabar(); if (/ typ relay/.test(e.candidate.candidate || '')) { relay++; if (relay >= 1) setTimeout(acabar, 400); } };
          pc.createOffer().then(function (o) { return pc.setLocalDescription(o); }).catch(acabar);
          setTimeout(acabar, 9000);
        } catch (e) { acabar(); }
      });
    });
  }
  function criarPc() {
    return servidoresIce().then(function (ice) {
      var pc = new RTCPeerConnection({ iceServers: ice, bundlePolicy: 'max-bundle' });
      ch.pc = pc; ch.iceFila = [];
      if (ch.local) ch.local.getTracks().forEach(function (t) { pc.addTrack(t, ch.local); });
      // quem liga sem câmara reserva já o canal de vídeo (para receber vídeo e poder partilhar o ecrã depois)
      if (ch.souQuemLiga && (!ch.local || !ch.local.getVideoTracks().length)) { try { pc.addTransceiver('video', { direction: 'sendrecv' }); } catch (e) {} }
      ch.cands = [];
      pc.onicecandidate = function (e) {
        if (!ch || ch.pc !== pc) return;
        if (e.candidate) {
          var c = e.candidate.toJSON ? e.candidate.toJSON() : e.candidate;
          if (/ typ relay/.test(c.candidate || '')) ch.relayLocal = true;
          ch.cands.push(c);
          enviar({ t: 'ice', cid: ch.cid, para: ch.outro, c: c });
        } else if (ch.cands.length) {
          // recolha terminada: manda tudo de uma vez (cobre mensagens que se tenham perdido pelo caminho)
          enviar({ t: 'cands', cid: ch.cid, para: ch.outro, l: ch.cands.slice(0, 40) });
        }
      };
      pc.ontrack = function (e) {
        var v = document.getElementById('svc-rem'); if (!v) return;
        var st = (e.streams && e.streams[0]) || new MediaStream([e.track]);
        if (v.srcObject !== st) { v.srcObject = st; tocarRemoto(v); }
      };
      pc.onconnectionstatechange = function () { estadoLigacao(pc.connectionState); };
      pc.oniceconnectionstatechange = function () { if (!pc.connectionState) estadoLigacao({ connected: 'connected', completed: 'connected', failed: 'failed', disconnected: 'disconnected' }[pc.iceConnectionState] || ''); };
      return pc;
    });
  }
  function estadoLigacao(s) {
    if (!ch) return;
    var d = ecra();
    if (s === 'connected') {
      d.classList.remove('religa'); clearTimeout(ch.tReliga);
      if (ch.estado !== 'ligado') {
        ch.estado = 'ligado'; ch.inicio = Date.now(); ch.jaLigou = true; limparRepeticoes();
        if (ch.alto == null) ch.alto = true;
        textos('', '00:00', 'ligado'); barra('ligado'); pararSom(); relogio(); pintarCartoes(); aplicarAlto();
      }
    } else if (s === 'disconnected') {
      d.classList.add('religa'); clearTimeout(ch.tReliga);
      ch.tReliga = setTimeout(function () { if (ch && ch.pc && ch.pc.connectionState !== 'connected') tentarDeNovo(); }, 6000);
    } else if (s === 'failed') { tentarDeNovo(); }
  }
  function tentarDeNovo() {
    if (!ch || !ch.pc) return;
    ch.tentativas = (ch.tentativas || 0) + 1;
    if (ch.tentativas > 2) { var nunca = !ch.jaLigou, relay = ch.relayLocal; enviar({ t: 'desligar', cid: ch && ch.cid }); if (nunca) semCaminho(relay); else terminar('Ligação perdida'); return; }
    ecra().classList.add('religa');
    if (ch.souQuemLiga) { try { ch.pc.restartIce && ch.pc.restartIce(); } catch (e) {} oferta(true); }
  }
  function enviarSdp() { if (ch && ch.pc && ch.pc.localDescription) enviar({ t: 'sdp', cid: ch.cid, para: ch.outro, sdp: { type: ch.pc.localDescription.type, sdp: ch.pc.localDescription.sdp } }); }
  function oferta(reinicio) {
    return ch.pc.createOffer(reinicio ? { iceRestart: true } : {}).then(function (o) { return ch.pc.setLocalDescription(o); }).then(function () {
      enviarSdp();
      // sem resposta em 5 s: volta a mandar a oferta (até 4 vezes) — mensagens podem perder-se
      var n = 0; clearInterval(ch.tOferta);
      ch.tOferta = setInterval(function () {
        if (!ch || !ch.pc || ch.pc.remoteDescription && ch.pc.remoteDescription.type || ++n > 4) { if (ch) clearInterval(ch.tOferta); return; }
        enviarSdp();
      }, 5000);
    });
  }
  // A ligar o vídeo: mostra o progresso e, se a rede não deixar, explica porquê (nunca fica parado sem dizer nada)
  var MSG_REDE = 'A rede de um dos aparelhos não deixa ligar o vídeo directamente (comum em dados móveis). Use Wi-Fi nos dois aparelhos ou peça ao administrador para activar o «Servidor de vídeo» no Painel Admin.';
  function vigiarLigacao() {
    if (!ch) return;
    clearTimeout(ch.tDiag1); clearTimeout(ch.tDiag2);
    ch.tDiag1 = setTimeout(function () { if (ch && ch.estado !== 'ligado') textos('A ligar o vídeo…', 'A procurar o melhor caminho pela rede…', 'chama'); }, 9000);
    ch.tDiag2 = setTimeout(function () {
      if (!ch || ch.estado === 'ligado') return;
      enviar({ t: 'desligar', cid: ch.cid, para: ch.outro, motivo: 'rede' });
      semCaminho(ch.relayLocal);
    }, 40000);
  }
  function semCaminho(temRelay) {
    var msg = temRelay ? 'A ligação de vídeo falhou. Tente de novo dentro de instantes.' : MSG_REDE;
    terminar('Não foi possível ligar o vídeo', msg);
    aviso('📹 Não foi possível ligar o vídeo. ' + (temRelay ? '' : 'Use Wi-Fi nos dois aparelhos ou active o «Servidor de vídeo» no Painel Admin.'), true);
  }
  function limparRepeticoes() { if (!ch) return; clearInterval(ch.tRepete); clearInterval(ch.tAceita); clearInterval(ch.tOferta); clearTimeout(ch.tDiag1); clearTimeout(ch.tDiag2); }
  function relogio() {
    clearInterval(ch && ch.tRel);
    if (!ch) return;
    ch.tRel = setInterval(function () {
      if (!ch || !ch.inicio) return;
      var s = Math.floor((Date.now() - ch.inicio) / 1000), m = Math.floor(s / 60);
      var t = (m < 10 ? '0' : '') + m + ':' + ((s % 60) < 10 ? '0' : '') + (s % 60);
      var e = document.querySelector('#svc .svc-est'); if (e) e.textContent = t;
    }, 1000);
  }

  // ---------- ligar / atender ----------
  function ligar() {
    if (!suporta()) { aviso('Este aparelho não suporta videochamadas.', true); return; }
    if (ch || aLigar) return;
    if (!outrosOnline()) { aviso(nomeOutro() + ' não está online agora.', true); return; }
    aLigar = true;
    ch = { cid: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), souQuemLiga: true, estado: 'a-chamar', nomeOutro: nomeOutro(), frente: true };
    textos('A chamar…', nomeOutro(), 'chama'); barra('chama'); pintarCartoes();
    obterMedia(true).then(function (s) {
      aLigar = false;
      if (!ch) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
      ch.local = s; mostrarLocal();
      var msgLigar = { t: 'ligar', cid: ch.cid, para: outroPapel(), nome: cfg.nome || (cfg.papel === 'monitor' ? 'Monitor' : 'Loja'), loja: cfg.nomeLoja || '' };
      enviar(msgLigar);
      // repete o toque de 4 em 4 s enquanto ninguém atende (cobre mensagens perdidas e quem abre a app a meio)
      ch.tRepete = setInterval(function () { if (ch && ch.estado === 'a-chamar') enviar(Object.assign({}, msgLigar)); else if (ch) clearInterval(ch.tRepete); }, 4000);
      tocar('chamar');
      ch.tToque = setTimeout(function () { if (ch && ch.estado === 'a-chamar') { enviar({ t: 'cancelar', cid: ch.cid }); terminar('Não atendeu'); } }, TOQUE_MAX);
    }).catch(function () { aLigar = false; terminar(); aviso('Permita o acesso à câmara e ao microfone para fazer videochamadas.', true); });
  }
  function receber(m) {
    if (!m || !cfg || m.de === meuId) return;
    if (m.t === 'ligar') {
      if (m.para !== cfg.papel || cidsFeitos[m.cid]) return;
      if (ch) { if (ch.cid !== m.cid) enviar({ t: 'ocupado', cid: m.cid, para: m.de }); return; }
      ch = { cid: m.cid, outro: m.de, souQuemLiga: false, estado: 'a-tocar', nomeOutro: m.papelDe === 'monitor' ? 'Monitor (dono)' : ('Loja' + (m.nome && m.nome !== 'Loja' ? ' · ' + m.nome : '')), frente: true };
      textos(m.papelDe === 'monitor' ? 'O dono está a ligar' : 'A Loja está a ligar', 'Videochamada', 'toca'); barra('toca'); tocar('toque'); pintarCartoes();
      try { if (document.hidden && window.SPAPNative && SPAPNative.notificar) SPAPNative.notificar('📹 Videochamada', (m.papelDe === 'monitor' ? 'O dono' : 'A Loja') + ' está a ligar…', 'spap-vc', true); } catch (e) {}
      ch.tToque = setTimeout(function () { if (ch && ch.estado === 'a-tocar' && ch.cid === m.cid) terminar('Chamada perdida'); }, TOQUE_MAX + 3000);
      return;
    }
    if (!ch || m.cid !== ch.cid) return;
    if (m.para && m.para !== meuId && m.para !== cfg.papel) return;
    switch (m.t) {
      case 'aceitar':
        if (!ch.souQuemLiga) return;
        // «aceitar» repetido do mesmo aparelho: a oferta pode ter-se perdido — manda outra vez
        if (ch.estado === 'a-ligar' && m.de === ch.outro) { if (ch.pc && ch.pc.localDescription && !(ch.pc.remoteDescription && ch.pc.remoteDescription.type)) enviarSdp(); return; }
        if (ch.estado !== 'a-chamar') return;
        clearTimeout(ch.tToque); clearInterval(ch.tRepete); pararSom();
        ch.outro = m.de; ch.estado = 'a-ligar'; ch.nomeOutro = m.nome ? (m.papelDe === 'monitor' ? 'Monitor (dono)' : 'Loja · ' + m.nome) : ch.nomeOutro;
        enviar({ t: 'atendida', cid: ch.cid, por: m.de });            // os outros balcões param de tocar
        textos('A ligar o vídeo…', '', 'chama'); vigiarLigacao();
        criarPc().then(function () { return oferta(false); }).catch(function () { terminar('Falha ao ligar'); });
        break;
      case 'atendida':
        if (!ch.souQuemLiga && m.por !== meuId && ch.estado === 'a-tocar') terminar('Atendida noutro aparelho');
        break;
      case 'recusar':
        if (ch.souQuemLiga && ch.estado === 'a-chamar') { ch.recusas = (ch.recusas || 0) + 1; if (ch.recusas >= outrosOnline()) { terminar('Chamada recusada'); } }
        break;
      case 'ocupado':
        if (ch.souQuemLiga && ch.estado === 'a-chamar') terminar('Ocupado noutra chamada');
        break;
      case 'cancelar':
        if (!ch.souQuemLiga) terminar('Chamada perdida');
        break;
      case 'sdp':
        if (m.sdp.type === 'offer') {
          if (ch.souQuemLiga) return;
          // a mesma oferta outra vez (a nossa resposta perdeu-se): só reenvia a resposta
          if (ch.ofertaSdp === m.sdp.sdp && ch.pc && ch.pc.localDescription && ch.pc.localDescription.type === 'answer') { enviarSdp(); return; }
          ch.ofertaSdp = m.sdp.sdp; clearInterval(ch.tAceita);
          var p = ch.pc ? Promise.resolve(ch.pc) : criarPc();
          p.then(function (pc) { return pc.setRemoteDescription(m.sdp); }).then(despejarIce).then(function () {
            // sem câmara deste lado: o canal de vídeo fica nos dois sentidos (para poder enviar ecrã/câmara depois)
            try { ch.pc.getTransceivers().forEach(function (t) { if (t.receiver && t.receiver.track && t.receiver.track.kind === 'video' && t.direction === 'recvonly') t.direction = 'sendrecv'; }); } catch (e) {}
            return ch.pc.createAnswer();
          })
            .then(function (a) { return ch.pc.setLocalDescription(a); })
            .then(function () { enviar({ t: 'sdp', cid: ch.cid, para: ch.outro, sdp: { type: ch.pc.localDescription.type, sdp: ch.pc.localDescription.sdp } }); })
            .catch(function () { terminar('Falha ao ligar'); });
        } else if (ch.pc) { ch.pc.setRemoteDescription(m.sdp).then(despejarIce).catch(function () {}); }
        break;
      case 'ice':
        if (ch.pc && ch.pc.remoteDescription && ch.pc.remoteDescription.type) ch.pc.addIceCandidate(m.c).catch(function () {});
        else (ch.iceFila = ch.iceFila || []).push(m.c);
        break;
      case 'cands':
        (m.l || []).forEach(function (c) {
          if (ch.pc && ch.pc.remoteDescription && ch.pc.remoteDescription.type) ch.pc.addIceCandidate(c).catch(function () {});
          else (ch.iceFila = ch.iceFila || []).push(c);
        });
        break;
      case 'ecra':
        ecra().classList.toggle('ecra-remoto', !!m.on);
        if (m.on) { var tg = ecra().querySelector('.t-ecra'); if (tg) tg.textContent = '🖥 A ver o ecrã ' + (m.papelDe === 'loja' ? 'da Loja' : 'partilhado'); }
        break;
      case 'desligar':
        if (m.motivo === 'rede' && ch.estado !== 'ligado') { semCaminho(ch.relayLocal); break; }
        terminar(ch.estado === 'ligado' ? 'Chamada terminada' : 'Chamada cancelada');
        break;
    }
  }
  function despejarIce() { if (!ch || !ch.pc) return; var f = ch.iceFila || []; ch.iceFila = []; return Promise.all(f.map(function (c) { return ch.pc.addIceCandidate(c).catch(function () {}); })); }
  function atender() {
    if (!ch || ch.estado !== 'a-tocar') return;
    pararSom(); clearTimeout(ch.tToque);
    ch.estado = 'a-ligar'; textos('A ligar o vídeo…', '', 'chama'); barra('chama');
    obterMedia(true).then(function (s) {
      if (!ch) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
      ch.local = s; mostrarLocal();
      return criarPc().then(function () {
        var msgAc = { t: 'aceitar', cid: ch.cid, para: ch.outro, nome: cfg.nome || '' };
        enviar(msgAc); vigiarLigacao();
        // até chegar a oferta de quem ligou, repete o «aceitar» de 3 em 3 s (no máximo 6 vezes)
        var n = 0; ch.tAceita = setInterval(function () { if (!ch || ch.ofertaSdp || ch.estado !== 'a-ligar' || ++n > 6) { if (ch) clearInterval(ch.tAceita); return; } enviar(Object.assign({}, msgAc)); }, 3000);
      });
    }).catch(function () { enviar({ t: 'recusar', cid: ch && ch.cid, para: ch && ch.outro }); terminar(); aviso('Permita o acesso à câmara e ao microfone para atender.', true); });
  }
  function recusar() { if (!ch) return; enviar({ t: 'recusar', cid: ch.cid, para: ch.outro }); terminar(); }
  function desligar(avisar) {
    if (!ch) return fecharEcra();
    if (avisar) enviar({ t: ch.estado === 'a-chamar' ? 'cancelar' : 'desligar', cid: ch.cid, para: ch.outro });
    terminar(ch.estado === 'ligado' ? 'Chamada terminada' : '');
  }
  function terminar(msg, sub) {
    pararSom();
    if (ch) {
      cidsFeitos[ch.cid] = Date.now();
      limparRepeticoes();
      clearTimeout(ch.tToque); clearTimeout(ch.tReliga); clearInterval(ch.tRel);
      try { if (ch.ecra) ch.ecra.getTracks().forEach(function (t) { t.onended = null; t.stop(); }); } catch (e) {}
      try { if (ch.pc) ch.pc.close(); } catch (e) {}
      try { if (ch.local) ch.local.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
    }
    ch = null; aLigar = false;
    try { if (window.SPAPNative && SPAPNative.fimChamada) SPAPNative.fimChamada(); } catch (e) {}
    var r = document.getElementById('svc-rem'); if (r) r.srcObject = null;
    var sm = document.querySelector('#svc .svc-som'); if (sm) sm.remove();
    var dd = document.getElementById('svc'); if (dd) dd.classList.remove('a-partilhar', 'ecra-remoto', 'com-loc');
    var lv = document.getElementById('svc-loc'); if (lv) lv.srcObject = null;
    fecharEcra(msg, sub); pintarCartoes();
  }

  // ---------- arranque ----------
  function iniciar(o) {
    if (!o || !o.lojaId) return;
    var mudou = !cfg || cfg.lojaId !== o.lojaId || cfg.userId !== o.userId || cfg.papel !== o.papel;
    cfg = Object.assign({}, cfg || {}, o);
    if (mudou) ligarCanal();
    if (!iniciar._saida) { iniciar._saida = true; window.addEventListener('pagehide', function () { if (ch) enviar({ t: 'desligar', cid: ch.cid }); desligarCanal(); }); }
  }
  function trocarLoja(lojaId, nomeLoja) { if (!cfg || !lojaId || cfg.lojaId === lojaId) return; if (ch) desligar(true); cfg.lojaId = lojaId; if (nomeLoja) cfg.nomeLoja = nomeLoja; ligarCanal(); }

  // conta do dono da loja (a mesma regra nos dois lados): administrador primeiro, depois o id mais baixo
  function dono(membros) {
    var l = (membros || []).filter(function (m) { return m && m.user_id; });
    if (!l.length) return null;
    var pr = function (m) { return /dono|admin|owner|propriet/i.test(m.papel || '') ? 0 : 1; };
    l.sort(function (x, y) { return (pr(x) - pr(y)) || (x.user_id < y.user_id ? -1 : x.user_id > y.user_id ? 1 : 0); });
    return l[0].user_id;
  }
  function aoMudar(fn) { if (typeof fn === 'function') { ouvintes.push(fn); pintarCartoes(); } }
  window.spapVideo = { dono: dono, aoMudar: aoMudar, iniciar: iniciar, cartao: cartao, ligar: ligar, trocarLoja: trocarLoja, desligar: function () { desligar(true); }, suporta: suporta, testarTurn: testarTurn,
    _estado: function () { return { topico: topico, presentes: Object.keys(presentes).length, outros: outrosOnline(), chamada: ch ? ch.estado : null, ligacao: ch && ch.pc ? ch.pc.connectionState : null, ecra: !!(ch && ch.ecra), alto: ch ? ch.alto !== false : null, relay: !!(ch && ch.relayLocal), ice: iceExtra ? iceExtra.length : 0 }; } };
})();
