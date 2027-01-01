const { app, BrowserWindow, protocol, session, net, Menu, dialog } = require('electron')
const { join, resolve, sep } = require('node:path')
const { pathToFileURL } = require('node:url')
const root = resolve(__dirname, '../dist')
protocol.registerSchemesAsPrivileged([
  { scheme: 'dinkscope', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
])
app.setAppUserModelId('app.dinkscope.coach')
function open() {
  const win = new BrowserWindow({
    title: 'DinkScope',
    show: false,
    width: 1370,
    height: 925,
    minWidth: 560,
    minHeight: 550,
    backgroundColor: '#0b1014',
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: !app.isPackaged,
      webviewTag: false,
    },
  })
  Menu.setApplicationMenu(null)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.once('ready-to-show', () => win.show())
  win.loadURL('dinkscope://local/index.html')
}
app.whenReady().then(() => {
  session.defaultSession.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (_request, done) => done({ cancel: true }),
  )
  const mainURL = 'dinkscope://local/index.html'
  session.defaultSession.setPermissionCheckHandler(
    (wc, permission, origin, details) =>
      permission === 'media' &&
      !!wc &&
      wc.getURL() === mainURL &&
      /^dinkscope:\/\/local\/?$/.test(origin) &&
      !details.embeddingOrigin &&
      ['audio', 'video'].includes(details.mediaType),
  )
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
    if (
      permission !== 'media' ||
      !wc ||
      wc.getURL() !== mainURL ||
      !details.isMainFrame ||
      details.requestingUrl !== mainURL ||
      details.mediaTypes?.length !== 1 ||
      !['video', 'audio'].includes(details.mediaTypes[0])
    )
      return cb(false)
    const owner = BrowserWindow.fromWebContents(wc)
    if (!owner || !owner.isFocused()) return cb(false)
    const camera = details.mediaTypes[0] === 'video'
    dialog
      .showMessageBox(owner, {
        type: 'question',
        buttons: ['取消', '允許這一次'],
        defaultId: 0,
        cancelId: 0,
        message: camera ? '允許 DinkScope 這次使用相機？' : '允許 DinkScope 使用麥克風錄製語音註記？',
        detail: camera
          ? '相機用於構圖檢查，或在即時陪練時分析一人的揮拍與回位。畫面只在本機處理，不錄影、不收音。停止或切到背景就會關閉相機。'
          : '只錄製這段註記。可在儲存紀錄之前移除。',
      })
      .then(
        ({ response }) => cb(response === 1 && !wc.isDestroyed() && wc.getURL() === mainURL),
        () => cb(false),
      )
  })
  protocol.handle('dinkscope', (req) => {
    const u = new URL(req.url)
    const file = resolve(root, '.' + decodeURIComponent(u.pathname))
    if (u.host !== 'local' || !file.startsWith(root + sep) || !['GET', 'HEAD'].includes(req.method))
      return new Response(null, { status: 403 })
    return net.fetch(pathToFileURL(join(file)).href)
  })
  open()
})
app.on('window-all-closed', () => app.quit())
