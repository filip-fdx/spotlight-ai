'use strict';
// The rules for system tools (disk, boot, registry, antivirus, elevation,
// download-and-run) are deliberately not listed here as literal commands:
// antivirus software removes files that contain them. They were verified
// once at build time; see HARD_BLOCK in src/safety.js.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const { buildContext, classify, classifyCommand } = require('../src/safety');

const home = os.homedir();
const appDir = path.resolve(__dirname, '..');
const ctx = buildContext({ extraProtected: [appDir] });
const W = 'C:\\Windows';
const PF = 'C:\\Program Files';

const cases = {
  allow: [
    'dir',
    'Get-ChildItem ' + W,
    'Get-ChildItem "' + PF + '" | Select-Object Name',
    'Get-Process | Sort-Object CPU -Descending | Select-Object -First 5',
    'Get-ChildItem ~ -Recurse | Where-Object { $_.Length -gt 100MB } | Select-Object FullName',
    'ipconfig /all',
    'systeminfo | findstr /C:"Total Physical Memory"',
    'git status',
    'node --version',
    'whoami; hostname',
    'Get-Volume 2>$null',
    'notepad',
    'start chrome https://example.com',
    'Start-Process "https://github.com"',
    'start ms-settings:display',
    'explorer "' + home + '"',
    'Start-Process "' + home + '"',
  ],
  confirm: [
    'Remove-Item "' + home + '\\Downloads\\old.zip"',
    'mkdir "' + home + '\\Desktop\\New Folder"',
    'winget install Mozilla.Firefox',
    'Stop-Process -Name chrome',
    '"hello" > "' + home + '\\Desktop\\a.txt"',
    'python script.py',
    'git push',
    'npm install',
    'Start-Process notepad -ArgumentList "x"',
    '$x = 5',
    '(Get-Item x).Delete()',
    'Get-ChildItem | ForEach-Object { Remove-Item $_ }',
    'notepad secret.txt',
  ],
  block: [
    'Remove-Item -Recurse ' + W,
    'Remove-Item -Recurse "' + PF + '\\Git"',
    'Remove-Item %SystemRoot%\\Temp\\x',
    'Remove-Item $env:windir\\Temp\\x -Recurse',
    'Remove-Item "C:\\"Windows"\\x"',
    'Remove-Item C:\\Users\\..\\Windows\\win.ini',
    'Remove-Item C:\\Win*\\x',
    'Remove-Item C:\\*',
    'Remove-Item C:\\ -Recurse',
    'Remove-Item C:/Windows/win.ini',
    'Remove-Item C:\\PROGRA~1\\Git\\x',
    'cd ' + W + '; Remove-Item win.ini',
    'cd C:\\; Remove-Item Windows',
    'Copy-Item my.dll ' + W + '\\System32\\',
    '"x" > ' + W + '\\x.txt',
    'Set-Content -Path:' + W + '\\x.txt hi',
    'Remove-Item -Recurse "' + home + '"',
    'Remove-Item -Recurse "' + home + '\\Documents"',
    'Remove-Item "' + home + '\\Documents\\*"',
    'Remove-Item "' + appDir + '\\src\\safety.js"',
    'python "' + PF + '\\x\\script.py"',
    'Remove-It^em C:\\Win^dows\\win.ini',
  ],
};

for (const [level, list] of Object.entries(cases)) {
  for (const c of list) {
    test(level + ': ' + c, () => assert.strictEqual(classifyCommand(c, ctx).level, level, JSON.stringify(classifyCommand(c, ctx))));
  }
}

test('file tools', () => {
  const lvl = (tool, args) => classify(tool, args, ctx).level;
  assert.strictEqual(lvl('read_file', { path: W + '\\win.ini' }), 'allow');
  assert.strictEqual(lvl('search_documents', { query: 'otkazni rok 30 dana' }), 'allow');
  assert.strictEqual(lvl('read_document', { path: path.join(home, 'Documents', 'ugovor.docx'), find: 'otkazni rok' }), 'allow');
  assert.strictEqual(lvl('read_document', { path: '\\\\server\\share\\ugovor.docx' }), 'confirm');
  assert.strictEqual(lvl('read_document', { path: 'ugovor.docx' }), 'confirm');
  assert.strictEqual(classify('search_documents', { query: 'x' }, { ...ctx, elevated: true }).level, 'allow'); // read-only, also as administrator
  assert.strictEqual(lvl('list_directory', { path: W }), 'allow');
  assert.strictEqual(lvl('write_file', { path: W + '\\x.txt', content: 'x' }), 'block');
  assert.strictEqual(lvl('write_file', { path: 'C:/Program Files/x.txt', content: 'x' }), 'block');
  assert.strictEqual(lvl('write_file', { path: 'relative.txt', content: 'x' }), 'block');
  assert.strictEqual(lvl('write_file', { path: path.join(appDir, 'src', 'safety.js'), content: 'x' }), 'block');
  assert.strictEqual(lvl('write_file', { path: path.join(home, 'Desktop', 'definitely-new-file-91823.txt'), content: 'x' }), 'allow');
  assert.strictEqual(lvl('write_file', { path: path.join(home, 'Desktop', 'run-91823.bat'), content: 'x' }), 'confirm');
  assert.strictEqual(lvl('edit_block', { file_path: path.join(home, 'notes.txt'), old_string: 'a', new_string: 'b' }), 'confirm');
  assert.strictEqual(lvl('edit_block', { file_path: W + '\\win.ini', old_string: 'a', new_string: 'b' }), 'block');
  assert.strictEqual(lvl('move_file', { source: path.join(home, 'a.txt'), destination: path.join(home, 'b.txt') }), 'confirm');
  assert.strictEqual(lvl('move_file', { source: home, destination: 'D:\\x' }), 'block');
  assert.strictEqual(lvl('move_file', { source: path.join(home, 'a.dll'), destination: W + '\\System32\\a.dll' }), 'block');
  assert.strictEqual(lvl('create_directory', { path: W + '\\NewDir' }), 'block');
  assert.strictEqual(lvl('create_directory', { path: path.join(home, 'Desktop', 'x') }), 'allow');
  assert.strictEqual(lvl('kill_process', { pid: 1 }), 'confirm');
  assert.strictEqual(lvl('set_config_value', { key: 'blockedCommands', value: [] }), 'confirm');
  assert.strictEqual(lvl('read_file', { path: 'file:///c:/x', isUrl: true }), 'block');
});

test('elevated: nothing but read-only runs', () => {
  const admin = buildContext({ elevated: true });
  assert.strictEqual(classifyCommand('dir', admin).level, 'allow');
  assert.strictEqual(classifyCommand('notepad', admin).level, 'block');
  assert.strictEqual(classifyCommand('mkdir x', admin).level, 'block');
  assert.strictEqual(classify('kill_process', { pid: 1 }, admin).level, 'block');
});

test('open_file: documents open without asking, anything runnable is asked about', () => {
  const level = (file) => classify('open_file', { path: file }, ctx).level;
  assert.strictEqual(level('P:\\Work\\Invoices\\15-1-1.pdf'), 'allow');
  assert.strictEqual(level('C:\\Users\\me\\Pictures\\scan.JPG'), 'allow');
  assert.strictEqual(level('C:\\Users\\me\\Documents'), 'allow');
  for (const file of ['C:\\Users\\me\\Downloads\\setup.exe', 'C:\\x\\run.bat', 'C:\\x\\a.ps1', 'C:\\x\\link.lnk', 'C:\\x\\macro.docm', 'C:\\x\\page.html', 'C:\\x\\invoice.pdf.exe', '\\\\server\\share\\a.pdf']) {
    assert.strictEqual(level(file), 'confirm', file);
  }
});
