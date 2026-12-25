// 把 bhcs-system 的 firestore.rules 複製成測試用的複本 test/fixtures/bhcs-firestore.rules（加上來源分支、commit 的註記）。
// 正式規則（source of truth）一律在 bhcs-system；這裡的複本只給 Firestore Emulator 測試用。
//   node tools/sync-rules-fixture.cjs <bhcs-system 資料夾> [分支或 commit]          複製（沒給分支／commit＝資料夾現在的檔案）
//   node tools/sync-rules-fixture.cjs --check <bhcs-system 資料夾> [分支或 commit]  比對（不一樣就失敗）
// 給了分支或 commit 就用 git show <它>:firestore.rules 讀（不用切換 bhcs-system 的分支）；例：origin/vocab-class-isolation-rules。
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const args = process.argv.slice(2), check = args[0] === '--check', [dir, ref] = check ? args.slice(1) : args;
if (!dir) { console.error('usage: node tools/sync-rules-fixture.cjs [--check] <bhcs-system dir> [branch or commit]'); process.exit(2); }
const out = path.join(__dirname, '..', 'test', 'fixtures', 'bhcs-firestore.rules');
const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' });
const rules = ref ? git('show', `${ref}:firestore.rules`) : fs.readFileSync(path.join(dir, 'firestore.rules'), 'utf8');
const HEADER = /^(\/\/.*\n){4}/;
if (check) {
  const body = fs.readFileSync(out, 'utf8').replace(HEADER, '');
  if (body !== rules) { console.error(`test/fixtures/bhcs-firestore.rules differs from ${dir} ${ref || '(working tree)'} firestore.rules — run node tools/sync-rules-fixture.cjs ${dir}${ref ? ' ' + ref : ''}`); process.exit(1); }
  console.log('rules fixture matches ' + dir + (ref ? ' ' + ref : ''));
} else {
  let rev = 'unknown', branch = '';
  try {
    rev = git('rev-parse', '--short', (ref || 'HEAD') + '^{commit}').trim();
    branch = ref ? ref.replace(/^origin\//, '') : git('rev-parse', '--abbrev-ref', 'HEAD').trim();
  } catch {}
  const head = [
    '// 測試用的複本，不是正式規則。正式規則（source of truth）在 YenYu-bot/bhcs-system 的 firestore.rules；',
    `// 這份照 bhcs-system 分支 ${branch || '?'} 的 commit ${rev} 原樣複製（tools/sync-rules-fixture.cjs），`,
    '// 只給 test/platform-firestore.emu.cjs 在 Firestore Emulator 上用（專案 ID 一律 demo-…，不會連到正式專案）。',
    '// 規則改了要重新複製：node tools/sync-rules-fixture.cjs <bhcs-system 資料夾> [分支或 commit]；比對：加 --check。',
  ].join('\n') + '\n';
  fs.writeFileSync(out, head + rules);
  console.log('wrote ' + path.relative(process.cwd(), out) + ' from ' + (branch || '?') + ' ' + rev);
}
