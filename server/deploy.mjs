// ランキングAPIを Cloudflare に公開する。D1がなければ作り、テーブルを最新にしてから公開する
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
const NAME = 'goal-breaker', OUT = 'server/wrangler.generated.toml', origins = process.env.ALLOWED_ORIGINS;
if (!/^https:\/\/[a-z0-9.,:/-]+$/.test(origins || '')) throw new Error('ALLOWED_ORIGINS がありません');
const run = (args, capture) => execFileSync('npx', ['--yes', 'wrangler@4.177.0', ...args], { encoding: 'utf8', stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'] });
const find = () => { const s = run(['d1', 'list', '--json'], true); return JSON.parse(s.slice(s.indexOf('['))).find((d) => d.name === NAME)?.uuid; };
let id = find();
if (!id) { run(['d1', 'create', NAME]); id = find(); }
if (!id) throw new Error('D1データベースを作成できませんでした');
writeFileSync(OUT, readFileSync('server/wrangler.toml', 'utf8').replace(/^ALLOWED_ORIGINS = .*$/m, `ALLOWED_ORIGINS = "${origins}"`).replace(/^database_id = .*$/m, `database_id = "${id}"`));
run(['d1', 'migrations', 'apply', NAME, '--remote', '-c', OUT]);
run(['deploy', '-c', OUT]);
