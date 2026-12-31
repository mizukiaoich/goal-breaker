# ゴールブレイカー

サッカー×ブロック崩しのブラウザゲーム。ゲーム本体は `index.html` 1つで、GitHub Pages が公開します。ランキングは `server/`(Cloudflare Workers + D1 の無料枠)です。

## ランキングを有効にする

1. Cloudflare で API トークンを作る。テンプレート「Edit Cloudflare Workers」に、権限 **Account / D1 / Edit** を加える。
2. このリポジトリの Settings → Secrets and variables → Actions に Secret を2つ登録する:`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`
3. Actions →「ランキングAPIを公開」→ Run workflow

トークンをファイルに書かないこと。APIの場所は `index.html` の `ranking: { api: ... }` です。

## ランキングの決まり

- 対象はステージをクリアした記録。ステージごとに自己ベスト1件を残し、合計は全ステージの自己ベストの和。同点は同順位。
- 点数は端末からの申告です。サーバーは理論上の最高点を超える値などを拒否しますが、自然な範囲の偽装までは防げません。
- 不正な記録は Cloudflare の D1 の画面から消せます。`DELETE FROM scores WHERE player_id='…'; DELETE FROM players WHERE player_id='…';`
