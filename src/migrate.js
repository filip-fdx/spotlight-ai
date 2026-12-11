'use strict';
/**
 * The app used to be called "LM Spotlight", and Electron names its data folder
 * after the app. This carries the old folder over once, so a rename does not
 * lose the settings, the saved LM Studio token or the activity log.
 *
 * The token needs care: it is encrypted with a key that Electron keeps in the
 * data folder's "Local State" file, so that file has to come along or the saved
 * token could no longer be read.
 */
const fs = require('fs');
const path = require('path');

const KEEP = ['config.json', 'activity.log', 'activity.log.old', 'Local State'];

/**
 * @param {string} appData  the folder that holds per-app data folders (%APPDATA%)
 * @param {string} oldName  previous app name
 * @param {string} newName  current app name
 * @returns {'none'|'already'|'moved'|'copied'|'failed'}
 */
function migrateUserData(appData, oldName, newName) {
  const from = path.join(appData, oldName);
  const to = path.join(appData, newName);
  try {
    if (!fs.existsSync(path.join(from, 'config.json'))) return 'none';
    if (fs.existsSync(path.join(to, 'config.json'))) return 'already';
    if (!fs.existsSync(to)) {
      try {
        fs.renameSync(from, to); // the whole folder, when nothing has it open
        return 'moved';
      } catch {
        // The old copy of the app is probably still running: fall through and copy what matters.
      }
    }
    fs.mkdirSync(to, { recursive: true });
    for (const name of KEEP) {
      const source = path.join(from, name);
      if (fs.existsSync(source)) fs.copyFileSync(source, path.join(to, name));
    }
    return 'copied';
  } catch {
    return 'failed';
  }
}

module.exports = { migrateUserData };
