// SPAP Sercriativo para Windows (computador)
// Abre o sistema SPAP (Loja, Monitor, Banca e Vendas, Monitor e Banca) numa janela própria,
// funciona sem internet (como no telemóvel) e actualiza-se sozinho.
'use strict';
const { app, BrowserWindow, Menu, shell, session, dialog, ipcMain, desktopCapturer } = require('electron');
const path = require('path');
const fs = require('fs');

let autoUpdater = null;
try { autoUpdater = require('electron-updater').autoUpdater; } catch (e) { autoUpdater = null; }

// Endereços do sistema (o primeiro é o principal; os outros são reserva, iguais aos das apps Android)
const BASES = [
  'https://newstartnacala-rgb.github.io/spapsercriativo',
  'https://spapsercriativo2950.vercel.app',
  'https://spapsercriativo-spapcercruativoteam.vercel.app'
];
// só para testes no computador do programador (nunca na app instalada)
if (process.env.SPAP_BASE_TESTE && !require('electron').app.isPackaged) BASES.unshift(process.env.SPAP_BASE_TESTE);
const APPS = {
  loja:         { nome: 'Loja',            pagina: '/login.html' },
  monitor:      { nome: 'Monitor',         pagina: '/monitor.html' },
  banca:        { nome: 'Banca e Vendas',  pagina: '/mobile.html' },
  bancamonitor: { nome: 'Monitor e Banca', pagina: '/mobile-monitor.html' }
};
const ICONE = path.join(__dirname, 'paginas', 'app.png');

// ---------- definições guardadas (que app abrir) ----------
const FICH_CONF = () => path.join(app.getPath('userData'), 'spap-pc.json');
function lerConf() { try { return JSON.parse(fs.readFileSync(FICH_CONF(), 'utf8')) || {}; } catch (e) { return {}; } }
function gravarConf(c) { try { fs.writeFileSync(FICH_CONF(), JSON.stringify(c)); } catch (e) {} }
let conf = {};

let win = null;
let baseIdx = 0;
let emEcraInteiro = false;
let saindo = false;
function alternarEcraInteiro() { if (win) win.setFullScreen(!win.isFullScreen()); }
function wcApp() { return win && win.webContents; }

function ehProprio(url) {
  try {
    const u = new URL(url);
    return BASES.some(b => { const x = new URL(b); return u.host === x.host && (x.pathname === '/' || u.pathname.indexOf(x.pathname) === 0); });
  } catch (e) { return false; }
}
function abrirFora(url) {
  if (/^(https?:|mailto:|tel:|whatsapp:|intent:)/i.test(url || '')) {
    shell.openExternal(String(url).replace(/^intent:/i, 'https:')).catch(() => {});
  }
}
function urlDaApp(tipo) { return BASES[baseIdx] + (APPS[tipo] || APPS.loja).pagina; }

function abrirEscolha() {
  if (!win) return;
  win.setTitle('SPAP Sercriativo');
  wcApp().loadFile(path.join(__dirname, 'paginas', 'escolher.html'));
}
function abrirApp(tipo) {
  if (!APPS[tipo]) return abrirEscolha();
  conf.app = tipo; gravarConf(conf);
  baseIdx = 0;
  win.setTitle('SPAP Sercriativo');
  wcApp().loadURL(urlDaApp(tipo));
  montarMenu();
}
function semLigacao() {
  wcApp().loadFile(path.join(__dirname, 'paginas', 'offline.html'), { query: { app: conf.app || '' } });
}

// ---------- janela ----------
function criarJanela() {
  win = new BrowserWindow({
    width: 1366, height: 800, minWidth: 960, minHeight: 600,
    show: false, backgroundColor: '#15151d', icon: ICONE, autoHideMenuBar: true,
    title: 'SPAP Sercriativo',
    // Uma só janela, sem camadas por cima: todos os cliques e teclas vão direitos para a app.
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, spellcheck: false }
  });
  win.setMenuBarVisibility(false);
  // o nome da página («Spap-Sercriativo — PDV») não vai para a janela
  win.on('page-title-updated', e => e.preventDefault());
  // Abre a ocupar o ecrã TODO (sem título, sem barra de tarefas). F11 ou o botão direito alternam; a escolha fica guardada.
  win.on('enter-full-screen', () => { emEcraInteiro = true; avisarEcra(); if (conf.ecraInteiro === false) { conf.ecraInteiro = true; gravarConf(conf); } });
  win.on('leave-full-screen', () => { emEcraInteiro = false; avisarEcra(); if (!saindo) { conf.ecraInteiro = false; gravarConf(conf); } });
  win.once('ready-to-show', () => {
    win.maximize();
    if (conf.ecraInteiro !== false) win.setFullScreen(true);
    win.show(); win.focus(); win.webContents.focus();
  });

  const wc = win.webContents;
  // As páginas reconhecem a app pela assinatura «SPAPApp/…» (entra só com o código do balconista, guarda a conta, etc.)
  const ua = wc.getUserAgent().replace(/\s?Electron\/[\d.]+/i, '').replace(/\s?spap-sercriativo-pc\/[\d.]+/i, '');
  wc.setUserAgent(ua + ' SPAPApp/pc/' + app.getVersion() + ' SPAPDesktop');

  // Links de fora (WhatsApp, e-mail, outros sites) abrem no navegador do computador
  wc.on('will-navigate', (e, url) => {
    if (url.indexOf('file:') === 0 || ehProprio(url)) return;
    e.preventDefault(); abrirFora(url);
  });
  wc.setWindowOpenHandler(({ url }) => {
    if (!url || /^about:blank/i.test(url) || ehProprio(url)) {      // janelas em branco: recibos/relatórios para imprimir
      return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: ICONE, width: 980, height: 760, backgroundColor: '#ffffff' } };
    }
    abrirFora(url); return { action: 'deny' };
  });
  // Sem internet e sem cópia guardada: tenta o endereço de reserva; se nada responder, mostra o ecrã «sem ligação»
  wc.on('did-fail-load', (e, codigo, desc, url, principal) => {
    if (!principal || codigo === -3) return;            // -3 = carregamento cancelado (normal)
    if (url && url.indexOf('file:') === 0) return;
    if (baseIdx < BASES.length - 1) { baseIdx++; wc.loadURL(urlDaApp(conf.app)); }
    else semLigacao();
  });
  wc.on('context-menu', (e, p) => menuDoRato(p));
  wc.on('did-finish-load', avisarEcra);

  if (conf.app && APPS[conf.app]) abrirApp(conf.app); else abrirEscolha();
  win.on('close', () => { saindo = true; });
  win.on('closed', () => { win = null; });
}

// ---------- menus ----------
function itensApp() {
  return Object.keys(APPS).map(k => ({ label: APPS[k].nome, type: 'radio', checked: conf.app === k, click: () => abrirApp(k) }));
}
function montarMenu() {
  const m = Menu.buildFromTemplate([
    { label: 'SPAP', submenu: [
      { label: 'Abrir', submenu: itensApp() },
      { label: 'Escolher a app…', accelerator: 'CmdOrCtrl+Shift+A', click: abrirEscolha },
      { type: 'separator' },
      { label: 'Imprimir', accelerator: 'CmdOrCtrl+P', click: () => wcApp() && wcApp().print() },
      { type: 'separator' },
      { label: 'Procurar actualizações', click: () => procurarAtualizacoes(true) },
      { label: 'Sobre', click: sobre },
      { type: 'separator' },
      { label: 'Sair', role: 'quit' }
    ] },
    { label: 'Ver', submenu: [
      { label: 'Recarregar', accelerator: 'F5', click: () => wcApp() && wcApp().reload() },
      { label: 'Recarregar (forçar)', accelerator: 'CmdOrCtrl+F5', click: () => wcApp() && wcApp().reloadIgnoringCache() },
      { type: 'separator' },
      { label: 'Aumentar', accelerator: 'CmdOrCtrl+=', click: () => { const w = wcApp(); if (w) w.setZoomLevel(w.getZoomLevel() + 0.5); } },
      { label: 'Diminuir', accelerator: 'CmdOrCtrl+-', click: () => { const w = wcApp(); if (w) w.setZoomLevel(w.getZoomLevel() - 0.5); } },
      { label: 'Tamanho normal', accelerator: 'CmdOrCtrl+0', click: () => { const w = wcApp(); if (w) w.setZoomLevel(0); } },
      { type: 'separator' },
      { label: 'Ecrã inteiro', accelerator: 'F11', click: alternarEcraInteiro },
      { label: 'Minimizar', accelerator: 'CmdOrCtrl+M', click: () => win && win.minimize() },
      { label: 'Ferramentas (suporte técnico)', accelerator: 'CmdOrCtrl+Shift+I', click: () => wcApp() && wcApp().toggleDevTools() }
    ] }
  ]);
  Menu.setApplicationMenu(m);
}
function menuDoRato(p) {
  const t = [];
  if (p.isEditable) t.push({ label: 'Cortar', role: 'cut' }, { label: 'Copiar', role: 'copy' }, { label: 'Colar', role: 'paste' }, { type: 'separator' });
  else if (p.selectionText) t.push({ label: 'Copiar', role: 'copy' }, { type: 'separator' });
  t.push(
    { label: 'Abrir', submenu: itensApp() },
    { label: 'Recarregar', click: () => wcApp().reload() },
    { type: 'separator' },
    { label: win && win.isFullScreen() ? 'Sair do ecrã inteiro  (F11)' : 'Ecrã inteiro  (F11)', click: alternarEcraInteiro },
    { label: 'Minimizar', click: () => win && win.minimize() },
    { type: 'separator' },
    { label: 'Procurar actualizações', click: () => procurarAtualizacoes(true) },
    { label: 'Sobre o SPAP Sercriativo', click: sobre },
    { type: 'separator' },
    { label: 'Fechar o SPAP', click: () => { saindo = true; app.quit(); } }
  );
  Menu.buildFromTemplate(t).popup({ window: win });
}
function sobre() {
  dialog.showMessageBox(win, {
    type: 'info', title: 'SPAP Sercriativo', icon: ICONE, buttons: ['OK'],
    message: 'SPAP Sercriativo para Windows',
    detail: 'Versão da app: ' + app.getVersion() + '\nSSTEAM — Tecnologia varejista de ponta\n\nO sistema actualiza-se sozinho: as páginas vêm sempre na versão mais recente e a app instala as novas versões quando forem publicadas.\n\nSuporte: +258 86 166 7843'
  });
}

// ---------- actualização automática da app ----------
let manual = false, pronta = false;
function procurarAtualizacoes(peloUtilizador) {
  if (!autoUpdater || !app.isPackaged) {
    if (peloUtilizador) dialog.showMessageBox(win, { type: 'info', title: 'Actualizações', message: 'As actualizações automáticas funcionam na app instalada.' });
    return;
  }
  if (pronta) return avisarPronta();
  manual = !!peloUtilizador;
  autoUpdater.checkForUpdates().catch(err => {
    if (manual) dialog.showMessageBox(win, { type: 'warning', title: 'Actualizações', message: 'Não foi possível procurar actualizações agora.', detail: 'Verifique a internet e tente mais tarde.' });
    manual = false;
  });
}
let ultimaVersao = '';
function avisarPronta() {
  dialog.showMessageBox(win, {
    type: 'info', title: 'Actualização pronta', icon: ICONE,
    buttons: ['Reiniciar e actualizar', 'Mais tarde'], defaultId: 0, cancelId: 1,
    message: 'Há uma versão nova do SPAP Sercriativo' + (ultimaVersao ? ' (' + ultimaVersao + ')' : '') + '.',
    detail: 'As vendas por enviar ficam guardadas. Se escolher «Mais tarde», a actualização instala-se sozinha quando fechar a app.'
  }).then(r => { if (r.response === 0) { saindo = true; } if (r.response === 0) setImmediate(() => autoUpdater.quitAndInstall(true, true)); });
}
function iniciarAtualizacoes() {
  if (!autoUpdater || !app.isPackaged) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', info => {
    if (manual) dialog.showMessageBox(win, { type: 'info', title: 'Actualizações', message: 'Há uma versão nova (' + info.version + '). Está a ser baixada…', detail: 'Avisamos quando estiver pronta.' });
  });
  autoUpdater.on('update-not-available', () => {
    if (manual) dialog.showMessageBox(win, { type: 'info', title: 'Actualizações', message: 'Já tem a versão mais recente (' + app.getVersion() + ').' });
    manual = false;
  });
  autoUpdater.on('update-downloaded', info => { pronta = true; ultimaVersao = info && info.version || ''; manual = false; avisarPronta(); });
  autoUpdater.on('error', () => { manual = false; });
  setTimeout(() => procurarAtualizacoes(false), 10000);          // pouco depois de abrir
  setInterval(() => procurarAtualizacoes(false), 3 * 3600 * 1000); // e de 3 em 3 horas
}

// ---------- ligação com as páginas locais (escolher a app / sem ligação) ----------
// a página mostra os botões ─ ❐ ✕ só quando a janela está em ecrã inteiro
function avisarEcra() { try { if (win && !win.isDestroyed()) win.webContents.send('spap-ecra', win.isFullScreen()); } catch (e) {} }
ipcMain.handle('spap-ecra-estado', e => { const w = BrowserWindow.fromWebContents(e.sender); return !!(w && w.isFullScreen()); });
ipcMain.on('spap-janela', (e, acao) => {
  const w = BrowserWindow.fromWebContents(e.sender); if (!w) return;
  if (acao === 'minimizar') w.minimize();
  else if (acao === 'maximizar') { if (w.isFullScreen()) { w.setFullScreen(false); w.maximize(); } else if (w.isMaximized()) w.unmaximize(); else w.maximize(); }
  else if (acao === 'fechar') w.close();
});
ipcMain.on('spap-escolher', (e, tipo) => abrirApp(tipo));
ipcMain.on('spap-tentar', () => { if (conf.app) abrirApp(conf.app); else abrirEscolha(); });
ipcMain.on('spap-trocar', () => abrirEscolha());
ipcMain.handle('spap-info', () => ({ versao: app.getVersion(), app: conf.app || '', apps: APPS }));

// ---------- arranque ----------
// videochamada: o vídeo e o som da outra pessoa começam sozinhos
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.setAppUserModelId('com.spapsercriativo.pc');
  app.whenReady().then(() => {
    conf = lerConf();
    // câmara (leitor de códigos), notificações e área de transferência: permitidas só para o próprio sistema
    session.defaultSession.setPermissionRequestHandler((wc, perm, cb, det) => {
      const ok = ['media', 'display-capture', 'notifications', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen'].indexOf(perm) >= 0;
      const url = (det && det.requestingUrl) || (wc && wc.getURL()) || '';
      cb(ok && (ehProprio(url) || url.indexOf('file:') === 0));
    });
    // Partilhar o ecrã na videochamada: escolhe o ecrã principal (só para o próprio sistema)
    try {
      session.defaultSession.setDisplayMediaRequestHandler((pedido, cb) => {
        const url = (pedido && pedido.frame && pedido.frame.url) || '';
        if (url && !ehProprio(url)) return cb({});
        desktopCapturer.getSources({ types: ['screen'] }).then(fontes => {
          if (!fontes || !fontes.length) return cb({});
          const r = { video: fontes[0] }; if (process.platform === 'win32') r.audio = 'loopback';   // no Windows partilha também o som
          cb(r);
        }).catch(() => cb({}));
      });
    } catch (e) {}
    montarMenu();
    criarJanela();
    iniciarAtualizacoes();
  });
  app.on('before-quit', () => { saindo = true; });
  app.on('window-all-closed', () => app.quit());
}
