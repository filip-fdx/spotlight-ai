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

test('web search: short search words go out, long or multi-line ones are shown first', () => {
  for (const kind of [undefined, 'news']) {
    assert.strictEqual(classify('web_search', { query: 'Champions League results', kind }, ctx).level, 'allow');
    assert.strictEqual(classify('web_search', { query: 'x'.repeat(201), kind }, ctx).level, 'confirm');
    assert.strictEqual(classify('web_search', { query: 'first line\nsecond line', kind }, ctx).level, 'confirm');
  }
});

test('web search: words that came from the PC are shown first, the user\'s own words are not', () => {
  const { pcWords } = require('../src/safety');
  const call = (id, name) => ({ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name, arguments: '{}' } }] });
  const result = (id, content) => ({ role: 'tool', tool_call_id: id, content });
  const contract = 'Service agreement between Northwind Traders and Ms Marta Kowalczyk, client number 4471-KX, phone 0915551234, marta.k@northwind.example. The contract has a notice period of 30 days and the price is 1250 EUR.';
  const read = [
    { role: 'user', content: 'what does my newest contract say about notice' },
    call('c1', 'read_document'),
    result('c1', contract),
  ];
  const withCtx = (history) => ({ ...ctx, conversation: () => history });
  const level = (query, history) => classify('web_search', { query }, withCtx(history)).level;

  // ordinary words, also ones the document happens to contain, go out
  assert.strictEqual(level('contract notice period law', read), 'allow');
  assert.strictEqual(level('typical notice period 30 days service agreement', read), 'allow');
  // names, codes, long numbers and addresses from the document are shown first
  assert.deepStrictEqual(pcWords('Northwind Traders reviews', read), { words: ['Northwind', 'Traders'], from: 'files' });
  assert.strictEqual(level('Northwind Traders reviews', read), 'confirm');
  assert.strictEqual(level('northwind traders reviews', read), 'confirm'); // however the model writes them
  assert.strictEqual(level('who is Marta Kowalczyk', read), 'confirm');
  assert.strictEqual(level('client 4471-KX', read), 'confirm');
  assert.strictEqual(level('whose number is 0915551234', read), 'confirm');
  assert.strictEqual(level('marta.k@northwind.example', read), 'confirm');
  assert.match(classify('web_search', { query: 'Northwind Traders reviews' }, withCtx(read)).reason, /from your files.*Northwind/);

  // what the user typed themselves is theirs to search, also later in the conversation
  const asked = [...read, { role: 'user', content: 'look up Northwind Traders for me' }];
  assert.strictEqual(level('Northwind Traders reviews', asked), 'allow');
  assert.strictEqual(level('Northwind Traders Marta Kowalczyk', asked), 'confirm');

  // results from the web are not from the PC
  const web = [{ role: 'user', content: 'any news about the harbour' }, call('w1', 'web_search'), result('w1', '1. Storm closes Port Hadley harbour\n   Coast Radio')];
  assert.strictEqual(level('Port Hadley harbour storm', web), 'allow');

  // a file name found on the PC
  const files = [{ role: 'user', content: 'find my tax papers' }, call('f1', 'find_files'), result('f1', 'C:\\Users\\me\\Documents\\Kowalczyk_Tax_2025_XK-9912.pdf')];
  assert.strictEqual(level('XK-9912 form', files), 'confirm');
  assert.strictEqual(level('tax form deadline', files), 'allow');

  // a picture of the screen: names and codes the user did not type may come from it
  const snip = [{ role: 'user', content: [{ type: 'text', text: 'where can I buy this' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] }];
  assert.deepStrictEqual(pcWords('Sony WH-1000XM5 price', snip), { words: ['Sony', 'WH-1000XM5'], from: 'screen' });
  assert.strictEqual(level('Sony WH-1000XM5 price', snip), 'confirm');
  assert.strictEqual(level('where to buy headphones', snip), 'allow');
  const looked = [{ role: 'user', content: 'what is this error' }, call('s1', 'look_at_screen'), result('s1', 'Took a picture of the "Setup" window. It is attached in the next message.')];
  assert.strictEqual(level('error 0x80070057 Setup', looked), 'confirm');

  // nothing read, no picture: the model's own words go out
  assert.strictEqual(level('Sony WH-1000XM5 price', [{ role: 'user', content: 'how much are the sony xm5 headphones' }]), 'allow');
  assert.deepStrictEqual(pcWords('anything', undefined), { words: [], from: 'screen' });
});
