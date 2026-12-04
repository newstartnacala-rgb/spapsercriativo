/* SPAP — avisos ao dono: abertura da loja/banca e entrega do dia.
   • No balcão (Loja e Banca): spapMarcarAbertura({...}) regista a 1.ª entrada do dia de cada balconista;
     spapRegistarEntrega({...}) regista a entrega do dia. Ficam na tabela atividade_log.
   • Nos monitores: spapAvisosIniciar(() => lojaId) verifica a cada poucos segundos e mostra um pop-up
     com a hora e a data (cada aviso aparece uma vez em cada aparelho). */
(function () {
  function dia(d) { d = d || new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function hora(d) { return new Date(d).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' }); }
  function dataLonga(d) { var t = new Date(d).toLocaleDateString('pt-PT', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }); return t.charAt(0).toUpperCase() + t.slice(1); }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function nomeBalc(c) { c = String(c || '').trim(); if (!c) return 'Balconista'; return /^balconista/i.test(c) ? c : 'Balconista ' + c; }
  function fmt(v) { return 'MT ' + (parseFloat(v) || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }

  async function inserir(linha, fila) {
    var paraFila = function () { if (fila && window.bancaGuardarOp) bancaGuardarOp({ tipo: 'evento', rotulo: linha.detalhe, passos: [{ t: 'insert', tabela: 'atividade_log', linhas: [linha], opcional: true }] }); };
    if (navigator.onLine === false) { paraFila(); return; }
    try {
      var r = await supabaseClient.from('atividade_log').insert(linha);
      if (r && r.error && /fetch|network|Failed|timeout/i.test(r.error.message || '')) paraFila();
    } catch (e) { paraFila(); }
  }
  async function uid() { try { var r = await supabaseClient.auth.getUser(); return r && r.data && r.data.user ? r.data.user.id : null; } catch (e) { return null; } }

  // ===== Balcão: abertura (1.ª entrada do dia de cada balconista) =====
  var _abrindo = false;
  window.spapMarcarAbertura = async function (o) {
    // o = { lojaId, codigo, tipo:'loja'|'banca', nomeLoja, userId?, fila? }
    if (!o || !o.lojaId || _abrindo) return;
    if (window.spapEuSuper && spapEuSuper()) return;   // o Super Admin a ver uma conta não conta como abertura
    var quem = nomeBalc(o.codigo), k = 'spap_abertura_' + o.lojaId + '_' + (o.codigo || '-') + '_' + dia();
    try { if (localStorage.getItem(k)) return; } catch (e) {}
    _abrindo = true;
    try {
      var agora = new Date(), ini = new Date(); ini.setHours(0, 0, 0, 0);
      // outro aparelho já abriu hoje com o mesmo balconista? então não repete
      if (navigator.onLine !== false) {
        try {
          var r = await Promise.race([supabaseClient.from('atividade_log').select('id').eq('loja_id', o.lojaId).eq('acao', 'abertura').eq('quem', quem).gte('criado_em', ini.toISOString()).limit(1),
            new Promise(function (res) { setTimeout(function () { res({}); }, 5000); })]);
          if (r && r.data && r.data.length) { try { localStorage.setItem(k, '1'); } catch (e) {} return; }
        } catch (e) {}
      }
      var tipo = o.tipo === 'banca' ? 'banca' : 'loja';
      await inserir({ loja_id: o.lojaId, user_id: o.userId || await uid(), quem: quem, por_gerente: false, acao: 'abertura',
        detalhe: (tipo === 'banca' ? 'Abriu a banca' : 'Abriu a loja') + ' às ' + hora(agora),
        extra: { codigo: o.codigo || null, tipo: tipo, hora: agora.toISOString() }, criado_em: agora.toISOString() }, o.fila);
      try { localStorage.setItem(k, '1'); } catch (e) {}
    } finally { _abrindo = false; }
  };

  // ===== Balcão: cada entrada com código (registo de turnos: hora de entrada e hora de entrega) =====
  // Guarda também neste aparelho a hora a que este balconista entrou hoje (para mostrar no balcão).
  window.spapRegistarEntrada = async function (o) {
    // o = { lojaId, codigo, tipo:'loja'|'banca', userId?, fila? }
    if (!o || !o.lojaId) return;
    if (window.spapEuSuper && spapEuSuper()) return;
    var agora = new Date(), tipo = o.tipo === 'banca' ? 'banca' : 'loja';
    try { localStorage.setItem('spap_entrada_' + o.lojaId + '_' + (o.codigo || '-'), JSON.stringify({ dia: dia(agora), hora: agora.toISOString() })); } catch (e) {}
    await inserir({ loja_id: o.lojaId, user_id: o.userId || await uid(), quem: nomeBalc(o.codigo), por_gerente: false, acao: 'entrada',
      detalhe: (tipo === 'banca' ? 'Entrou na banca' : 'Entrou na loja') + ' às ' + hora(agora),
      extra: { codigo: o.codigo || null, tipo: tipo, hora: agora.toISOString() }, criado_em: agora.toISOString() }, o.fila);
  };
  // Hora a que este balconista entrou hoje (neste aparelho), ou '' se ainda não entrou hoje
  window.spapHoraEntradaHoje = function (lojaId, codigo) {
    try { var v = JSON.parse(localStorage.getItem('spap_entrada_' + lojaId + '_' + (codigo || '-')) || 'null'); if (v && v.dia === dia()) return hora(v.hora); } catch (e) {}
    return '';
  };
  // ===== Monitores: turnos dos últimos N dias (entradas, aberturas e entregas, por dia e por balconista) =====
  window.spapLerTurnos = async function (lojaId, dias) {
    dias = dias || 7;
    var ini = new Date(); ini.setDate(ini.getDate() - (dias - 1)); ini.setHours(0, 0, 0, 0);
    var r = await supabaseClient.from('atividade_log').select('quem, acao, detalhe, extra, criado_em').eq('loja_id', lojaId)
      .in('acao', ['entrada', 'abertura', 'entrega_dia']).gte('criado_em', ini.toISOString()).order('criado_em', { ascending: true }).limit(2000);
    if (r.error) throw r.error;
    var porDia = {};
    (r.data || []).forEach(function (l) {
      var d = dia(new Date(l.criado_em)), q = l.quem || 'Balconista';
      var D = porDia[d] = porDia[d] || {}; var T = D[q] = D[q] || { quem: q, entradas: [], entrega: null };
      if (l.acao === 'entrega_dia') { if (!T.entrega || new Date(l.criado_em) > new Date(T.entrega.hora)) T.entrega = { hora: l.criado_em, dinheiro: (l.extra && l.extra.dinheiro) || 0, gastos: (l.extra && l.extra.gastos) || 0, num_vendas: (l.extra && l.extra.num_vendas) || 0 }; }
      else { if (T.entradas.indexOf(l.criado_em) < 0) T.entradas.push(l.criado_em); }
    });
    // ordena por dia (mais recente primeiro)
    return Object.keys(porDia).sort().reverse().map(function (d) {
      var ts = Object.keys(porDia[d]).sort().map(function (q) { var t = porDia[d][q]; t.entradas.sort(); return t; });
      return { dia: d, turnos: ts };
    });
  };
  // HTML pronto a usar nos dois monitores (mesma apresentação)
  window.spapTurnosHtml = function (lista, opts) {
    opts = opts || {};
    function h(d) { return hora(d); }
    function dur(a, b) { var m = Math.round((new Date(b) - new Date(a)) / 60000); if (m < 0) return ''; return (Math.floor(m / 60)) + 'h' + ('0' + (m % 60)).slice(-2); }
    var hoje = dia();
    if (!lista.length) return '<div class="tn-vazio">Ainda não há registos de turnos nos últimos 7 dias.<br><small>Cada vez que um balconista entra com o código ou entrega o dia, fica aqui a hora.</small></div>';
    return lista.map(function (g) {
      var dt = new Date(g.dia + 'T12:00:00'), rot = dt.toLocaleDateString('pt-PT', { weekday: 'long', day: '2-digit', month: 'short' }).replace(/\./g, '');
      rot = rot.charAt(0).toUpperCase() + rot.slice(1);
      var linhas = g.turnos.map(function (t) {
        var e1 = t.entradas[0], ult = t.entradas[t.entradas.length - 1], ent = t.entrega;
        var estado = ent ? '<span class="tn-est ok">✓ Entregou ' + h(ent.hora) + '</span>' : (g.dia === hoje ? '<span class="tn-est aberto">● Em turno</span>' : '<span class="tn-est falta">✕ Não entregou</span>');
        return '<div class="tn-turno' + (ent ? ' ok' : g.dia === hoje ? ' aberto' : ' falta') + '">'
          + '<div class="tn-quem"><b>' + esc(t.quem) + '</b>' + estado + '</div>'
          + '<div class="tn-grid">'
          + '<div><small>Entrou</small><b>' + (e1 ? h(e1) : '—') + '</b></div>'
          + '<div><small>Entregou</small><b>' + (ent ? h(ent.hora) : '—') + '</b></div>'
          + '<div><small>Tempo</small><b>' + (e1 && ent ? dur(e1, ent.hora) : (e1 && g.dia === hoje ? dur(e1, new Date()) : '—')) + '</b></div>'
          + (opts.semValores ? '' : '<div><small>Entregue</small><b>' + (ent ? fmt(ent.dinheiro) : '—') + '</b></div>')
          + '</div>'
          + (t.entradas.length > 1 ? '<div class="tn-ent">Entradas: ' + t.entradas.map(h).join(' · ') + '</div>' : '')
          + '</div>';
      }).join('');
      return '<div class="tn-dia"><div class="tn-dia-tit">' + esc(rot) + (g.dia === hoje ? ' <i>hoje</i>' : '') + '</div>' + linhas + '</div>';
    }).join('');
  };
  window.SPAP_TURNOS_CSS = ''
    + '.tn-vazio{text-align:center;color:#64748b;padding:26px 14px;font-size:14px;line-height:1.5;} .tn-vazio small{color:#94a3b8;}'
    + '.tn-dia{margin-bottom:14px;} .tn-dia-tit{font-size:12.5px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:#64748b;margin:0 0 8px 2px;} .tn-dia-tit i{font-style:normal;background:#2563eb;color:#fff;font-size:10.5px;padding:2px 8px;border-radius:99px;margin-left:6px;text-transform:none;letter-spacing:0;}'
    + '.tn-turno{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:12px;margin-bottom:8px;position:relative;overflow:hidden;box-shadow:0 4px 12px rgba(15,23,42,.05);}'
    + '.tn-turno::before{content:"";position:absolute;left:0;top:0;bottom:0;width:5px;background:#94a3b8;} .tn-turno.ok::before{background:#22c55e;} .tn-turno.aberto::before{background:#3b82f6;} .tn-turno.falta::before{background:#ef4444;}'
    + '.tn-quem{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:0 0 10px 6px;} .tn-quem>b{font-size:15px;color:#0f172a;}'
    + '.tn-est{font-size:12px;font-weight:800;padding:4px 10px;border-radius:99px;white-space:nowrap;} .tn-est.ok{background:#dcfce7;color:#15803d;} .tn-est.aberto{background:#dbeafe;color:#1d4ed8;} .tn-est.falta{background:#fee2e2;color:#b91c1c;}'
    + '.tn-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-left:6px;} .tn-grid>div{background:#f8fafc;border:1px solid #e2e8f0;border-radius:11px;padding:7px 8px;min-width:0;}'
    + '.tn-grid small{display:block;font-size:10.5px;font-weight:700;color:#64748b;} .tn-grid b{display:block;font-size:15px;font-weight:800;color:#0f172a;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}'
    + '.tn-ent{margin:8px 0 0 6px;font-size:11.5px;color:#64748b;}'
    + '@media(max-width:560px){.tn-grid{grid-template-columns:1fr 1fr;}}';

  // ===== Balcão: entrega do dia =====
  window.spapRegistarEntrega = async function (o) {
    // o = { lojaId, codigo, tipo, dinheiro, gastos, numVendas, userId?, fila? }
    if (!o || !o.lojaId) return;
    var agora = new Date(), tipo = o.tipo === 'banca' ? 'banca' : 'loja';
    await inserir({ loja_id: o.lojaId, user_id: o.userId || await uid(), quem: nomeBalc(o.codigo), por_gerente: false, acao: 'entrega_dia',
      detalhe: 'Entregou o dia às ' + hora(agora) + ' · ' + fmt(o.dinheiro) + (o.gastos ? ' · gastos ' + fmt(o.gastos) : ''),
      extra: { codigo: o.codigo || null, tipo: tipo, hora: agora.toISOString(), dinheiro: o.dinheiro || 0, gastos: o.gastos || 0, num_vendas: o.numVendas || 0 },
      criado_em: agora.toISOString() }, o.fila);
  };


  // ===== Conta encerrada por migração: a conta antiga não volta a abrir =====
  // pagina: 'loja' | 'monitor' | 'banca' | 'bancamonitor'
  var _contaVista = {};
  window.spapVerConta = async function (lojaId, pagina) {
    if (!lojaId || document.getElementById('spap-encerrada') || navigator.onLine === false) return;
    if (window.spapEuSuper && spapEuSuper()) return;   // Super Admin: sem restrições
    if (_contaVista[lojaId] && Date.now() - _contaVista[lojaId] < 60000) return;
    _contaVista[lojaId] = Date.now();
    var r; try { r = await supabaseClient.from('lojas').select('estado,tipo_loja,migrado_de,migrada_para').eq('id', lojaId).maybeSingle(); } catch (e) { return; }
    var l = r && r.data; if (!l || r.error) return;
    var paginaBanca = pagina === 'banca' || pagina === 'bancamonitor';
    var encerrada = l.estado === 'encerrado';
    var trocada = !encerrada && l.migrado_de && ((l.tipo_loja === 'banca') !== paginaBanca);   // conta nova é do outro tipo
    if (!encerrada && !trocada) return;
    var paraBanca = encerrada ? l.migrada_para === 'banca' : l.tipo_loja === 'banca';
    var nomeDe = paginaBanca ? 'Banca' : 'Loja', nomePara = paraBanca ? 'Banca' : 'Loja';
    var dono = pagina === 'monitor' || pagina === 'bancamonitor';
    var destino = paraBanca ? (dono ? 'mobile-monitor.html' : 'mobile.html') : (dono ? 'monitor.html' : 'index.html');
    // dentro de uma app Android: a página da outra conta é de OUTRA app → manda baixar essa app
    var REL = 'https://github.com/newstartnacala-rgb/spapsercriativo/releases/download/';
    var outraApp = paraBanca ? (dono ? { nome: 'Monitor e Banca', f: 'banca-latest/Monitor-e-Banca.apk' } : { nome: 'Banca e Vendas', f: 'banca-latest/Banca-e-Vendas.apk' })
                             : (dono ? { nome: 'Monitor', f: 'loja-latest/Monitor.apk' } : { nome: 'Loja', f: 'loja-latest/Loja.apk' });
    var naApp = !!window.SPAP_APP_TIPO && window.spapPaginaDaApp && !spapPaginaDaApp(destino.replace('.html', ''));
    try { Object.keys(localStorage).forEach(function (k) { if (k === 'banca_sessao_cache' || (encerrada && k.indexOf(String(lojaId)) >= 0)) localStorage.removeItem(k); }); } catch (e) {}
    var st = document.createElement('style');
    st.textContent = '#spap-encerrada{position:fixed;inset:0;z-index:2147483600;background:#eef3fb;display:flex;align-items:center;justify-content:center;padding:18px;font-family:"Plus Jakarta Sans",system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;}'
      + '#spap-encerrada .se{width:100%;max-width:400px;background:#fff;border-radius:28px;padding:26px 22px 22px;text-align:center;box-shadow:0 30px 60px rgba(15,27,61,.16);}'
      + '#spap-encerrada .se-ic{font-size:54px;line-height:1;} #spap-encerrada .se-selo{display:inline-block;margin-top:12px;background:#fef2f2;color:#b91c1c;font-weight:800;font-size:12px;letter-spacing:.06em;text-transform:uppercase;border-radius:999px;padding:6px 12px;}'
      + '#spap-encerrada h1{margin:12px 0 6px;font-size:21px;font-weight:800;color:#0f1b3d;line-height:1.25;} #spap-encerrada p{margin:0 0 16px;font-size:14.5px;color:#5b6785;line-height:1.55;}'
      + '#spap-encerrada .se-tipo{display:flex;align-items:center;gap:10px;margin:0 0 16px;} #spap-encerrada .se-tipo div{flex:1;border-radius:14px;padding:10px;font-weight:800;} #spap-encerrada .se-tipo .a{background:#fef2f2;color:#b91c1c;text-decoration:line-through;} #spap-encerrada .se-tipo .b{background:#f0fdf4;color:#15803d;}'
      + '#spap-encerrada a{display:flex;align-items:center;justify-content:center;height:56px;border-radius:16px;color:#fff;text-decoration:none;font-weight:800;font-size:16px;background:linear-gradient(135deg,#16a34a,#15803d);box-shadow:0 14px 28px rgba(0,0,0,.15);}'
      + 'html.escuro #spap-encerrada{filter:invert(1) hue-rotate(180deg);}';
    document.head.appendChild(st);
    var d = document.createElement('div'); d.id = 'spap-encerrada';
    d.innerHTML = '<div class="se"><div class="se-ic">' + (encerrada ? '🔒' : '🔁') + '</div><div class="se-selo">' + (encerrada ? nomeDe + ' encerrada' : 'Conta migrada') + '</div>'
      + '<h1>Esta ' + nomeDe.toLowerCase() + ' passou a ' + nomePara + '</h1>'
      + '<p>' + (encerrada ? 'Esta conta foi encerrada e já não abre. ' : '') + 'Os produtos estão agora na <b>' + nomePara + '</b>, com o mesmo email e palavra-passe.' + (!dono ? ' Se tiver dúvidas, fale com o dono.' : '') + '</p>'
      + '<div class="se-tipo"><div class="a">' + nomeDe + '</div><span>➜</span><div class="b">' + nomePara + '</div></div>'
      + (naApp ? '<a href="' + REL + outraApp.f + '">⬇️ Baixar a app ' + outraApp.nome + '</a>' : '<a href="' + destino + '">Abrir a ' + nomePara + '</a>') + '</div>';
    document.body.appendChild(d);
    try { document.documentElement.style.overflow = 'hidden'; } catch (e) {}
  };

  // ===== Monitores: aviso de abertura / dia entregue — cartão sólido, letras bem visíveis (sem efeitos a mexer) =====
  var css = ''
    + '#spap-av{position:fixed;inset:0;z-index:100040;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(15,23,42,0);transition:background .25s ease,opacity .25s ease;cursor:pointer;'
    + 'font-family:"Plus Jakarta Sans",system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;-webkit-tap-highlight-color:transparent;}'
    + '#spap-av.on{background:rgba(15,23,42,.62);}'
    + '#spap-av.sai{opacity:0;}'
    + '#spap-av .av{width:100%;max-width:400px;border-radius:22px;overflow:hidden;text-align:center;background:#fff;color:#0f172a;'
    + 'box-shadow:0 24px 60px rgba(2,6,23,.35);opacity:0;transform:translateY(12px);transition:opacity .25s ease,transform .3s ease;}'
    + '#spap-av.on .av{opacity:1;transform:none;}'
    + '#spap-av .av-topo{display:flex;align-items:center;justify-content:center;gap:10px;padding:14px 18px;color:#fff;font-size:15px;font-weight:800;letter-spacing:.02em;}'
    + '#spap-av .av-topo.abre{background:#15803d;} #spap-av .av-topo.fecha{background:#1d4ed8;}'
    + '#spap-av .av-topo img{width:30px;height:30px;border-radius:50%;background:#fff;object-fit:contain;padding:2px;}'
    + '#spap-av .av-corpo{padding:20px 22px 18px;}'
    + '#spap-av .av-tit{font-size:28px;font-weight:800;line-height:1.15;color:#0f172a;margin:0 0 6px;}'
    + '#spap-av .av-quem{font-size:17px;font-weight:700;color:#1e293b;}'
    + '#spap-av .av-loja{font-size:14px;font-weight:600;color:#475569;margin-top:2px;}'
    + '#spap-av .av-hora{font-size:56px;font-weight:800;line-height:1;letter-spacing:-.02em;color:#0f172a;margin:18px 0 4px;font-variant-numeric:tabular-nums;}'
    + '#spap-av .av-hora-l{font-size:12.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#475569;}'
    + '#spap-av .av-data{display:inline-block;margin-top:14px;padding:8px 14px;border-radius:12px;background:#f1f5f9;border:1px solid #e2e8f0;font-size:15px;font-weight:700;color:#0f172a;}'
    + '#spap-av .av-val{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px;}'
    + '#spap-av .av-val div{padding:12px 10px;border-radius:14px;background:#f8fafc;border:1px solid #e2e8f0;}'
    + '#spap-av .av-val small{display:block;font-size:12px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#475569;}'
    + '#spap-av .av-val b{display:block;font-size:20px;font-weight:800;color:#0f172a;margin-top:4px;font-variant-numeric:tabular-nums;}'
    + '#spap-av .av-val .ent b{color:#15803d;} #spap-av .av-val .gas b{color:#b91c1c;}'
    + '#spap-av .av-ok{display:block;width:100%;margin-top:18px;height:50px;border:0;border-radius:14px;font-family:inherit;font-size:16px;font-weight:800;color:#fff;cursor:pointer;}'
    + '#spap-av .av-ok.abre{background:#15803d;} #spap-av .av-ok.fecha{background:#1d4ed8;}'
    + '@media (prefers-reduced-motion:reduce){#spap-av,#spap-av .av{transition:none}}';
  function estilo() { if (document.getElementById('spap-av-css')) return; var st = document.createElement('style'); st.id = 'spap-av-css'; st.textContent = css; document.head.appendChild(st); }

  // toque suave e elegante (sino em subida, ao estilo dos toques de notificação dos telemóveis)
  function som() {
    try {
      var C = window.AudioContext || window.webkitAudioContext; if (!C) return;
      var ctx = window._spapAudio || (window._spapAudio = new C());
      if (ctx.state === 'suspended') ctx.resume();
      var t0 = ctx.currentTime + 0.02, mestre = ctx.createGain(); mestre.gain.value = 0.9; mestre.connect(ctx.destination);
      var notas = [[1318.5, 0], [1661.2, 0.12], [1975.5, 0.24], [2637.0, 0.40]];   // E6 · G#6 · B6 · E7 (acorde de Mi maior, a subir)
      notas.forEach(function (n, i) {
        [[1, 'sine', 0.20], [2.01, 'sine', 0.05], [3.98, 'triangle', 0.018]].forEach(function (h) {
          var o = ctx.createOscillator(), g = ctx.createGain(), t = t0 + n[1], dur = i === notas.length - 1 ? 1.9 : 1.2;
          o.type = h[1]; o.frequency.value = n[0] * h[0];
          g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(h[2], t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
          o.connect(g); g.connect(mestre); o.start(t); o.stop(t + dur + 0.05);
        });
      });
    } catch (e) {}
  }
  // os toques só podem tocar depois de a pessoa tocar no ecrã uma vez: prepara o som no 1.º toque
  ['pointerdown', 'keydown'].forEach(function (ev) { document.addEventListener(ev, function () { try { var C = window.AudioContext || window.webkitAudioContext; if (C && !window._spapAudio) window._spapAudio = new C(); if (window._spapAudio && window._spapAudio.state === 'suspended') window._spapAudio.resume(); } catch (e) {} }, { once: true, capture: true }); });

  var _filaAvisos = [], _aMostrar = false;
  function proximo() {
    if (_aMostrar || !_filaAvisos.length) return;
    _aMostrar = true;
    var x = _filaAvisos.shift(), ev = x.ev, ex = ev.extra || {}, abre = ev.acao === 'abertura', banca = ex.tipo === 'banca';
    var quando = ex.hora || ev.criado_em;
    estilo();
    var d = document.createElement('div'); d.id = 'spap-av'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true');
    var cl = abre ? 'abre' : 'fecha';
    d.innerHTML = '<div class="av">'
      + '<div class="av-topo ' + cl + '"><img src="ssteam-logo.png" alt="">' + (abre ? (banca ? 'Abertura da banca' : 'Abertura da loja') : 'Entrega do dia') + '</div>'
      + '<div class="av-corpo">'
      + '<div class="av-tit">' + (abre ? (banca ? 'A banca abriu' : 'A loja abriu') : 'Dia entregue') + '</div>'
      + '<div class="av-quem">' + esc(ev.quem || 'Balconista') + '</div>'
      + (x.nome ? '<div class="av-loja">' + esc(x.nome) + '</div>' : '')
      + '<div class="av-hora">' + hora(quando) + '</div>'
      + '<div class="av-hora-l">' + (abre ? 'Hora de abertura' : 'Hora da entrega') + '</div>'
      + '<div class="av-data">📅 ' + dataLonga(quando) + '</div>'
      + (!abre ? '<div class="av-val"><div class="ent"><small>Entregue</small><b>' + fmt(ex.dinheiro) + '</b></div><div class="gas"><small>Gastos</small><b>' + fmt(ex.gastos) + '</b></div></div>' : '')
      + '<button type="button" class="av-ok ' + cl + '">Fechar</button>'
      + '</div></div>';
    var fechado = false;
    var fechar = function () {
      if (fechado) return; fechado = true;
      d.classList.remove('on'); d.classList.add('sai');
      setTimeout(function () { d.remove(); _aMostrar = false; setTimeout(proximo, 250); }, 300);
    };
    d.addEventListener('click', fechar);
    document.addEventListener('keydown', function t(e) { if (e.key === 'Escape' || e.key === 'Enter') { document.removeEventListener('keydown', t); fechar(); } });
    document.body.appendChild(d);
    requestAnimationFrame(function () { requestAnimationFrame(function () { d.classList.add('on'); }); });
    setTimeout(som, 250);
    try { if (navigator.vibrate) navigator.vibrate([40, 60, 40]); } catch (e) {}
    try {
      if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
        new Notification(abre ? (banca ? 'A banca abriu' : 'A loja abriu') : 'Dia entregue', { body: (ev.quem || 'Balconista') + ' · ' + hora(quando) + ' · ' + new Date(quando).toLocaleDateString('pt-PT'), tag: 'spap-' + ev.id });
      }
    } catch (e) {}
  }

  // cada aviso aparece UMA vez neste aparelho (mesmo que o Monitor seja recarregado ou o registo venha repetido)
  function chaveAviso(ev) {
    var ex = ev.extra || {};
    if (ev.acao === 'abertura') return 'ab|' + (ev.quem || '') + '|' + dia(new Date(ex.hora || ev.criado_em));
    return 'en|' + (ev.quem || '') + '|' + Math.round(new Date(ex.hora || ev.criado_em).getTime() / 60000);
  }
  var _getLoja = null, _getNome = null, _aVer = false;
  async function verificar() {
    if (_aVer || !_getLoja) return;
    var loja = _getLoja(); if (!loja || typeof supabaseClient === 'undefined') return;
    if (_pagina) spapVerConta(loja, _pagina);
    _aVer = true;
    try {
      var k = 'spap_avisos_visto_' + loja, kM = 'spap_avisos_mostrados_' + loja, desde = null, mostrados = [];
      try { desde = localStorage.getItem(k); mostrados = JSON.parse(localStorage.getItem(kM) || '[]'); } catch (e) {}
      if (!desde) { var ini = new Date(); ini.setHours(0, 0, 0, 0); desde = ini.toISOString(); }   // 1.ª vez: mostra os de hoje
      var r = await supabaseClient.from('atividade_log').select('id,acao,quem,detalhe,extra,criado_em').eq('loja_id', loja).in('acao', ['abertura', 'entrega_dia'])
        .gt('criado_em', desde).order('criado_em', { ascending: true }).limit(20);
      var l = (r && r.data) || [];
      if (l.length) {
        var nome = _getNome ? _getNome() : '';
        l.forEach(function (ev) {
          var c = chaveAviso(ev);
          if (mostrados.indexOf(c) >= 0 || mostrados.indexOf('id|' + ev.id) >= 0) return;
          mostrados.push(c, 'id|' + ev.id);
          _filaAvisos.push({ ev: ev, nome: nome });
        });
        try { localStorage.setItem(kM, JSON.stringify(mostrados.slice(-300))); localStorage.setItem(k, l[l.length - 1].criado_em); } catch (e) {}
        proximo();
      }
    } catch (e) {} finally { _aVer = false; }
  }
  var _pagina = null;
  window.spapAvisosIniciar = function (getLoja, getNome, pagina) {
    _getLoja = getLoja; _getNome = getNome || null; _pagina = pagina || null;
    setTimeout(verificar, 2500);
    setInterval(verificar, 15000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) verificar(); });
  };
  window.spapAvisosVerificar = verificar;
})();
