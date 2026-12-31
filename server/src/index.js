// ゴールブレイカーのランキングAPI(Cloudflare Workers + D1)
import { checkNickname } from './nickname.js';
import { MAX_SCORES } from './stages.generated.js'; // ステージごとの理論上の最高点(server/build-stages.mjs が index.html から作る)

const TOP = 100, CACHE_MS = 10000, cache = new Map();
class HttpError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } }
const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');

async function readJson(req) {
  const t = await req.text(); if (t.length > 8192) throw new HttpError(413, 'too_large', '送信内容が大きすぎます。');
  try { const v = JSON.parse(t); if (v && typeof v === 'object') return v; } catch { /* 下で共通のエラーにする */ }
  throw new HttpError(400, 'bad_json', '送信内容を読み取れませんでした。');
}
function nick(raw) { const c = checkNickname(raw); if (!c.ok) throw new HttpError(400, 'bad_nickname', c.message); return c.name; }
async function who(req, db, required) {
  const m = /^Bearer ([0-9a-f]{32})\.([0-9a-f]{64})$/.exec(req.headers.get('authorization') || '');
  const p = m && await db.prepare('SELECT player_id, nickname, token_hash FROM players WHERE player_id = ?').bind(m[1]).first();
  if (p && p.token_hash === await sha256(m[2])) return p;
  if (required) throw new HttpError(401, 'unauthorized', 'プレイヤー情報を確認できませんでした。もう一度登録してください。');
  return null;
}

async function register(db, body, now) {
  const nickname = nick(body.nickname), id = hex(16), secret = hex(32);
  await db.prepare('INSERT INTO players (player_id, token_hash, nickname, created_at) VALUES (?, ?, ?, ?)').bind(id, await sha256(secret), nickname, now).run();
  return { nickname, token: `${id}.${secret}` };
}
async function rename(db, player, body) {
  const nickname = nick(body.nickname);
  await db.prepare('UPDATE players SET nickname = ? WHERE player_id = ?').bind(nickname, player.player_id).run();
  cache.clear(); return { nickname };
}

// 点数は端末の申告。ルール上ありえない値だけを拒否する(自然な範囲の偽装までは防げない)
function valid(s) {
  const max = MAX_SCORES[s?.stage - 1];
  return Number.isInteger(s?.stage) && max > 0 && Number.isInteger(s.score) && s.score >= 3000 && s.score % 10 === 0
    && Number.isFinite(s.time) && s.time >= 4 && s.score <= max - (s.missed ? 5000 : 0);
}
async function submit(db, player, body, now) {
  const list = Array.isArray(body.scores) ? body.scores : [];
  if (!list.length || list.length > MAX_SCORES.length) throw new HttpError(400, 'bad_scores', '記録の形式が正しくありません。');
  const id = player.player_id, ok = list.filter(valid), rejected = list.filter((s) => !valid(s)).map((s) => s?.stage ?? null);
  if (ok.length) {
    // batch は1つのトランザクション。自己ベストを超えたときだけ書き換え、合計を計算し直す
    const r = await db.batch(ok.map((s) => db.prepare(`INSERT INTO scores (stage, player_id, score, achieved_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (stage, player_id) DO UPDATE SET score = excluded.score, achieved_at = excluded.achieved_at WHERE excluded.score > scores.score`).bind(s.stage, id, s.score, now)));
    if (r.some((x) => x.meta.changes > 0)) {
      await db.prepare(`UPDATE players SET total = (SELECT SUM(score) FROM scores WHERE player_id = ?1), cleared = (SELECT COUNT(*) FROM scores WHERE player_id = ?1), total_at = ?2 WHERE player_id = ?1`).bind(id, now).run();
      cache.clear();
    }
  }
  const stages = {};
  for (const s of ok) stages[s.stage] = await myStage(db, s.stage, id);
  return { stages, total: await myTotal(db, id), rejected };
}

const myStage = (db, stage, id) => db.prepare(`SELECT s.score, 1 + (SELECT COUNT(*) FROM scores o WHERE o.stage = s.stage AND o.score > s.score) AS rank FROM scores s WHERE s.stage = ? AND s.player_id = ?`).bind(stage, id).first();
const myTotal = (db, id) => db.prepare(`SELECT p.total AS score, p.cleared, 1 + (SELECT COUNT(*) FROM players o WHERE o.total > p.total) AS rank FROM players p WHERE p.player_id = ? AND p.total > 0`).bind(id).first();
async function board(db, stage, player, now) { // stage 0 = 全ステージ合計
  let c = cache.get(stage);
  if (!c || now - c.at > CACHE_MS) {
    const q = stage ? db.prepare('SELECT s.player_id, p.nickname, s.score FROM scores s JOIN players p USING (player_id) WHERE s.stage = ? ORDER BY s.score DESC, s.achieved_at LIMIT ?').bind(stage, TOP)
      : db.prepare('SELECT player_id, nickname, total AS score, cleared FROM players WHERE total > 0 ORDER BY total DESC, total_at LIMIT ?').bind(TOP);
    let rank = 0, prev = null;
    const rows = (await q.all()).results.map((r, i) => { if (r.score !== prev) { rank = i + 1; prev = r.score; } return { ...r, rank }; }); // 同点は同順位
    cache.set(stage, c = { at: now, rows });
  }
  const me = player && await (stage ? myStage(db, stage, player.player_id) : myTotal(db, player.player_id));
  return { stage, stageCount: MAX_SCORES.length, me: me ? { ...me, nickname: player.nickname } : null,
    top: c.rows.map(({ player_id, ...r }) => (player_id === player?.player_id ? { ...r, mine: true } : r)) };
}

async function route(req, env, now) {
  const { pathname: p } = new URL(req.url), db = env.DB, rl = env[req.method === 'GET' ? 'RL_READ' : 'RL_WRITE'];
  if (rl && !(await rl.limit({ key: req.headers.get('cf-connecting-ip') || 'local' })).success) throw new HttpError(429, 'rate_limited', 'アクセスが多すぎます。1分ほど待ってからお試しください。');
  switch (`${req.method} ${p}`) {
    case 'GET /api/health': await db.prepare('SELECT 1 FROM players LIMIT 1').first(); return { ok: true };
    case 'POST /api/players': return register(db, await readJson(req), now);
    case 'PATCH /api/players/me': return rename(db, await who(req, db, true), await readJson(req));
    case 'POST /api/scores': return submit(db, await who(req, db, true), await readJson(req), now);
    case 'GET /api/rankings/total': return board(db, 0, await who(req, db, false), now);
  }
  const m = req.method === 'GET' && /^\/api\/rankings\/stage\/(\d{1,3})$/.exec(p);
  if (m && MAX_SCORES[m[1] - 1]) return board(db, +m[1], await who(req, db, false), now);
  throw new HttpError(404, 'not_found', '見つかりません。');
}
export default {
  async fetch(req, env) {
    const origin = req.headers.get('origin'), allowed = (env.ALLOWED_ORIGINS || '').split(',').includes(origin);
    const h = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', vary: 'Origin' };
    if (allowed) Object.assign(h, { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS', 'access-control-max-age': '86400' });
    const send = (body, status = 200) => new Response(body && JSON.stringify(body), { status, headers: h });
    if (origin && !allowed) return send({ error: 'origin', message: 'このサイトからは利用できません。' }, 403);
    if (req.method === 'OPTIONS') return send(null, 204);
    try { return send(await route(req, env, Date.now())); } catch (e) {
      if (e instanceof HttpError) return send({ error: e.code, message: e.message }, e.status);
      console.error(e); return send({ error: 'server', message: 'サーバーでエラーが起きました。時間をおいて試してください。' }, 500);
    }
  }
};
