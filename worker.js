// Blog réservé : /blog et /blog-* demandent un mot de passe ; le reste du site est servi tel quel.
const PASS_HASH = "479977e5199ec7229d50c4098bcfff6cbcea6d89753b5660d7e566fd0b4ce897";
const COOKIE = "blog_acces";

async function sha256(text) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Pages du blog libres, sans mot de passe : la liste des articles (visible par les moteurs de recherche)
// et toute la partie Musique (histoire du jazz, modes, cycle des quintes, tonalités). Les articles sur la voix restent protégés.
const BLOG_PUBLIC = new Set(["/blog", "/blog/", "/blog.html", "/blog-histoire-du-jazz", "/blog-histoire-du-jazz/", "/blog-histoire-du-jazz.html", "/blog-arcade-des-modes", "/blog-arcade-des-modes/", "/blog-arcade-des-modes.html", "/blog-cycle-des-quintes", "/blog-cycle-des-quintes/", "/blog-cycle-des-quintes.html", "/blog-tonalites", "/blog-tonalites/", "/blog-tonalites.html"]);

function isBlog(path) {
  if (BLOG_PUBLIC.has(path)) return false;
  return path === "/blog" || path === "/blog/" || path === "/blog.html" || path.startsWith("/blog-");
}

function loginPage(error) {
  const msg = error ? '<p class="err">Ce n\'est pas le bon mot de passe. Réessaie.</p>' : "";
  const html = `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>Blog réservé · Roderick Vélings</title><link rel="icon" href="/favicon.svg">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#101f3d;color:#eef1f5;font:19px/1.55 Karla,system-ui,sans-serif}
main{width:min(92vw,520px);box-sizing:border-box;background:#fff;color:#101f3d;border-radius:20px;padding:clamp(28px,6vw,48px);box-shadow:0 24px 60px rgba(0,0,0,.35)}
h1{margin:0 0 12px;font:500 2.1rem/1.15 Georgia,serif}p{margin:0 0 24px;color:#4a5570}
label{display:block;font-weight:700;margin-bottom:8px}input{width:100%;box-sizing:border-box;padding:15px 16px;border:1px solid #c9d1de;border-radius:12px;font:inherit}
button{margin-top:18px;width:100%;padding:15px;border:0;border-radius:999px;background:#1a7a56;color:#fff;font:700 1.1rem Karla,system-ui,sans-serif;cursor:pointer}
.err{color:#b4553a;font-weight:700}a{color:#22488a}</style></head>
<body><main><h1>Le blog est réservé</h1><p>Les articles sont réservés à mes élèves. Entre le mot de passe que je t'ai donné.</p>${msg}
<form method="post"><label for="mdp">Mot de passe</label><input id="mdp" name="motdepasse" type="password" autocomplete="current-password" required autofocus>
<button type="submit">Entrer</button></form><p style="margin:18px 0 0;font-size:.9rem"><a href="/">Retour au site</a></p></main></body></html>`;
  return new Response(html, { status: 401, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" } });
}

// Répertoire partagé avec Louis : page cachée (sans lien) + notes enregistrées dans KV (NOTES_LOUIS).
const LOUIS_PAGE = new Set(["/standards", "/standards/", "/standards.html", "/pianovoix", "/pianovoix/", "/pianovoix.html"]);
const LOUIS_API = "/api/notes-louis";
const KV_KEY = "repertoire";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" } });
}

async function louisNotes(request, env, url) {
  if (!env.NOTES_LOUIS) return json({ error: "stockage indisponible" }, 503);
  const empty = { general: "", songs: {}, updated: null };
  if (request.method === "GET") return json((await env.NOTES_LOUIS.get(KV_KEY, "json")) || empty);
  if (request.method !== "POST") return json({ error: "méthode" }, 405);
  const origin = request.headers.get("Origin");
  if (origin && origin !== url.origin) return json({ error: "origine" }, 403);
  let body;
  try { body = await request.json(); } catch { return json({ error: "format" }, 400); }
  const { id, field, value } = body || {};
  if (typeof id !== "string" || !/^[a-z0-9_-]{1,80}$/.test(id)) return json({ error: "id" }, 400);
  const data = (await env.NOTES_LOUIS.get(KV_KEY, "json")) || empty;
  if (id === "_general") {
    if (typeof value !== "string" || value.length > 20000) return json({ error: "valeur" }, 400);
    data.general = value;
  } else {
    if (field === "known" || field === "pick") { if (typeof value !== "boolean") return json({ error: "valeur" }, 400); }
    else if (field === "key" || field === "note" || field === "rnote" || field === "chosen") { if (typeof value !== "string" || value.length > (field === "key" || field === "chosen" ? 40 : 5000)) return json({ error: "valeur" }, 400); }
    else return json({ error: "champ" }, 400);
    data.songs = data.songs || {};
    data.songs[id] = data.songs[id] || {};
    data.songs[id][field] = value;
  }
  data.updated = Date.now();
  await env.NOTES_LOUIS.put(KV_KEY, JSON.stringify(data));
  return json(data);
}


// Partitions du cours d'histoire du jazz : page cachée et ses images, mot de passe à part (« Jazz »).
const JAZZ_HASH = "c301f75ab52fa076c827231e613bbc976e26b2c1f7ddd01a319b2832b8ecdf9a";
const JAZZ_COOKIE = "jazz_acces";
function isJazz(path) {
  return path === "/partitions-jazz" || path === "/partitions-jazz/" || path === "/partitions-jazz.html" || path.startsWith("/partitions-jazz/");
}
function jazzLogin(error) {
  const msg = error ? '<p class="err">Ce n\'est pas le bon mot de passe. Réessaie.</p>' : "";
  const html = `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>Partitions réservées · Roderick Vélings</title><link rel="icon" href="/favicon.svg">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#1b1a22;color:#f7f2e8;font:19px/1.55 Karla,system-ui,sans-serif}
main{width:min(92vw,520px);box-sizing:border-box;background:#f7f2e8;color:#1b1a22;border-radius:20px;padding:clamp(28px,6vw,48px)}
h1{margin:0 0 12px;font:500 2rem/1.15 Georgia,serif}p{margin:0 0 24px;color:#4a4652}
label{display:block;font-weight:700;margin-bottom:8px}input{width:100%;box-sizing:border-box;padding:15px 16px;border:1px solid #cdbf9f;border-radius:12px;font:inherit}
button{margin-top:18px;width:100%;padding:15px;border:0;border-radius:999px;background:#8a6a1c;color:#fff;font:700 1.1rem Karla,system-ui,sans-serif;cursor:pointer}
.err{color:#b4553a;font-weight:700}a{color:#7a5a12}</style></head>
<body><main><h1>Partitions réservées</h1><p>Les partitions du cours d'histoire du jazz sont protégées. Entre le mot de passe.</p>${msg}
<form method="post"><label for="mdp">Mot de passe</label><input id="mdp" name="motdepasse" type="password" autocomplete="current-password" required autofocus>
<button type="submit">Entrer</button></form><p style="margin:18px 0 0;font-size:.9rem"><a href="/blog-histoire-du-jazz">Retour à l'histoire du jazz</a></p></main></body></html>`;
  return new Response(html, { status: 401, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" } });
}
async function jazzGate(request, env, url) {
  const token = await sha256(JAZZ_HASH + ":acces-jazz-v1");
  if (request.method === "POST") {
    const form = await request.formData();
    const pass = String(form.get("motdepasse") || "").trim().toLowerCase();
    if ((await sha256(pass)) === JAZZ_HASH) {
      return new Response(null, { status: 303, headers: { Location: url.pathname, "Set-Cookie": `${JAZZ_COOKIE}=${token}; Path=/; Max-Age=7776000; HttpOnly; Secure; SameSite=Lax` } });
    }
    return jazzLogin(true);
  }
  const cookies = (request.headers.get("Cookie") || "").split(/;\s*/);
  if (!cookies.includes(`${JAZZ_COOKIE}=${token}`)) return jazzLogin(false);
  const res = await env.ASSETS.fetch(request);
  const headers = new Headers(res.headers);
  headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  headers.set("Cache-Control", "private, no-store");
  return new Response(res.body, { status: res.status, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === LOUIS_API) return louisNotes(request, env, url);
    if (isJazz(url.pathname)) return jazzGate(request, env, url);
    if (LOUIS_PAGE.has(url.pathname)) {
      const res = await env.ASSETS.fetch(request);
      const headers = new Headers(res.headers);
      headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
      headers.set("Cache-Control", "no-cache");
      return new Response(res.body, { status: res.status, headers });
    }
    if (url.pathname === "/blog-reglette-tonalites" || url.pathname === "/blog-reglette-tonalites.html") return Response.redirect(url.origin + "/blog-arcade-des-modes#reglette", 301);
    if (url.pathname === "/rouevoyelles" || url.pathname === "/rouevoyelles.html") return Response.redirect(url.origin + "/blog-roue-des-voyelles", 301);
    if (!isBlog(url.pathname)) return env.ASSETS.fetch(request);
    const token = await sha256(PASS_HASH + ":acces-blog-v2");  // changer le suffixe redemande le mot de passe à tout le monde
    if (request.method === "POST") {
      const form = await request.formData();
      const pass = String(form.get("motdepasse") || "").trim().toLowerCase();
      if ((await sha256(pass)) === PASS_HASH) {
        return new Response(null, { status: 303, headers: { Location: url.pathname, "Set-Cookie": `${COOKIE}=${token}; Path=/; Max-Age=7776000; HttpOnly; Secure; SameSite=Lax` } });
      }
      return loginPage(true);
    }
    const cookies = (request.headers.get("Cookie") || "").split(/;\s*/);
    if (!cookies.includes(`${COOKIE}=${token}`)) return loginPage(false);
    const res = await env.ASSETS.fetch(request);
    const headers = new Headers(res.headers);
    headers.set("X-Robots-Tag", "noindex, nofollow");
    headers.set("Cache-Control", "private, no-store");
    return new Response(res.body, { status: res.status, headers });
  },
};
