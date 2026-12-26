/**
 * 97D Stremio Community Addon (Cloudflare Worker, zero npm dependencies).
 *
 * Exposes public 97d.org catalog search, metadata, and BitTorrent infoHash streams
 * using the Stremio Addon HTTP protocol. No origin IP exposure, no secrets required.
 */

const DEFAULT_SITE_ORIGIN = "https://97d.org";
const DEFAULT_RELEASE_PAGE = "https://69r.org";
const FETCH_TIMEOUT_MS = 6000;
const MAX_CATALOG_ITEMS = 30;
const UTM_QUERY = "utm_source=stremio&utm_medium=addon&utm_campaign=stream";

const BLOCKED_PATTERNS = [
  /(?<![A-Za-z0-9])(?:cp|csam|loli|lolita|shota|underage|preteen|pedo|pedophile|child\s*porn|jailbait)(?![A-Za-z0-9])/i,
  /(?:幼女|幼童|女童|童颜幼|恋童|萝莉幼|正太幼|小学生|初中生|未成年|炼铜|辉\s*片)/i,
  /(?:(?<![A-Za-z0-9])(?:rape|raped|snuff|necrophilia|bestiality|zoophilia)(?![A-Za-z0-9])|迷奸|强奸|轮奸|尸奸|兽交|虐杀|血腥肢解)/i,
];

const MD_IMAGE_RE = /!\[[^\]]*\]\((https:\/\/[^)\s"'<>]+)(?:\s+"[^"]*")?\)/;
const IMAGE_EXT_RE = /\.(?:jpe?g|png|webp)(?:[?#].*)?$/i;

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, HEAD, OPTIONS",
  "access-control-allow-headers": "*",
};

export function siteOrigin(env) {
  return String(env?.SITE_ORIGIN || DEFAULT_SITE_ORIGIN).trim().replace(/\/+$/, "");
}

export function isBlockedText(text) {
  const s = String(text || "");
  return BLOCKED_PATTERNS.some((re) => re.test(s));
}

export function isBlockedItem(item) {
  const hay = [item?.name, item?.name_translations?.["zh-CN"], item?.name_translations?.en]
    .filter(Boolean)
    .join(" ");
  return isBlockedText(hay);
}

export function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return "-";
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return i === 0 ? `${Math.round(v)} ${units[i]}` : `${v.toFixed(v >= 100 ? 0 : 2)} ${units[i]}`;
}

export function displayTitle(item) {
  return (
    String(item?.name_translations?.["zh-CN"] || "").trim() ||
    String(item?.name_translations?.en || "").trim() ||
    String(item?.name || "").trim()
  );
}

export function extractPosterUrl(description) {
  const m = MD_IMAGE_RE.exec(String(description || ""));
  if (!m) return undefined;
  try {
    const parsed = new URL(m[1]);
    if (parsed.protocol === "https:" && IMAGE_EXT_RE.test(parsed.pathname)) {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function extractTrackersFromMagnet(magnet) {
  if (typeof magnet !== "string" || !magnet.startsWith("magnet:?")) return [];
  try {
    const params = new URLSearchParams(magnet.slice("magnet:?".length));
    return params
      .getAll("tr")
      .map((tr) => tr.trim())
      .filter((tr) => /^(?:https?|udp):\/\//i.test(tr))
      .slice(0, 8);
  } catch {
    return [];
  }
}

export function buildManifest() {
  return {
    id: "org.97d.stremio",
    version: "1.0.0",
    name: "97D Index",
    description: "Search & stream public BitTorrent releases and Chinese-subtitled works from 97d.org (18+).",
    types: ["other"],
    idPrefixes: ["n97d:"],
    resources: [
      "catalog",
      { name: "meta", types: ["other"], idPrefixes: ["n97d:"] },
      { name: "stream", types: ["other"], idPrefixes: ["n97d:"] },
    ],
    catalogs: [
      {
        type: "other",
        id: "97d-hot-24h",
        name: "97D 24h Popular",
        extra: [{ name: "search", isRequired: false }],
      },
      {
        type: "other",
        id: "97d-zh-subs",
        name: "97D Chinese Subs",
        extra: [{ name: "search", isRequired: false }],
      },
    ],
    behaviorHints: {
      adult: true,
      configurable: false,
    },
  };
}

function jsonResponse(payload, status = 200, cacheSeconds = 300) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": `public, max-age=${cacheSeconds}`,
      ...CORS_HEADERS,
    },
  });
}

async function fetchJson(url, fetchImpl = fetch) {
  const res = await fetchImpl(url, {
    method: "GET",
    headers: {
      accept: "application/json",
      "user-agent": "97d-stremio-addon/1.0",
    },
    redirect: "manual",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Upstream HTTP ${res.status}`);
  }
  return res.json();
}

export function itemToMetaPreview(item) {
  const title = displayTitle(item);
  const seeders = Number(item?.seeders) || 0;
  const size = formatBytes(item?.size);
  const tags = [];
  if (item?.trusted) tags.push("Trusted");
  if (item?.category === "2_4") tags.push("Chinese Subs");
  const desc = `${size} · ${seeders} seeders${tags.length ? ` · ${tags.join(" · ")}` : ""}`;
  return {
    id: `n97d:${item.id}`,
    type: "other",
    name: title,
    description: desc,
  };
}

export function detailToMeta(detail) {
  const base = itemToMetaPreview(detail);
  const poster = extractPosterUrl(detail?.description);
  return {
    ...base,
    ...(poster ? { poster, posterShape: "landscape" } : {}),
    releaseInfo: String(detail?.created_at || "").slice(0, 10) || undefined,
  };
}

export function detailToStreams(detail, origin) {
  const streams = [];
  const hash = String(detail?.hash_hex || "").trim().toLowerCase();
  const title = displayTitle(detail);
  const size = formatBytes(detail?.size);
  const seeders = Number(detail?.seeders) || 0;
  const trackers = Array.isArray(detail?.trackers) && detail.trackers.length > 0
    ? detail.trackers.filter((t) => /^(?:https?|udp):\/\//i.test(String(t))).slice(0, 8)
    : extractTrackersFromMagnet(detail?.magnet);

  if (/^[a-f0-9]{40}$/.test(hash)) {
    streams.push({
      name: detail?.trusted ? "97D ★" : "97D",
      title: `${title}\n${size} · ${seeders} seeders`,
      infoHash: hash,
      sources: trackers.map((t) => `tracker:${t}`),
      behaviorHints: {
        bingeGroup: `97d-${detail.id}`,
      },
    });
  }

  streams.push({
    name: "97D Web",
    title: `Open on ${origin.replace(/^https?:\/\//, "")}`,
    externalUrl: `${origin}/view/${detail.id}?${UTM_QUERY}`,
  });

  return streams;
}

function parseExtraPath(extraSegment) {
  const params = new URLSearchParams();
  if (!extraSegment) return params;
  for (const part of extraSegment.split("&")) {
    const eq = part.indexOf("=");
    if (eq > 0) {
      try {
        params.set(decodeURIComponent(part.slice(0, eq)), decodeURIComponent(part.slice(eq + 1)));
      } catch {
        // Ignore malformed segments
      }
    }
  }
  return params;
}

function renderLandingHtml(host, origin) {
  const manifestUrl = `https://${host}/manifest.json`;
  const stremioInstallUrl = `stremio://${host}/manifest.json`;
  const esc = (s) =>
    String(s)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>97D Stremio Addon</title>
  <style>
    body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0d1016;color:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;padding:24px}
    main{max-width:460px;width:100%;background:#151923;border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:24px}
    h1{margin:0 0 8px;font-size:20px}
    p{margin:0 0 16px;color:#9ca3af;font-size:14px;line-height:1.5}
    .btn{display:inline-block;padding:10px 16px;border-radius:9px;background:#e11d48;color:#fff;text-decoration:none;font-weight:600;font-size:14px}
    .code{margin:14px 0;padding:10px 12px;background:#0d1016;border:1px solid rgba(255,255,255,.1);border-radius:8px;font-family:monospace;font-size:12px;word-break:break-all;color:#d1d5db}
    .links{margin-top:14px;font-size:13px;color:#9ca3af}
    .links a{color:#cbd5e1;text-decoration:none}
  </style>
</head>
<body>
  <main>
    <h1>97D Stremio Addon (18+)</h1>
    <p>Search public BitTorrent releases and Chinese-subtitled works directly inside Stremio.</p>
    <a class="btn" href="${esc(stremioInstallUrl)}">Install in Stremio</a>
    <div class="code">${esc(manifestUrl)}</div>
    <div class="links">
      <a href="${esc(origin)}">97d.org</a> · <a href="${esc(DEFAULT_RELEASE_PAGE)}">69r.org</a>
    </div>
  </main>
</body>
</html>`;
}

export async function handleRequest(request, env = {}, { fetchImpl = fetch } = {}) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    return jsonResponse({ error: "Method not allowed" }, 405, 0);
  }

  const url = new URL(request.url);
  const origin = siteOrigin(env);
  const pathname = url.pathname;

  if (pathname === "/" || pathname === "/configure") {
    return new Response(renderLandingHtml(url.host, origin), {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=300",
      },
    });
  }

  if (pathname === "/manifest.json") {
    return jsonResponse(buildManifest(), 200, 3600);
  }

  // /catalog/other/<id>.json or /catalog/other/<id>/<extra>.json
  const catalogMatch = /^\/catalog\/other\/(97d-hot-24h|97d-zh-subs)(?:\/([^/]+))?\.json$/.exec(pathname);
  if (catalogMatch) {
    const catalogId = catalogMatch[1];
    const extra = parseExtraPath(catalogMatch[2] || "");
    const search = (extra.get("search") || "").trim();
    if (search && isBlockedText(search)) {
      return jsonResponse({ metas: [] }, 200, 60);
    }

    const qs = new URLSearchParams({ p: "1" });
    if (search) {
      qs.set("q", search.slice(0, 80));
      qs.set("s", "seeders");
      qs.set("o", "desc");
      if (catalogId === "97d-zh-subs") qs.set("c", "2_4");
    } else if (catalogId === "97d-zh-subs") {
      qs.set("c", "2_4");
      qs.set("s", "seeders");
      qs.set("o", "desc");
    } else {
      qs.set("s", "popular");
      qs.set("w", "24h");
      qs.set("o", "desc");
    }

    try {
      const data = await fetchJson(`${origin}/api/v3/torrents?${qs.toString()}`, fetchImpl);
      const metas = (Array.isArray(data?.items) ? data.items : [])
        .filter((item) => item && Number.isInteger(item.id) && !isBlockedItem(item))
        .slice(0, MAX_CATALOG_ITEMS)
        .map(itemToMetaPreview);
      return jsonResponse({ metas }, 200, search ? 120 : 300);
    } catch {
      return jsonResponse({ metas: [] }, 200, 30);
    }
  }

  // /meta/other/n97d:<id>.json
  const metaMatch = /^\/meta\/other\/n97d(?::|%3A)(\d+)\.json$/i.exec(pathname);
  if (metaMatch) {
    const tid = metaMatch[1];
    try {
      const detail = await fetchJson(`${origin}/api/v3/torrents/${tid}`, fetchImpl);
      if (!detail || detail.hidden || detail.deleted || isBlockedItem(detail)) {
        return jsonResponse({ meta: null }, 200, 60);
      }
      return jsonResponse({ meta: detailToMeta(detail) }, 200, 300);
    } catch {
      return jsonResponse({ meta: null }, 200, 30);
    }
  }

  // /stream/other/n97d:<id>.json
  const streamMatch = /^\/stream\/other\/n97d(?::|%3A)(\d+)\.json$/i.exec(pathname);
  if (streamMatch) {
    const tid = streamMatch[1];
    try {
      const detail = await fetchJson(`${origin}/api/v3/torrents/${tid}`, fetchImpl);
      if (!detail || detail.hidden || detail.deleted || isBlockedItem(detail)) {
        return jsonResponse({ streams: [] }, 200, 60);
      }
      return jsonResponse({ streams: detailToStreams(detail, origin) }, 200, 120);
    } catch {
      return jsonResponse({ streams: [] }, 200, 30);
    }
  }

  return jsonResponse({ error: "Not found" }, 404, 60);
}

export default {
  fetch(request, env) {
    return handleRequest(request, env);
  },
};
