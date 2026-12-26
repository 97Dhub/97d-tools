# 97D Community Tools

Open-source browser userscript and Stremio addon for **[97D](https://97d.org)** (18+ BitTorrent & Chinese-subtitled release index).

- **Website**: https://97d.org
- **Mirror**: https://cangshu02.cc
- **Permanent Release Page**: https://69r.org
- **Telegram**: Channel [@go97d](https://t.me/go97d) · Search Bot [@go97d_bot](https://t.me/go97d_bot)
- **Other Official Plugins**: [qBittorrent Search Plugin](https://github.com/97Dhub/qbittorrent-97d-plugin) · Built-in Jackett & Prowlarr support

---

## 1. Browser Userscript — 97D 磁力与中文字幕助手

File: [`userscript/97d-magnet-finder.user.js`](userscript/97d-magnet-finder.user.js)

Automatically detects release codes on **JAVDb, JAVBus (and mirrors), JAVLibrary, MissAV (and mirrors), DMM/FANZA, Jable, Netflav, SupJav, and OneJAV**, queries [97d.org](https://97d.org) for matching torrents & Chinese subtitles, and renders a lightweight Shadow DOM drawer with **1-click magnet copy**.

### Install
1. Install [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).
2. Choose either install source:
   - **SleazyFork**: [97D 磁力与中文字幕助手 (SleazyFork #613038)](https://sleazyfork.org/zh-CN/scripts/613038)
   - **GitHub Direct**: **[Install 97d-magnet-finder.user.js](https://raw.githubusercontent.com/97Dhub/97d-tools/main/userscript/97d-magnet-finder.user.js)**

### Highlights
- Supports standard JAV codes (`START-686`, `SDAM-189`, `259LUXU-1234`, `T28-654`), `FC2-PPV`, `HEYZO`, `1Pondo`, and DMM/FANZA `cid` auto-conversion
- Prioritizes Chinese-subtitled and trusted releases, sorted by seeders
- Automatic mirror fallback to `cangshu02.cc` + 15-minute `sessionStorage` cache
- Zero ads, zero tracking, Shadow DOM isolated UI (dark & light theme)

---

## 2. Stremio Community Addon

File: [`stremio-addon/worker.mjs`](stremio-addon/worker.mjs) · Config template: [`stremio-addon/wrangler.toml.example`](stremio-addon/wrangler.toml.example)

Zero-dependency Cloudflare Worker implementing the Stremio Addon HTTP protocol (`catalog`, `meta`, `stream`) with direct BitTorrent `infoHash` playback.

### Install in Stremio
- **Install Page**: https://stremio.69r.org/
- **Manifest URL**: `https://stremio.69r.org/manifest.json`

### Catalogs
- **97D 24h Popular** (browse + search)
- **97D Chinese Subs** (browse + search)

---

## 3. Prowlarr & Whisparr Integration (NAS / *arr Automation)

97D ships a built-in custom Cardigann definition generator for **Prowlarr**, which syncs directly to **Whisparr** (and qBittorrent / Transmission / Deluge):

1. Open [https://97d.org/help#feeds](https://97d.org/help#feeds) and expand **Automation**.
2. Copy the generated Prowlarr YAML and save it to your Prowlarr config directory as `Definitions/Custom/97d.yml`.
3. Restart Prowlarr → **Indexers** → **Add Indexer** → search **97D** → save.
4. In Prowlarr → **Settings** → **Apps** → add your **Whisparr** instance (Full Sync) so Whisparr automatically searches 97D via Torznab.

---

## License

[GPL-3.0-or-later](LICENSE)
