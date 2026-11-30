-- 給既有的 island-avatars D1 補表。不要在這個檔案放 token。
CREATE TABLE IF NOT EXISTS scores (
  id TEXT PRIMARY KEY,
  nickname TEXT NOT NULL,
  role TEXT NOT NULL,
  level INTEGER NOT NULL,
  quiz INTEGER NOT NULL,
  chest INTEGER NOT NULL,
  streak INTEGER NOT NULL,
  verdict INTEGER NOT NULL,
  xp INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
