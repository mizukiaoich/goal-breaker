CREATE TABLE players (
  player_id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  nickname TEXT NOT NULL,
  total INTEGER NOT NULL DEFAULT 0,   -- 各ステージの自己ベストの合計
  cleared INTEGER NOT NULL DEFAULT 0, -- 記録のあるステージ数
  total_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX players_total ON players(total DESC, total_at);

CREATE TABLE scores (
  stage INTEGER NOT NULL,
  player_id TEXT NOT NULL REFERENCES players(player_id),
  score INTEGER NOT NULL,
  achieved_at INTEGER NOT NULL,
  PRIMARY KEY (stage, player_id)
) WITHOUT ROWID;
CREATE INDEX scores_order ON scores(stage, score DESC, achieved_at);
CREATE INDEX scores_player ON scores(player_id);
