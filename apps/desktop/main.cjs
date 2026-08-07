/**
 * Electron shell.
 *
 * There is no desktop-specific application code here, and that is the point:
 * the main process starts the SAME Express server the cloud runs, points it at
 * a SQLite file under the user's app-data directory, and opens a window on it.
 *
 * This is why the API is a plain Node server rather than a framework with its
 * own runtime assumptions — "instantly exportable to desktop" only stays true
 * if the desktop host is a thin wrapper rather than a port.
 */
const { app, BrowserWindow, shell } = require('electron')
const path = require('node:path')

const isDev = !app.isPackaged

const apiEntry = isDev
  ? path.join(__dirname, '../../packages/api/dist/server.mjs')
  : path.join(process.resourcesPath, 'api/server.mjs')

const staticDir = isDev
  ? path.join(__dirname, '../web/dist')
  : path.join(process.resourcesPath, 'web')

let handle = null

async function boot() {
  process.env.STARFRAME_DB = path.join(app.getPath('userData'), 'starframe.db')
  process.env.STARFRAME_STATIC = staticDir
  process.env.PORT = '0' // let the OS pick, so two copies never collide

  const { startServer } = await import(`file://${apiEntry}`)
  handle = await startServer({ port: 0, staticDir })

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    backgroundColor: '#121212',
    titleBarStyle: 'hiddenInset',
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  })

  // External links leave the app rather than replacing the studio with a web page.
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  await win.loadURL(handle.url)
}

app.whenReady().then(boot).catch((err) => {
  console.error('failed to start Starframe:', err)
  app.quit()
})

app.on('window-all-closed', async () => {
  if (handle) await handle.close()
  if (process.platform !== 'darwin') app.quit()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) void boot()
})
