// 藝世錄保險小鎮的分身與排行榜 Worker。
// 部署時只從 process.env.CLOUDFLARE_API_TOKEN 讀憑證，不要把 token 寫進這個檔案，也不要印出來。
// 既有路徑：POST /avatar、GET /avatars、DELETE /avatar/:id、GET /health。
// 新增路徑：POST /score、GET /board、GET /census。D1 綁定名稱是 DB；沒有 D1 時用記憶體，重啟後會清掉。
// 已部署的排程是 cron「0 16 * * *」（台北時間每天 0 點）。scheduled 會刪掉 7 天沒更新的分身。這個檔案只對齊程式，不在這裡部署，也不讀取任何密鑰。

const BOARDS = {
  quiz: 5000,
  chest: 5000,
  streak: 400,
  verdict: 500,
  xp: 200000
};
const ROLES = { consumer: 1, agent: 1, broker: 1 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const memory = { avatars: new Map(), scores: new Map(), hits: new Map() };

function json(body, status, extra) {
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*" };
  if (extra) Object.keys(extra).forEach(function (key) { headers[key] = extra[key]; });
  return new Response(JSON.stringify(body), { status: status || 200, headers: headers });
}

function nicknameIssue(name) {
  const text = String(name || "").trim();
  if (text.length < 2 || text.length > 12) return "nickname_length";
  if (/https?:\/\/|www\./i.test(text)) return "nickname_url";
  if (/[^\s@]+@[^\s@]+\.[^\s@]+/.test(text) || text.indexOf("@") !== -1) return "nickname_email";
  if (/(?:\+?886|0\d)[\d\-\s]{7,}/.test(text)) return "nickname_phone";
  if (/(?:^|\s)line(?:\s|$)|line\s*(?:id|[:：@])/i.test(text)) return "nickname_line";
  if (/\.[a-z]{2,}\b/i.test(text)) return "nickname_domain";
  if (/[^\u3400-\u9fffA-Za-z0-9 _\-·．]/.test(text)) return "nickname_invalid_chars";
  return "";
}

function rateLimit(key) {
  const now = Date.now();
  const hit = memory.hits.get(key) || [];
  const kept = hit.filter(function (t) { return now - t < 60000; });
  if (kept.length >= 20) return false;
  kept.push(now);
  memory.hits.set(key, kept);
  return true;
}

function clampScore(kind, value) {
  const cap = BOARDS[kind];
  const n = Math.floor(Number(value));
  if (!isFinite(n) || n < 0) return 0;
  return Math.min(cap, n);
}

async function readJson(request) {
  try {
    const data = await request.json();
    return data && typeof data === "object" ? data : null;
  } catch (err) {
    return null;
  }
}

function avatarRow(raw) {
  if (!raw) return null;
  return {
    id: raw.id,
    nickname: raw.nickname,
    appearance: raw.appearance || { character: "client_m" },
    level: Math.max(1, Math.min(99, Number(raw.level) || 1)),
    zone: String(raw.zone || "town").slice(0, 32),
    x: Math.max(-10000, Math.min(10000, Math.round(Number(raw.x) || 0))),
    y: Math.max(-10000, Math.min(10000, Math.round(Number(raw.y) || 0))),
    last_seen: Number(raw.last_seen) || Date.now()
  };
}

async function saveAvatar(env, row) {
  if (env && env.DB) {
    await env.DB.prepare(
      "INSERT INTO avatars (id, nickname, appearance, level, zone, x, y, last_seen) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) ON CONFLICT(id) DO UPDATE SET nickname=?2, appearance=?3, level=?4, zone=?5, x=?6, y=?7, last_seen=?8"
    ).bind(row.id, row.nickname, JSON.stringify(row.appearance), row.level, row.zone, row.x, row.y, row.last_seen).run();
    return;
  }
  memory.avatars.set(row.id, row);
}

async function listAvatars(env, zone, limit) {
  if (env && env.DB) {
    const result = await env.DB.prepare(
      "SELECT id, nickname, appearance, level, zone, x, y, last_seen FROM avatars WHERE zone = ?1 AND last_seen > ?2 ORDER BY last_seen DESC LIMIT ?3"
    ).bind(zone, Date.now() - 7 * 86400000, limit).all();
    return (result.results || []).map(function (row) {
      let appearance = row.appearance;
      try { appearance = JSON.parse(row.appearance); } catch (err) { appearance = { character: "client_m" }; }
      return avatarRow(Object.assign({}, row, { appearance: appearance }));
    });
  }
  const rows = [];
  memory.avatars.forEach(function (row) {
    if (row.zone === zone && Date.now() - row.last_seen < 7 * 86400000) rows.push(row);
  });
  rows.sort(function (a, b) { return b.last_seen - a.last_seen; });
  return rows.slice(0, limit);
}

async function deleteAvatar(env, id) {
  if (env && env.DB) {
    await env.DB.prepare("DELETE FROM avatars WHERE id = ?1").bind(id).run();
  }
  memory.avatars.delete(id);
  memory.scores.delete(id);
  if (env && env.DB) await env.DB.prepare("DELETE FROM scores WHERE id = ?1").bind(id).run();
}

async function saveScore(env, row) {
  if (env && env.DB) {
    await env.DB.prepare(
      "INSERT INTO scores (id, nickname, role, level, quiz, chest, streak, verdict, xp, updated) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10) ON CONFLICT(id) DO UPDATE SET nickname=?2, role=?3, level=?4, quiz=?5, chest=?6, streak=?7, verdict=?8, xp=?9, updated=?10"
    ).bind(row.id, row.nickname, row.role, row.level, row.quiz, row.chest, row.streak, row.verdict, row.xp, row.updated).run();
    return;
  }
  memory.scores.set(row.id, row);
}

async function listBoard(env, kind) {
  const column = BOARDS[kind] ? kind : "xp";
  if (env && env.DB) {
    const sql = "SELECT id, nickname, role, level, " + column + " AS score FROM scores ORDER BY " + column + " DESC, updated DESC LIMIT 20";
    const result = await env.DB.prepare(sql).all();
    return result.results || [];
  }
  const rows = [];
  memory.scores.forEach(function (row) { rows.push(row); });
  rows.sort(function (a, b) { return (b[column] || 0) - (a[column] || 0); });
  return rows.slice(0, 20).map(function (row) {
    return { id: row.id, nickname: row.nickname, role: row.role, level: row.level, score: row[column] || 0 };
  });
}

async function census(env) {
  const counts = { consumer: 0, agent: 0, broker: 0 };
  if (env && env.DB) {
    const result = await env.DB.prepare(
      "SELECT role, COUNT(*) AS n FROM scores WHERE updated > ?1 GROUP BY role"
    ).bind(Date.now() - 7 * 86400000).all();
    (result.results || []).forEach(function (row) {
      if (ROLES[row.role]) counts[row.role] = Number(row.n) || 0;
    });
    return counts;
  }
  const seen = {};
  memory.scores.forEach(function (row) {
    if (Date.now() - row.updated > 7 * 86400000) return;
    if (!ROLES[row.role] || seen[row.id]) return;
    seen[row.id] = true;
    counts[row.role] += 1;
  });
  return counts;
}

async function purgeOldAvatars(env) {
  const cutoff = Date.now() - 7 * 86400000;
  if (env && env.DB) {
    await env.DB.prepare("DELETE FROM avatars WHERE last_seen < ?1").bind(cutoff).run();
    return;
  }
  memory.avatars.forEach(function (row, id) {
    if (!row || row.last_seen < cutoff) memory.avatars.delete(id);
  });
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(purgeOldAvatars(env));
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "GET,POST,DELETE,OPTIONS", "access-control-allow-headers": "content-type" } });
    }
    if (url.pathname === "/health") return json({ ok: true, service: "island-avatars", time: Date.now() });
    const ip = request.headers.get("cf-connecting-ip") || "local";
    if (!rateLimit(ip + " " + url.pathname)) return json({ ok: false, error: "rate_limit" }, 429, { "retry-after": "60" });

    if (url.pathname === "/avatar" && request.method === "POST") {
      const body = await readJson(request);
      if (!body || !UUID.test(String(body.id || ""))) return json({ ok: false, error: "bad_id" }, 400);
      const issue = nicknameIssue(body.nickname);
      if (issue) return json({ ok: false, error: issue }, 400);
      const appearance = body.appearance && typeof body.appearance === "object" ? { character: String(body.appearance.character || "client_m").slice(0, 24) } : { character: "client_m" };
      const row = avatarRow({
        id: String(body.id),
        nickname: String(body.nickname).trim(),
        appearance: appearance,
        level: body.level,
        zone: body.zone,
        x: body.x,
        y: body.y,
        last_seen: Date.now()
      });
      await saveAvatar(env, row);
      return json({ ok: true, avatar: row });
    }

    if (url.pathname === "/avatars" && request.method === "GET") {
      const zone = String(url.searchParams.get("zone") || "town").slice(0, 32);
      const limit = Math.max(1, Math.min(20, Number(url.searchParams.get("limit")) || 20));
      const avatars = await listAvatars(env, zone, limit);
      return json({ ok: true, avatars: avatars });
    }

    if (url.pathname.indexOf("/avatar/") === 0 && request.method === "DELETE") {
      const id = decodeURIComponent(url.pathname.slice("/avatar/".length));
      if (!UUID.test(id)) return json({ ok: false, error: "bad_id" }, 400);
      await deleteAvatar(env, id);
      return json({ ok: true });
    }

    if (url.pathname.indexOf("/score/") === 0 && request.method === "DELETE") {
      const id = decodeURIComponent(url.pathname.slice("/score/".length));
      if (!UUID.test(id)) return json({ ok: false, error: "bad_id" }, 400);
      memory.scores.delete(id);
      if (env && env.DB) await env.DB.prepare("DELETE FROM scores WHERE id = ?1").bind(id).run();
      return json({ ok: true });
    }

    if (url.pathname === "/score" && request.method === "POST") {
      const body = await readJson(request);
      if (!body || !UUID.test(String(body.id || ""))) return json({ ok: false, error: "bad_id" }, 400);
      const issue = nicknameIssue(body.nickname);
      if (issue) return json({ ok: false, error: issue }, 400);
      if (!ROLES[body.role]) return json({ ok: false, error: "bad_role" }, 400);
      const scores = body.scores && typeof body.scores === "object" ? body.scores : {};
      const row = {
        id: String(body.id),
        nickname: String(body.nickname).trim(),
        role: body.role,
        level: Math.max(1, Math.min(99, Math.floor(Number(body.level) || 1))),
        quiz: clampScore("quiz", scores.quiz),
        chest: clampScore("chest", scores.chest),
        streak: clampScore("streak", scores.streak),
        verdict: clampScore("verdict", scores.verdict),
        xp: clampScore("xp", scores.xp),
        updated: Date.now()
      };
      await saveScore(env, row);
      return json({ ok: true });
    }

    if (url.pathname === "/board" && request.method === "GET") {
      const kind = BOARDS[url.searchParams.get("kind")] ? url.searchParams.get("kind") : "xp";
      const rows = await listBoard(env, kind);
      return json({ ok: true, kind: kind, rows: rows.map(function (row) {
        return { nickname: String(row.nickname || "").slice(0, 12), role: ROLES[row.role] ? row.role : "consumer", level: row.level, score: row.score };
      }) });
    }

    if (url.pathname === "/census" && request.method === "GET") {
      return json({ ok: true, counts: await census(env) });
    }

    return json({ ok: false, error: "not_found", message: "Unknown endpoint." }, 404);
  }
};
