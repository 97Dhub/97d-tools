// ==UserScript==
// @name         97D 磁力与中文字幕助手 (JAVDb / JAVBus / JAVLibrary / MissAV / DMM)
// @name:en      97D Magnet & Chinese Sub Finder (JAVDb / JAVBus / JAVLibrary / MissAV / DMM)
// @namespace    https://97d.org/
// @version      1.0.0
// @description  在 JAVDb、JAVBus、JAVLibrary、MissAV、DMM/FANZA、Jable、Netflav 等选片页自动检测 97D 站内磁力与中文字幕（含 97dSub 精选），一键复制磁力或直达详情页。
// @description:en Auto-checks 97d.org for magnets and Chinese subtitles on JAVDb, JAVBus, JAVLibrary, MissAV, DMM/FANZA, Jable, and Netflav with 1-click magnet copy.
// @author       97Dhub
// @license      GPL-3.0-or-later
// @homepageURL  https://github.com/97Dhub/97d-tools
// @supportURL   https://github.com/97Dhub/97d-tools/issues
// @downloadURL  https://raw.githubusercontent.com/97Dhub/97d-tools/main/userscript/97d-magnet-finder.user.js
// @updateURL    https://raw.githubusercontent.com/97Dhub/97d-tools/main/userscript/97d-magnet-finder.user.js
// @match        *://javdb.com/v/*
// @match        *://*.javdb.com/v/*
// @match        *://javdb*.com/v/*
// @match        *://*.javdb*.com/v/*
// @match        *://www.javbus.com/*
// @match        *://javbus.com/*
// @match        *://*.javbus.com/*
// @match        *://www.busjav.*/*
// @match        *://www.dmmsee.*/*
// @match        *://www.seejav.*/*
// @match        *://www.javsee.*/*
// @match        *://www.javlibrary.com/*?v=*
// @match        *://*.javlibrary.com/*?v=*
// @match        *://missav.com/*
// @match        *://missav.ws/*
// @match        *://missav.ai/*
// @match        *://missav.live/*
// @match        *://missav123.com/*
// @match        *://*.missav.*/*
// @match        *://www.dmm.co.jp/digital/videoa/-/detail/=/cid=*
// @match        *://www.dmm.co.jp/mono/dvd/-/detail/=/cid=*
// @match        *://video.dmm.co.jp/av/content/*
// @match        *://jable.tv/videos/*
// @match        *://netflav.com/video*
// @match        *://www.netflav.com/video*
// @match        *://supjav.com/*
// @match        *://onejav.com/torrent/*
// @connect      97d.org
// @connect      cangshu02.cc
// @grant        GM_xmlhttpRequest
// @grant        GM_setClipboard
// @run-at       document-idle
// ==/UserScript==

(function () {
  "use strict";

  const PRIMARY_ORIGIN = "https://97d.org";
  const MIRROR_ORIGIN = "https://cangshu02.cc";
  const RELEASE_PAGE_URL = "https://69r.org";
  const TG_BOT_URL = "https://t.me/go97d_bot?start=search";
  const UTM_QUERY = "utm_source=userscript&utm_medium=greasyfork&utm_campaign=jav_lookup";
  const CACHE_PREFIX = "n97d_lookup_v1:";
  const CACHE_TTL_MS = 15 * 60 * 1000;
  const REQUEST_TIMEOUT_MS = 8000;
  const MAX_DISPLAY_ITEMS = 4;

  const IGNORED_PREFIXES = new Set([
    "UTF",
    "HTTP",
    "HTTPS",
    "HTML",
    "JSON",
    "MPEG",
    "MP4",
    "MKV",
    "X264",
    "X265",
    "H264",
    "H265",
    "HEVC",
    "FHD",
    "UHD",
    "WEBDL",
    "BDRIP",
    "JAVDB",
    "JAVBUS",
    "MISSAV",
    "DMM",
    "PAGE",
    "PART",
    "DISC",
  ]);

  const ZH_SUB_RE = /(?:中文字幕|中英双语|中英字幕|中字|繁體中文|简体中文|97dsub|\bzh-cn\b|\bzh-tw\b)/i;
  const UNCENSORED_RE = /(?:无码|無碼|无修正|無修正|马赛克破坏|馬賽克破壞|uncensored|leaked)/i;

  function parseDmmCid(rawCid) {
    const cid = String(rawCid || "").trim().toLowerCase();
    if (!cid) return null;
    // Strip optional DMM publisher prefixes such as h_1234, 1, 118, 24, n_678, etc.
    const cleaned = cid
      .replace(/^[a-z]_\d+/, "")
      .replace(/^(?:1|2|11|12|13|18|24|49|55|84|118|143|172|259|300|422|534)(?=[a-z]{2,6}\d{3,5})/, "");
    // Match classic DMM cid like sdam00189, start00686, ssni00888, 259luxu01234, t2800654
    const m = /^([a-z]{2,6}|t28|s2mbd|c0930|h4610|h0930)0*(\d{2,5})(?:[a-z]{1,2})?$/.exec(cleaned);
    if (!m) return null;
    const prefix = m[1].toUpperCase();
    const digits = m[2].length < 3 ? m[2].padStart(3, "0") : m[2];
    if (IGNORED_PREFIXES.has(prefix)) return null;
    return `${prefix}-${digits}`;
  }

  function normalizeReleaseCode(rawText) {
    const text = String(rawText || "").trim();
    if (!text) return null;

    // 1. FC2-PPV-1234567
    const fc2 = /(?<![A-Za-z0-9])FC2[-_\s]?PPV[-_\s]?(\d{5,8})(?![A-Za-z0-9])/i.exec(text);
    if (fc2) return `FC2-PPV-${fc2[1]}`;

    // 2. HEYZO-1234
    const heyzo = /(?<![A-Za-z0-9])HEYZO[-_\s]?(\d{4})(?![A-Za-z0-9])/i.exec(text);
    if (heyzo) return `HEYZO-${heyzo[1]}`;

    // 3. Standard studio-prefix JAV codes (including 259LUXU-1234, 300MIUM-999, T28-654, START-686)
    const stdRe = /(?<![A-Za-z0-9])((?:\d{2,3})?[A-Za-z]{2,6}|T28)[-_\s](\d{2,5})(?![A-Za-z0-9])/gi;
    let match;
    while ((match = stdRe.exec(text)) !== null) {
      const prefix = match[1].toUpperCase();
      const num = match[2];
      if (IGNORED_PREFIXES.has(prefix)) continue;
      // Avoid 4-digit years like 2026-12 when prefix is all digits (not possible here) or short noise
      if (/^[A-Z]{2}$/.test(prefix) && num.length < 3) continue;
      return `${prefix}-${num}`;
    }

    // 4. Compact 1Pondo / Caribbeancom date-style IDs (e.g. 010126_001 or 010126-001)
    const uncenDate = /(?<![A-Za-z0-9])(\d{6})[-_](\d{3})(?![A-Za-z0-9])/.exec(text);
    if (uncenDate) return `${uncenDate[1]}-${uncenDate[2]}`;

    return null;
  }

  function extractCodeFromPage({ href = "", hostname = "", title = "", domCandidates = [] }) {
    const host = String(hostname || "").toLowerCase();

    // High-confidence DOM candidates first (site-specific ID fields)
    for (const candidate of domCandidates) {
      const code = normalizeReleaseCode(candidate);
      if (code) return code;
    }

    // DMM / FANZA cid parameter in URL
    if (host.includes("dmm.co.jp")) {
      const cidMatch = /(?:cid=|id=)([a-z0-9_]+)/i.exec(href);
      if (cidMatch) {
        const parsed = parseDmmCid(cidMatch[1]);
        if (parsed) return parsed;
      }
    }

    // URL path (MissAV, JAVBus, Jable, OneJAV, etc.)
    const fromHref = normalizeReleaseCode(decodeURIComponentSafe(href));
    if (fromHref) return fromHref;

    // Document title fallback
    const fromTitle = normalizeReleaseCode(title);
    if (fromTitle) return fromTitle;

    return null;
  }

  function decodeURIComponentSafe(str) {
    try {
      return decodeURIComponent(String(str || ""));
    } catch {
      return String(str || "");
    }
  }

  function collectDomCandidates(doc, hostname) {
    const host = String(hostname || "").toLowerCase();
    const out = [];
    const pushText = (el) => {
      if (el && el.textContent) out.push(el.textContent.trim());
    };

    if (host.includes("javdb")) {
      doc.querySelectorAll(".movie-panel-info .panel-block").forEach((block) => {
        const label = block.querySelector("strong")?.textContent || "";
        if (/番[號号]|ID/i.test(label)) {
          pushText(block.querySelector(".value") || block);
        }
      });
      pushText(doc.querySelector("h2.title strong"));
    } else if (host.includes("javbus") || host.includes("busjav") || host.includes("dmmsee") || host.includes("seejav") || host.includes("javsee")) {
      doc.querySelectorAll(".info p").forEach((p) => {
        if (/識別碼|识别码|ID/i.test(p.textContent || "")) {
          const spans = p.querySelectorAll("span");
          if (spans.length >= 2) pushText(spans[1]);
          else pushText(p);
        }
      });
      pushText(doc.querySelector("h3"));
    } else if (host.includes("javlibrary")) {
      pushText(doc.querySelector("#video_id .text"));
      pushText(doc.querySelector("#video_title a"));
    } else {
      pushText(doc.querySelector("h1"));
      const ogTitle = doc.querySelector('meta[property="og:title"]')?.getAttribute("content");
      if (ogTitle) out.push(ogTitle);
    }
    return out;
  }

  function formatBytes(bytes) {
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

  function hasChineseSub(item) {
    const cat = String(item?.category || "");
    if (cat === "2_4") return true;
    const text = `${item?.name || ""} ${item?.name_translations?.["zh-CN"] || ""}`;
    return ZH_SUB_RE.test(text);
  }

  function isUncensored(item) {
    const cat = String(item?.category || "");
    if (cat === "2_3") return true;
    const text = `${item?.name || ""} ${item?.name_translations?.["zh-CN"] || ""}`;
    return UNCENSORED_RE.test(text);
  }

  function displayTitle(item) {
    return (
      String(item?.name_translations?.["zh-CN"] || "").trim() ||
      String(item?.name_translations?.["zh-TW"] || "").trim() ||
      String(item?.name || "").trim()
    );
  }

  function rankTorrentResults(items, code) {
    if (!Array.isArray(items) || items.length === 0) return [];
    const normCode = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const exactMatches = items.filter((item) => {
      const hay = `${item?.name || ""} ${item?.name_translations?.["zh-CN"] || ""} ${item?.name_translations?.en || ""}`
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "");
      return normCode ? hay.includes(normCode) : true;
    });
    const pool = exactMatches.length > 0 ? exactMatches : items;
    return [...pool].sort((a, b) => {
      const subDiff = Number(hasChineseSub(b)) - Number(hasChineseSub(a));
      if (subDiff !== 0) return subDiff;
      const trustedDiff = Number(Boolean(b?.trusted)) - Number(Boolean(a?.trusted));
      if (trustedDiff !== 0) return trustedDiff;
      return (Number(b?.seeders) || 0) - (Number(a?.seeders) || 0);
    });
  }

  function buildSearchUrl(origin, code) {
    return `${origin}/?q=${encodeURIComponent(code)}&s=seeders&o=desc&${UTM_QUERY}`;
  }

  function buildDetailUrl(origin, id) {
    return `${origin}/view/${encodeURIComponent(String(id))}?${UTM_QUERY}`;
  }

  function readCache(code) {
    try {
      const raw = sessionStorage.getItem(CACHE_PREFIX + code);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || Date.now() - parsed.ts > CACHE_TTL_MS) {
        sessionStorage.removeItem(CACHE_PREFIX + code);
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  function writeCache(code, payload) {
    try {
      sessionStorage.setItem(CACHE_PREFIX + code, JSON.stringify({ ...payload, ts: Date.now() }));
    } catch {
      // Ignore quota/private-mode storage failures.
    }
  }

  function gmGetJson(url) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: "GET",
        url,
        timeout: REQUEST_TIMEOUT_MS,
        headers: { Accept: "application/json" },
        onload(res) {
          if (res.status >= 200 && res.status < 300) {
            try {
              resolve(JSON.parse(res.responseText));
            } catch (err) {
              reject(err);
            }
          } else {
            reject(new Error(`HTTP ${res.status}`));
          }
        },
        onerror: () => reject(new Error("Network error")),
        ontimeout: () => reject(new Error("Timeout")),
      });
    });
  }

  async function query97D(code) {
    const cached = readCache(code);
    if (cached) return cached;

    const origins = [PRIMARY_ORIGIN, MIRROR_ORIGIN];
    let lastError = null;
    for (const origin of origins) {
      const apiUrl = `${origin}/api/v3/torrents?q=${encodeURIComponent(code)}&s=seeders&o=desc&p=1`;
      try {
        const data = await gmGetJson(apiUrl);
        if (data && Array.isArray(data.items)) {
          const ranked = rankTorrentResults(data.items, code);
          const total = typeof data.meta?.total === "number" ? data.meta.total : ranked.length;
          const result = { ok: true, origin, items: ranked, total };
          writeCache(code, result);
          return result;
        }
      } catch (err) {
        lastError = err;
      }
    }
    return { ok: false, origin: PRIMARY_ORIGIN, items: [], total: 0, error: String(lastError || "Unavailable") };
  }

  function copyToClipboard(text) {
    if (typeof GM_setClipboard === "function") {
      GM_setClipboard(text, "text");
      return Promise.resolve(true);
    }
    if (navigator.clipboard?.writeText) {
      return navigator.clipboard.writeText(text).then(
        () => true,
        () => false,
      );
    }
    return Promise.resolve(false);
  }

  function createEl(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function mountWidget(code) {
    if (document.getElementById("n97d-finder-host")) return null;
    const host = document.createElement("div");
    host.id = "n97d-finder-host";
    host.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483640;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif;";
    const shadow = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      :host { all: initial; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif; }
      * { box-sizing: border-box; }
      .wrap {
        --bg: #111318;
        --bg-soft: #181c24;
        --border: rgba(255,255,255,0.12);
        --text: #f3f4f6;
        --muted: #9ca3af;
        --accent: #f43f5e;
        --accent-soft: rgba(244,63,94,0.16);
        --emerald: #34d399;
        --emerald-soft: rgba(16,185,129,0.16);
        --amber: #fbbf24;
        --amber-soft: rgba(245,158,11,0.16);
        color: var(--text);
        font-size: 13px;
        line-height: 1.4;
      }
      @media (prefers-color-scheme: light) {
        .wrap {
          --bg: #ffffff;
          --bg-soft: #f8fafc;
          --border: rgba(15,23,42,0.12);
          --text: #0f172a;
          --muted: #64748b;
          --accent: #e11d48;
          --accent-soft: rgba(225,29,72,0.10);
          --emerald: #047857;
          --emerald-soft: rgba(5,150,105,0.10);
          --amber: #b45309;
          --amber-soft: rgba(217,119,6,0.10);
        }
      }
      .pill {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 8px 12px;
        border-radius: 999px;
        background: var(--bg);
        border: 1px solid var(--border);
        box-shadow: 0 8px 24px rgba(0,0,0,0.28);
        cursor: pointer;
        color: var(--text);
        text-decoration: none;
        transition: transform 0.15s ease, border-color 0.15s ease;
        user-select: none;
      }
      .pill:hover { transform: translateY(-1px); border-color: var(--accent); }
      .brand {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 2px 6px;
        border-radius: 6px;
        background: var(--accent);
        color: #fff;
        font-weight: 700;
        font-size: 11px;
        letter-spacing: 0.03em;
      }
      .code { font-weight: 700; font-size: 12px; }
      .meta { color: var(--muted); font-size: 12px; }
      .meta strong { color: var(--emerald); font-weight: 600; }
      .panel {
        width: min(352px, calc(100vw - 24px));
        background: var(--bg);
        border: 1px solid var(--border);
        border-radius: 12px;
        box-shadow: 0 14px 36px rgba(0,0,0,0.36);
        overflow: hidden;
      }
      .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 10px 12px;
        background: var(--bg-soft);
        border-bottom: 1px solid var(--border);
      }
      .head-left { display: flex; align-items: center; gap: 7px; min-width: 0; }
      .head-actions { display: flex; align-items: center; gap: 6px; }
      .icon-btn {
        border: 1px solid var(--border);
        background: transparent;
        color: var(--muted);
        border-radius: 6px;
        padding: 2px 7px;
        font-size: 12px;
        cursor: pointer;
      }
      .icon-btn:hover { color: var(--text); border-color: var(--text); }
      .list { padding: 8px 10px; display: flex; flex-direction: column; gap: 8px; max-height: 320px; overflow-y: auto; }
      .item {
        padding: 8px 10px;
        border-radius: 8px;
        background: var(--bg-soft);
        border: 1px solid var(--border);
      }
      .item-title {
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
        color: var(--text);
        text-decoration: none;
        font-weight: 600;
        font-size: 12.5px;
        margin-bottom: 6px;
      }
      .item-title:hover { color: var(--accent); }
      .item-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }
      .badges { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; font-size: 11px; color: var(--muted); }
      .tag {
        padding: 1px 5px;
        border-radius: 4px;
        font-size: 10.5px;
        font-weight: 600;
      }
      .tag-sub { background: var(--accent-soft); color: var(--accent); }
      .tag-trusted { background: var(--emerald-soft); color: var(--emerald); }
      .tag-uncen { background: var(--amber-soft); color: var(--amber); }
      .btns { display: flex; align-items: center; gap: 5px; }
      .btn {
        border: 1px solid var(--border);
        background: var(--bg);
        color: var(--text);
        border-radius: 6px;
        padding: 3px 8px;
        font-size: 11px;
        font-weight: 600;
        text-decoration: none;
        cursor: pointer;
      }
      .btn:hover { border-color: var(--accent); color: var(--accent); }
      .btn-ok { border-color: var(--emerald); color: var(--emerald); }
      .foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 12px;
        border-top: 1px solid var(--border);
        background: var(--bg-soft);
        font-size: 11.5px;
        color: var(--muted);
      }
      .foot a { color: var(--muted); text-decoration: none; }
      .foot a:hover { color: var(--text); }
      .foot .more { color: var(--accent); font-weight: 600; }
      .empty { padding: 12px; text-align: center; color: var(--muted); font-size: 12px; }
    `;
    shadow.appendChild(style);

    const wrap = createEl("div", "wrap");
    shadow.appendChild(wrap);
    document.body.appendChild(host);

    const renderLoading = () => {
      wrap.textContent = "";
      const pill = createEl("div", "pill");
      pill.append(
        createEl("span", "brand", "97D"),
        createEl("span", "code", code),
        createEl("span", "meta", "检索中…"),
      );
      wrap.appendChild(pill);
    };

    const renderResult = (res) => {
      let expanded = false;

      const draw = () => {
        wrap.textContent = "";
        const searchUrl = buildSearchUrl(res.origin, code);
        const count = res.items.length;
        const maxSeeders = count > 0 ? Math.max(...res.items.map((x) => Number(x.seeders) || 0)) : 0;
        const anySub = res.items.some((x) => hasChineseSub(x));

        if (!expanded) {
          if (!res.ok || count === 0) {
            const link = createEl("a", "pill");
            link.href = searchUrl;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.append(
              createEl("span", "brand", "97D"),
              createEl("span", "code", code),
              createEl("span", "meta", res.ok ? "站内暂无 · 去搜 ↗" : "直达 97D 搜索 ↗"),
            );
            wrap.appendChild(link);
            return;
          }

          const pill = createEl("button", "pill");
          pill.type = "button";
          const meta = createEl("span", "meta");
          const strong = createEl("strong", "", `${res.total} 条`);
          meta.append(strong, anySub ? " · 含中字" : "", maxSeeders > 0 ? ` · ${maxSeeders} 做种` : "");
          pill.append(createEl("span", "brand", "97D"), createEl("span", "code", code), meta);
          pill.addEventListener("click", () => {
            expanded = true;
            draw();
          });
          wrap.appendChild(pill);
          return;
        }

        const panel = createEl("div", "panel");
        const head = createEl("div", "head");
        const headLeft = createEl("div", "head-left");
        headLeft.append(
          createEl("span", "brand", "97D"),
          createEl("span", "code", code),
          createEl("span", "meta", `共 ${res.total} 条`),
        );
        const headActions = createEl("div", "head-actions");
        const closeBtn = createEl("button", "icon-btn", "收起");
        closeBtn.type = "button";
        closeBtn.addEventListener("click", () => {
          expanded = false;
          draw();
        });
        headActions.appendChild(closeBtn);
        head.append(headLeft, headActions);
        panel.appendChild(head);

        const list = createEl("div", "list");
        for (const item of res.items.slice(0, MAX_DISPLAY_ITEMS)) {
          const card = createEl("div", "item");
          const titleLink = createEl("a", "item-title", displayTitle(item));
          titleLink.href = buildDetailUrl(res.origin, item.id);
          titleLink.target = "_blank";
          titleLink.rel = "noopener noreferrer";
          card.appendChild(titleLink);

          const row = createEl("div", "item-row");
          const badges = createEl("div", "badges");
          if (hasChineseSub(item)) badges.appendChild(createEl("span", "tag tag-sub", "中字"));
          if (item.trusted) badges.appendChild(createEl("span", "tag tag-trusted", "精选"));
          if (isUncensored(item)) badges.appendChild(createEl("span", "tag tag-uncen", "无码"));
          badges.appendChild(createEl("span", "", `${formatBytes(item.size)} · ${Number(item.seeders) || 0} 做种`));

          const btns = createEl("div", "btns");
          if (typeof item.magnet === "string" && item.magnet.startsWith("magnet:?")) {
            const copyBtn = createEl("button", "btn", "复制磁力");
            copyBtn.type = "button";
            copyBtn.addEventListener("click", async () => {
              const ok = await copyToClipboard(item.magnet);
              copyBtn.textContent = ok ? "✓ 已复制" : "复制失败";
              if (ok) copyBtn.classList.add("btn-ok");
              setTimeout(() => {
                copyBtn.textContent = "复制磁力";
                copyBtn.classList.remove("btn-ok");
              }, 1600);
            });
            btns.appendChild(copyBtn);
          }
          const detailBtn = createEl("a", "btn", "详情 ↗");
          detailBtn.href = buildDetailUrl(res.origin, item.id);
          detailBtn.target = "_blank";
          detailBtn.rel = "noopener noreferrer";
          btns.appendChild(detailBtn);

          row.append(badges, btns);
          card.appendChild(row);
          list.appendChild(card);
        }
        panel.appendChild(list);

        const foot = createEl("div", "foot");
        const more = createEl("a", "more", res.total > MAX_DISPLAY_ITEMS ? `查看全部 ${res.total} 条 ↗` : "在 97D 查看 ↗");
        more.href = searchUrl;
        more.target = "_blank";
        more.rel = "noopener noreferrer";

        const links = createEl("span", "");
        const relLink = createEl("a", "", "69r.org");
        relLink.href = RELEASE_PAGE_URL;
        relLink.target = "_blank";
        relLink.rel = "noopener noreferrer";
        const tgLink = createEl("a", "", "TG搜片");
        tgLink.href = TG_BOT_URL;
        tgLink.target = "_blank";
        tgLink.rel = "noopener noreferrer";
        links.append(relLink, " · ", tgLink);

        foot.append(more, links);
        panel.appendChild(foot);
        wrap.appendChild(panel);
      };

      draw();
    };

    renderLoading();
    return { renderResult };
  }

  async function init() {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    if (window.top !== window.self) return;

    const code = extractCodeFromPage({
      href: window.location.href,
      hostname: window.location.hostname,
      title: document.title,
      domCandidates: collectDomCandidates(document, window.location.hostname),
    });
    if (!code) return;

    const widget = mountWidget(code);
    if (!widget) return;
    const res = await query97D(code);
    widget.renderResult(res);
  }

  // Export pure helpers when loaded inside Node test harness.
  if (typeof globalThis !== "undefined" && globalThis.__N97D_TEST_HOOK__) {
    globalThis.__N97D_TEST_HOOK__({
      parseDmmCid,
      normalizeReleaseCode,
      extractCodeFromPage,
      rankTorrentResults,
      hasChineseSub,
      isUncensored,
      formatBytes,
      buildSearchUrl,
      buildDetailUrl,
    });
  } else {
    init();
  }
})();
