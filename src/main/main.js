import { app } from 'electron';
import { LooseGoose } from './app.js';

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let goose = null;
  if (process.platform === 'darwin') app.dock?.hide(); // lives in the menu bar only
  if (process.platform === 'win32') app.setAppUserModelId('com.loosegoose.app');
  app.on('second-instance', () => goose?.openSettings());
  app.on('activate', () => goose?.openSettings());
  app.on('window-all-closed', () => {}); // keep walking when settings closes
  app.on('before-quit', () => goose?.stop());
  app.whenReady().then(() => {
    goose = new LooseGoose();
    goose.start();
  });
}
