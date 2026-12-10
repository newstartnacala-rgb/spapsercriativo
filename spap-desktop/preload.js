// Ponte segura entre as páginas e o programa + botões da janela (─ ❐ ✕) quando a app está em ecrã inteiro.
'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('SPAPDesktop', {
  pc: true,
  escolher: tipo => ipcRenderer.send('spap-escolher', String(tipo || '')),
  tentarDeNovo: () => ipcRenderer.send('spap-tentar'),
  trocarApp: () => ipcRenderer.send('spap-trocar'),
  info: () => ipcRenderer.invoke('spap-info'),
  janela: acao => ipcRenderer.send('spap-janela', String(acao || '')),
  ecraPartilhavel: true
});

// ---------- botões da janela em ecrã inteiro ----------
// Em ecrã inteiro não há barra do Windows: leva-se o rato ao topo do ecrã (ou toca-se na pega) e desce uma
// barra discreta com Minimizar · Restaurar · Fechar. Fora do ecrã inteiro a janela tem os botões normais do Windows.
// Tudo dentro de um «shadow DOM»: não mexe no aspecto nem nos cliques da app.
(function () {
  let host = null, raiz = null, cheio = false, tEsconder = 0;

  const CSS = `
    :host{all:initial}
    .zona{position:fixed;left:0;right:0;top:0;height:5px;z-index:2147483646;}
    .pega{position:fixed;top:0;right:150px;width:54px;height:7px;border-radius:0 0 8px 8px;background:rgba(15,23,42,.38);z-index:2147483646;cursor:pointer;transition:opacity .25s;}
    .pega:hover{background:rgba(15,23,42,.6)}
    .barra{position:fixed;top:0;right:12px;z-index:2147483647;display:flex;gap:2px;padding:4px;border-radius:0 0 14px 14px;
      background:rgba(15,23,42,.92);box-shadow:0 10px 26px rgba(0,0,0,.28);transform:translateY(-110%);transition:transform .22s cubic-bezier(.2,.9,.3,1);
      font:600 12px system-ui,"Segoe UI",sans-serif;}
    .barra.on{transform:translateY(0)}
    .barra.on ~ .pega{opacity:0}
    button{all:unset;display:grid;place-items:center;width:46px;height:34px;border-radius:10px;color:#e2e8f0;cursor:pointer;}
    button:hover{background:rgba(255,255,255,.12)}
    button.x:hover{background:#dc2626;color:#fff}
    button:focus-visible{outline:2px solid #60a5fa}
    svg{width:16px;height:16px;stroke:currentColor;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
    .oculto{display:none!important}`;
  const IC = {
    min: '<svg viewBox="0 0 16 16"><path d="M3 8.5h10"/></svg>',
    rest: '<svg viewBox="0 0 16 16"><rect x="3.5" y="5.5" width="7" height="7" rx="1"/><path d="M6 5.5V4a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-1.5"/></svg>',
    fechar: '<svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8"/></svg>'
  };

  function mostrar(ms) {
    if (!raiz || !cheio) return;
    const b = raiz.querySelector('.barra'); b.classList.add('on');
    clearTimeout(tEsconder);
    if (ms) tEsconder = setTimeout(esconder, ms);
  }
  function esconder() { if (!raiz) return; const b = raiz.querySelector('.barra'); if (b.matches(':hover')) { tEsconder = setTimeout(esconder, 900); return; } b.classList.remove('on'); }

  function montar() {
    if (host || !document.body) return;
    host = document.createElement('spap-janela');
    raiz = host.attachShadow({ mode: 'closed' });
    raiz.innerHTML = '<style>' + CSS + '</style>' +
      '<div class="zona" title=""></div>' +
      '<div class="barra" role="toolbar" aria-label="Janela">' +
        '<button class="m" title="Minimizar" aria-label="Minimizar">' + IC.min + '</button>' +
        '<button class="r" title="Sair do ecrã inteiro (F11)" aria-label="Restaurar">' + IC.rest + '</button>' +
        '<button class="x" title="Fechar" aria-label="Fechar">' + IC.fechar + '</button>' +
      '</div>' +
      '<div class="pega" title="Minimizar · Restaurar · Fechar"></div>';
    raiz.querySelector('.m').onclick = () => ipcRenderer.send('spap-janela', 'minimizar');
    raiz.querySelector('.r').onclick = () => ipcRenderer.send('spap-janela', 'maximizar');
    raiz.querySelector('.x').onclick = () => ipcRenderer.send('spap-janela', 'fechar');
    raiz.querySelector('.zona').addEventListener('mouseenter', () => mostrar(0));
    raiz.querySelector('.pega').addEventListener('mouseenter', () => mostrar(0));
    raiz.querySelector('.pega').addEventListener('click', () => mostrar(4000));
    raiz.querySelector('.barra').addEventListener('mouseleave', () => { clearTimeout(tEsconder); tEsconder = setTimeout(esconder, 700); });
    raiz.querySelector('.zona').addEventListener('mouseleave', () => { clearTimeout(tEsconder); tEsconder = setTimeout(esconder, 1200); });
    document.documentElement.appendChild(host);
    aplicar();
  }
  function aplicar() {
    if (!raiz) return;
    raiz.querySelectorAll('.zona,.barra,.pega').forEach(e => e.classList.toggle('oculto', !cheio));
  }
  ipcRenderer.on('spap-ecra', (e, v) => {
    const antes = cheio; cheio = !!v; aplicar();
    if (cheio && !antes) mostrar(2500);     // ao entrar em ecrã inteiro mostra os botões uns segundos
  });
  window.addEventListener('DOMContentLoaded', () => {
    montar();
    ipcRenderer.invoke('spap-ecra-estado').then(v => { cheio = !!v; aplicar(); if (cheio) mostrar(3000); }).catch(() => {});
  });
})();
