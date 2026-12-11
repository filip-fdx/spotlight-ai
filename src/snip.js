'use strict';
/**
 * Area selection ("snip"): freeze the screen, let the user drag a rectangle,
 * and hand the cut-out picture to the app.
 *
 * The screen is photographed once at full resolution, then shown in a window
 * that covers the whole display, dimmed. What the user selects is cut out of
 * that same photograph, so the result is exactly what they saw. The picture is
 * kept in memory only.
 */
const { BrowserWindow, desktopCapturer, ipcMain, screen } = require('electron');
const path = require('path');

const MAX_SIDE = 1600; // larger selections are scaled down; small models gain nothing from more pixels
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param {object} o
 * @param {() => Promise<void>|void} o.prepare        hide the app's own windows before the screen is photographed
 * @param {(image:{url:string,width:number,height:number}) => void} o.onSnip
 * @param {() => void} [o.onClose]                    the selection ended (also called just before onSnip)
 * @param {(line:string) => void} o.log
 */
function createSnipper({ prepare, onSnip, onClose, log }) {
  let overlay = null;
  let shot = null;
  let display = null;
  let busy = false;

  function close() {
    const w = overlay;
    overlay = null;
    shot = null;
    busy = false;
    if (onClose) onClose(); // selection over, whether something was selected or not
    if (w && !w.isDestroyed()) w.destroy();
  }

  async function start() {
    if (busy) return;
    busy = true;
    try {
      await prepare();
      await sleep(260); // let the bar finish its closing animation, so it is not in the photograph
      display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      const factor = display.scaleFactor || 1;
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: Math.round(display.size.width * factor), height: Math.round(display.size.height * factor) },
      });
      const source = sources.find((s) => s.display_id === String(display.id)) || sources[0];
      if (!source || source.thumbnail.isEmpty()) throw new Error('the screen could not be captured');
      shot = source.thumbnail;

      overlay = new BrowserWindow({
        ...display.bounds,
        show: false,
        frame: false,
        resizable: false,
        movable: false,
        minimizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        enableLargerThanScreen: true,
        backgroundColor: '#000000',
        webPreferences: {
          preload: path.join(__dirname, 'snip-preload.js'),
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
        },
      });
      overlay.setAlwaysOnTop(true, 'screen-saver'); // above the taskbar
      overlay.setMenu(null);
      overlay.setBounds(display.bounds);
      overlay.on('closed', () => { overlay = null; shot = null; busy = false; });
      overlay.on('blur', close); // clicking another screen or Alt+Tab cancels
      await overlay.loadFile(path.join(__dirname, '..', 'renderer', 'snip.html'));
      if (!overlay) return;
      overlay.webContents.send('snip-image', `data:image/jpeg;base64,${shot.toJPEG(92).toString('base64')}`);
    } catch (err) {
      log(`[${new Date().toISOString()}] area selection failed: ${err.message}`);
      close();
    }
  }

  // The page has drawn the photograph: only now show the window, so there is no black flash.
  ipcMain.on('snip-ready', () => {
    if (overlay && !overlay.isDestroyed()) {
      overlay.show();
      overlay.focus();
    }
  });
  ipcMain.on('snip-cancel', close);
  ipcMain.on('snip-done', (_e, rect) => {
    if (!overlay || !shot || !rect) return close();
    try {
      const size = shot.getSize();
      const k = size.width / display.bounds.width; // page pixels -> photograph pixels
      const x = Math.max(0, Math.round(rect.x * k));
      const y = Math.max(0, Math.round(rect.y * k));
      const width = Math.min(size.width - x, Math.round(rect.w * k));
      const height = Math.min(size.height - y, Math.round(rect.h * k));
      if (width < 8 || height < 8) return close();
      let picture = shot.crop({ x, y, width, height });
      if (Math.max(width, height) > MAX_SIDE) {
        picture = width >= height ? picture.resize({ width: MAX_SIDE, quality: 'best' }) : picture.resize({ height: MAX_SIDE, quality: 'best' });
      }
      const final = picture.getSize();
      const image = { url: `data:image/jpeg;base64,${picture.toJPEG(90).toString('base64')}`, width: final.width, height: final.height };
      close();
      onSnip(image);
    } catch (err) {
      log(`[${new Date().toISOString()}] area selection failed: ${err.message}`);
      close();
    }
  });

  return { start, cancel: close };
}

module.exports = { createSnipper };
