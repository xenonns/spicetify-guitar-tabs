(async function GuitarTabsExtension() {
  if (window.__spicetifyGuitarTabsLoaded) return;

  const initStart = Date.now();
  while (!window.Spicetify?.Player || !Spicetify.Platform || !Spicetify.Topbar || !document.body) {
    if (Date.now() - initStart > 30000) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  window.__spicetifyGuitarTabsLoaded = true;

  // ───────────────────────── Constants ─────────────────────────

  const VERSION = "3.2.0";
  const STORAGE_PREFIX = "spicetify-guitar-tabs:v2:"; // unchanged, so existing notes keep working
  const LEGACY_PREFIX = "guitar-tabs-";
  const PREFS_KEY = "spicetify-guitar-tabs:prefs";
  const LAST_VERSION_KEY = "spicetify-guitar-tabs:last-version";
  const STYLE_ID = "sgt-styles";
  const MODAL_ID = "sgt-modal-overlay";
  const CHANGELOG_ID = "sgt-changelog-overlay";
  const NEGATIVE_TTL_MS = 120000;

  const CHANGELOG = [
    {
      version: "3.2.0",
      date: "Current",
      title: "Update Log & Version History",
      items: [
        "Added automatic What's New popup that appears once whenever the extension is updated to a new version.",
        "Added a persistent version button in the footer to open the full update log at any time."
      ]
    },
    {
      version: "3.1.0",
      date: "Previous",
      title: "Inline Tabs, Instrument Models & Fixed Shortcuts",
      items: [
        "Added automatic inline tab fetching inside the modal with font sizing (A- / A+) and one-click Copy to Notes.",
        "Added Guitar / Bass mode toggle and model selector (Stratocaster, Les Paul, Telecaster, SG, Superstrat, 7-String, Acoustic, Classical, Jazz Bass, Precision Bass, StingRay, 5-String Bass) with tailored tuner reference tones.",
        "Fixed global keyboard shortcuts using capture-phase event handling (Esc, Ctrl+S, Alt+1-3, T for tuner, B for Guitar/Bass).",
        "Replaced all emojis with monochrome SVG icons."
      ]
    },
    {
      version: "3.0.0",
      date: "Earlier",
      title: "Matte Frosted Bento Redesign & Pitch Tuner",
      items: [
        "Redesigned interface into a translucent matte frosted bento layout.",
        "Added real-time YIN microphone pitch detection and synthesized reference tones.",
        "Added direct song matching for Songsterr, Ultimate Guitar, and Web search alongside per-song saved notes."
      ]
    }
  ];

  const TUNINGS = {
    "E Standard": { mode: "guitar", strings: [["E2", 82.41], ["A2", 110.0], ["D3", 146.83], ["G3", 196.0], ["B3", 246.94], ["E4", 329.63]] },
    "Drop D": { mode: "guitar", strings: [["D2", 73.42], ["A2", 110.0], ["D3", 146.83], ["G3", 196.0], ["B3", 246.94], ["E4", 329.63]] },
    "Eb Standard": { mode: "guitar", strings: [["Eb2", 77.78], ["Ab2", 103.83], ["Db3", 138.59], ["Gb3", 185.0], ["Bb3", 233.08], ["Eb4", 311.13]] },
    "D Standard": { mode: "guitar", strings: [["D2", 73.42], ["G2", 98.0], ["C3", 130.81], ["F3", 174.61], ["A3", 220.0], ["D4", 293.66]] },
    "Drop C": { mode: "guitar", strings: [["C2", 65.41], ["G2", 98.0], ["C3", 130.81], ["F3", 174.61], ["A3", 220.0], ["D4", 293.66]] },
    "7-String Standard": { mode: "guitar", strings: [["B1", 61.74], ["E2", 82.41], ["A2", 110.0], ["D3", 146.83], ["G3", 196.0], ["B3", 246.94], ["E4", 329.63]] },
    "Bass (4-string)": { mode: "bass", strings: [["E1", 41.2], ["A1", 55.0], ["D2", 73.42], ["G2", 98.0]] },
    "Bass Drop D": { mode: "bass", strings: [["D1", 36.71], ["A1", 55.0], ["D2", 73.42], ["G2", 98.0]] },
    "Bass (5-string)": { mode: "bass", strings: [["B0", 30.87], ["E1", 41.2], ["A1", 55.0], ["D2", 73.42], ["G2", 98.0]] }
  };

  const INSTRUMENTS = {
    guitar: [
      { id: "strat", label: "Stratocaster", spec: "25.5\" · Single-Coil", tone: { osc1: "triangle", osc2: "sine", mult2: 2, cutoff: 7.5, gain: 0.26 } },
      { id: "lespaul", label: "Les Paul", spec: "24.75\" · Humbucker", tone: { osc1: "triangle", osc2: "triangle", mult2: 1.5, cutoff: 4.2, gain: 0.3 } },
      { id: "tele", label: "Telecaster", spec: "25.5\" · Single-Coil", tone: { osc1: "sawtooth", osc2: "sine", mult2: 2, cutoff: 6.2, gain: 0.22 } },
      { id: "sg", label: "SG", spec: "24.75\" · Humbucker", tone: { osc1: "triangle", osc2: "sine", mult2: 2, cutoff: 5.0, gain: 0.28 } },
      { id: "superstrat", label: "Superstrat", spec: "25.5\" · High-Output", tone: { osc1: "sawtooth", osc2: "triangle", mult2: 2, cutoff: 6.8, gain: 0.22 } },
      { id: "7string", label: "7-String", spec: "26.5\" · Extended", defaultTuning: "7-String Standard", tone: { osc1: "sawtooth", osc2: "triangle", mult2: 2, cutoff: 6.0, gain: 0.22 } },
      { id: "acoustic", label: "Acoustic", spec: "25.4\" · Steel-String", tone: { osc1: "triangle", osc2: "sine", mult2: 3, cutoff: 8.5, gain: 0.26 } },
      { id: "classical", label: "Classical", spec: "25.6\" · Nylon", tone: { osc1: "sine", osc2: "triangle", mult2: 2, cutoff: 3.5, gain: 0.32 } }
    ],
    bass: [
      { id: "jbass", label: "Jazz Bass", spec: "34\" · Dual Single-Coil", tone: { osc1: "triangle", osc2: "sine", mult2: 2, cutoff: 5.2, gain: 0.32 } },
      { id: "pbass", label: "Precision Bass", spec: "34\" · Split-Coil", tone: { osc1: "triangle", osc2: "sine", mult2: 1.5, cutoff: 3.8, gain: 0.34 } },
      { id: "stingray", label: "StingRay", spec: "34\" · Active Humbucker", tone: { osc1: "sawtooth", osc2: "sine", mult2: 2, cutoff: 5.8, gain: 0.26 } },
      { id: "5string", label: "5-String Bass", spec: "35\" · Low B", defaultTuning: "Bass (5-string)", tone: { osc1: "triangle", osc2: "sine", mult2: 2, cutoff: 4.5, gain: 0.34 } }
    ]
  };

  const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

  const TAB_TEMPLATES = {
    "6-string": ["e", "B", "G", "D", "A", "E"],
    "7-string": ["e", "B", "G", "D", "A", "E", "B"],
    "Bass (4)": ["G", "D", "A", "E"],
    "Bass (5)": ["G", "D", "A", "E", "B"]
  };
  const buildTemplate = (strings) => strings.map((s) => `${s}|${"-".repeat(41)}|`).join("\n");

  const SOURCES = [
    { id: "songsterr", label: "Songsterr", key: "1", home: "https://www.songsterr.com/" },
    { id: "ug", label: "Ultimate Guitar", key: "2", home: "https://www.ultimate-guitar.com/" },
    { id: "web", label: "Web search", key: "3", home: "https://duckduckgo.com/?q=guitar+tabs" }
  ];

  // ───────────────────────── Small helpers ─────────────────────────

  const safeGet = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const safeSet = (k, v) => { try { localStorage.setItem(k, v); return true; } catch (_) { return false; } };
  const safeDel = (k) => { try { localStorage.removeItem(k); return true; } catch (_) { return false; } };

  function loadPrefs() {
    try {
      const parsed = JSON.parse(safeGet(PREFS_KEY) || "{}");
      const mode = parsed.mode === "bass" ? "bass" : "guitar";
      const list = INSTRUMENTS[mode];
      const model = list.some((m) => m.id === parsed.model) ? parsed.model : list[0].id;
      return { mode, model };
    } catch (_) {
      return { mode: "guitar", model: "strat" };
    }
  }

  function savePrefs(prefs) {
    safeSet(PREFS_KEY, JSON.stringify(prefs));
  }

  const stripDiacritics = (s) => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const escapeHtml = (s) => (s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const normalizeForMatch = (s) => (s || "").normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function cleanTrackTitle(raw) {
    return (raw || "")
      .replace(/\s*[-–—]\s*(\d{4}\s*)?(remaster(ed)?|live|acoustic|demo|mono|stereo|radio edit|single version|album version|instrumental|bonus track|deluxe|anniversary|explicit|clean).*$/i, "")
      .replace(/\s*[\(\[]\s*(\d{4}\s*)?(remaster(ed)?|live|acoustic|demo|mono|stereo|radio edit|single|album|instrumental|bonus|deluxe|anniversary|feat\.?|ft\.?|with\s+).*?[\)\]]/gi, "")
      .replace(/\s+/g, " ").trim();
  }

  function slugify(s) {
    const ascii = stripDiacritics(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    if (ascii) return ascii;
    return (s || "").normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "track";
  }

  function getCurrentTrackInfo() {
    const item = Spicetify.Player?.data?.item;
    if (!item) return null;
    const meta = item.metadata || {};
    const rawTitle = item.name || meta.title || "";
    const rawArtist = (Array.isArray(item.artists) && item.artists.map((a) => a.name).join(", ")) || meta.artist_name || meta.album_artist_name || "";
    if (!rawTitle) return null;

    const cleanTitle = cleanTrackTitle(rawTitle) || rawTitle;
    const cleanArtist = rawArtist.split(",")[0].trim() || rawArtist;
    const searchQuery = [stripDiacritics(cleanArtist), stripDiacritics(cleanTitle)].filter(Boolean).join(" ").trim();
    const baseNorm = `${normalizeForMatch(cleanArtist)}::${normalizeForMatch(cleanTitle)}`;

    return {
      rawTitle,
      rawArtist,
      cleanTitle,
      cleanArtist,
      searchQuery,
      storageKey: `${STORAGE_PREFIX}${baseNorm}`,
      legacyKey: `${LEGACY_PREFIX}${rawArtist}-${rawTitle}`
    };
  }

  function openExternalUrl(url) {
    try {
      if (Spicetify.Platform?.ExternalUrls?.open) {
        Spicetify.Platform.ExternalUrls.open(url);
        return;
      }
    } catch (_) {}
    try { window.open(url, "_blank", "noopener,noreferrer"); } catch (_) {}
  }

  // ───────────────────────── Tab lookup & inline extraction ─────────────────────────

  const fallbackUrl = (id, track, mode = "guitar") => {
    const suffix = mode === "bass" ? " bass" : "";
    const q = encodeURIComponent(`${track.searchQuery}${suffix}`);
    if (id === "songsterr") return `https://www.songsterr.com/?pattern=${q}`;
    if (id === "ug") return `https://www.ultimate-guitar.com/search.php?search_type=title&value=${q}`;
    return `https://duckduckgo.com/?q=${encodeURIComponent(`${track.searchQuery} ${mode} tab`)}`;
  };

  async function fetchTextWithTimeout(url, timeoutMs = 4500) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      return res.ok ? await res.text() : null;
    } catch (_) {
      return null;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async function runBoundedRelay(targetUrl, validate, timeoutMs = 4500) {
    const enc = encodeURIComponent(targetUrl);
    const relays = [
      async () => {
        const raw = await fetchTextWithTimeout(`https://api.allorigins.win/get?url=${enc}`, timeoutMs);
        try { const c = JSON.parse(raw)?.contents; return typeof c === "string" ? c : null; } catch (_) { return null; }
      },
      () => fetchTextWithTimeout(`https://api.codetabs.com/v1/proxy?quest=${enc}`, timeoutMs),
      () => fetchTextWithTimeout(`https://corsproxy.io/?url=${enc}`, timeoutMs)
    ];
    for (let i = 0; i < relays.length; i += 2) {
      const results = await Promise.all(relays.slice(i, i + 2).map((fn) => fn()));
      for (const text of results) {
        const hit = validate(text);
        if (hit) return hit;
      }
    }
    return null;
  }

  function extractSongList(payload) {
    let data = payload;
    if (typeof data === "string") {
      try { data = JSON.parse(data); } catch (_) { return null; }
    }
    if (!data) return null;
    if (data.body !== undefined) return extractSongList(data.body);
    return Array.isArray(data) ? data : (data.records || data.songs || data.results || data.data || null);
  }

  function matchBestSongsterrUrl(text, track) {
    const songs = extractSongList(text);
    if (!Array.isArray(songs) || !songs.length) return null;
    const targetArtist = normalizeForMatch(track.cleanArtist);
    const targetTitle = normalizeForMatch(track.cleanTitle);

    let best = null;
    let bestScore = 0;
    for (const song of songs.slice(0, 12)) {
      const title = normalizeForMatch(song?.title || "");
      const artist = normalizeForMatch(typeof song?.artist === "string" ? song.artist : (song?.artist?.name || ""));
      if (!title) continue;
      let score = title === targetTitle ? 60 : (title.includes(targetTitle) || targetTitle.includes(title) ? 35 : 0);
      if (targetArtist) {
        score += artist === targetArtist ? 60 : (artist.includes(targetArtist) || targetArtist.includes(artist) ? 35 : -40);
      }
      if (score > bestScore) { bestScore = score; best = song; }
    }

    const id = best?.songId ?? best?.id ?? null;
    if (!best || !id || bestScore < 50) return null;
    const artist = typeof best.artist === "string" ? best.artist : (best.artist?.name || track.cleanArtist || "artist");
    return `https://www.songsterr.com/a/wsa/${slugify(artist)}-${slugify(best.title || track.cleanTitle || "song")}-tab-s${id}`;
  }

  function collectSearchUrls(html, urlPattern, limit = 5) {
    if (!html || typeof html !== "string") return [];
    const urls = [];
    let m;
    const uddgRe = /uddg=([^&"'\s<>]+)/gi;
    while ((m = uddgRe.exec(html)) !== null) {
      try { urls.push(decodeURIComponent(m[1])); } catch (_) {}
    }
    const rawRe = /https?:\/\/[^\s"'<>]+/gi;
    while ((m = rawRe.exec(html)) !== null) urls.push(m[0].replace(/&amp;/g, "&"));

    const seen = new Set();
    const hits = [];
    for (const u of urls) {
      const clean = u.split("#")[0].split("?")[0];
      if (urlPattern.test(clean) && !seen.has(clean)) {
        seen.add(clean);
        hits.push(clean);
        if (hits.length >= limit) break;
      }
    }
    return hits;
  }

  function resolveDirectUrlViaSearch(query, urlPattern) {
    return runBoundedRelay(`https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`, (html) => {
      const hits = collectSearchUrls(html, urlPattern, 1);
      return hits[0] || null;
    });
  }

  function cleanUgMarkup(raw) {
    return (raw || "")
      .replace(/\r\n/g, "\n")
      .replace(/\[\/?tab\]/gi, "")
      .replace(/\[ch\](.*?)\[\/ch\]/gi, "$1")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function parseUgPageHtml(html, url) {
    if (!html || typeof html !== "string") return null;
    try {
      const doc = new DOMParser().parseFromString(html, "text/html");
      const storeEl = doc.querySelector(".js-store[data-content]");
      if (!storeEl) return null;
      const json = JSON.parse(storeEl.getAttribute("data-content"));
      const view = json?.store?.page?.data?.tab_view;
      const tabInfo = json?.store?.page?.data?.tab;
      const rawContent = view?.wiki_tab?.content;
      if (!rawContent || typeof rawContent !== "string") return null;

      const content = cleanUgMarkup(rawContent);
      if (content.length < 40) return null;

      const meta = view?.meta || {};
      return {
        source: "Ultimate Guitar",
        url,
        type: tabInfo?.type || "Tab",
        tuning: meta.tuning?.value || meta.tuning?.name || "",
        capo: meta.capo ? `Capo ${meta.capo}` : "",
        difficulty: meta.difficulty || "",
        content
      };
    } catch (_) {
      return null;
    }
  }

  function parseFallbackTabHtml(html, url) {
    if (!html || typeof html !== "string") return null;
    try {
      const doc = new DOMParser().parseFromString(html, "text/html");
      const pres = Array.from(doc.querySelectorAll("pre"));
      let bestText = "";
      for (const pre of pres) {
        const txt = (pre.textContent || "").replace(/\r\n/g, "\n").trim();
        if (txt.length > bestText.length && (/[eBGDAE]\|[-0-9hbp\/\\~x]+/.test(txt) || /\b[A-G](#|b)?(m|maj|min|sus|dim|aug|7|9)?\b/.test(txt))) {
          bestText = txt;
        }
      }
      if (bestText.length < 60) return null;
      const host = new URL(url).hostname.replace(/^www\./, "");
      return {
        source: host,
        url,
        type: "Tab",
        tuning: "",
        capo: "",
        difficulty: "",
        content: bestText
      };
    } catch (_) {
      return null;
    }
  }

  const inlineTabCache = new Map();
  const inlineTabInFlight = new Map();

  async function fetchInlineTab(track, mode = "guitar", forceRefresh = false) {
    const cacheKey = `${mode}::${track.storageKey}`;
    if (!forceRefresh) {
      const cached = inlineTabCache.get(cacheKey);
      if (cached && !(cached.expiresAt && Date.now() > cached.expiresAt)) return cached;
      if (inlineTabInFlight.has(cacheKey)) return inlineTabInFlight.get(cacheKey);
    }

    const job = (async () => {
      const modeWord = mode === "bass" ? "bass" : "guitar";
      const ugQuery = mode === "bass"
        ? `site:tabs.ultimate-guitar.com/tab ${track.searchQuery} bass`
        : `site:tabs.ultimate-guitar.com/tab ${track.searchQuery}`;

      const ugUrls = await runBoundedRelay(
        `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(ugQuery)}`,
        (html) => {
          const list = collectSearchUrls(html, /^https?:\/\/tabs\.ultimate-guitar\.com\/tab\/[a-z0-9-]+\/[a-z0-9-]+-\d+/i, 3);
          return list.length ? list : null;
        }
      );

      if (ugUrls && ugUrls.length) {
        const ordered = mode === "bass"
          ? [...ugUrls.filter((u) => /bass/i.test(u)), ...ugUrls.filter((u) => !/bass/i.test(u))]
          : [...ugUrls.filter((u) => !/bass/i.test(u)), ...ugUrls.filter((u) => /bass/i.test(u))];

        for (const candidateUrl of ordered.slice(0, 2)) {
          const parsed = await runBoundedRelay(candidateUrl, (html) => parseUgPageHtml(html, candidateUrl), 5500);
          if (parsed) {
            inlineTabCache.set(cacheKey, parsed);
            return parsed;
          }
        }
      }

      const webQuery = `"${track.cleanArtist}" "${track.cleanTitle}" ${modeWord} tab (site:guitaretab.com OR site:e-chords.com OR site:azchords.com)`;
      const webUrls = await runBoundedRelay(
        `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(webQuery)}`,
        (html) => {
          const list = collectSearchUrls(html, /^https?:\/\/(www\.)?(guitaretab\.com|e-chords\.com|azchords\.com)\/[^\s"'<>]+/i, 2);
          return list.length ? list : null;
        }
      );

      if (webUrls && webUrls.length) {
        for (const candidateUrl of webUrls) {
          const parsed = await runBoundedRelay(candidateUrl, (html) => parseFallbackTabHtml(html, candidateUrl), 5000);
          if (parsed) {
            inlineTabCache.set(cacheKey, parsed);
            return parsed;
          }
        }
      }

      const miss = { content: null, expiresAt: Date.now() + NEGATIVE_TTL_MS };
      inlineTabCache.set(cacheKey, miss);
      return miss;
    })().finally(() => inlineTabInFlight.delete(cacheKey));

    inlineTabInFlight.set(cacheKey, job);
    return job;
  }

  const finders = {
    async songsterr(track, mode) {
      const q = encodeURIComponent(`${track.searchQuery}${mode === "bass" ? " bass" : ""}`);
      const searchApi = `https://www.songsterr.com/api/search?pattern=${q}`;
      const songsApi = `https://www.songsterr.com/api/songs?size=20&pattern=${q}`;
      return matchBestSongsterrUrl(await fetchTextWithTimeout(searchApi, 2200), track)
        || matchBestSongsterrUrl(await fetchTextWithTimeout(songsApi, 2200), track)
        || await runBoundedRelay(searchApi, (t) => matchBestSongsterrUrl(t, track))
        || await resolveDirectUrlViaSearch(`site:songsterr.com/a/wsa ${track.searchQuery}`, /^https?:\/\/(www\.)?songsterr\.com\/a\/wsa\/[a-z0-9-]+-tab-s\d+/i);
    },
    ug(track, mode) {
      const extra = mode === "bass" ? " bass" : "";
      return resolveDirectUrlViaSearch(
        `site:tabs.ultimate-guitar.com/tab ${track.searchQuery}${extra}`,
        /^https?:\/\/tabs\.ultimate-guitar\.com\/tab\/[a-z0-9-]+\/[a-z0-9-]+-\d+/i
      );
    }
  };

  const tabCache = { songsterr: new Map(), ug: new Map() };
  const tabInFlight = { songsterr: new Map(), ug: new Map() };

  async function resolveTab(id, track, mode = "guitar") {
    if (!finders[id]) return { url: fallbackUrl(id, track, mode), isDirect: false };
    const cache = tabCache[id];
    const key = `${mode}::${track.storageKey}`;

    const cached = cache.get(key);
    if (cached && !(cached.expiresAt && Date.now() > cached.expiresAt)) return cached;
    if (tabInFlight[id].has(key)) return tabInFlight[id].get(key);

    const job = (async () => {
      let direct = null;
      try { direct = await finders[id](track, mode); } catch (_) {}
      const res = direct
        ? { url: direct, isDirect: true }
        : { url: fallbackUrl(id, track, mode), isDirect: false, expiresAt: Date.now() + NEGATIVE_TTL_MS };
      cache.set(key, res);
      return res;
    })().finally(() => tabInFlight[id].delete(key));

    tabInFlight[id].set(key, job);
    return job;
  }

  let prefetchTimer = null;
  function scheduleBackgroundPrefetch() {
    clearTimeout(prefetchTimer);
    prefetchTimer = setTimeout(() => {
      const track = getCurrentTrackInfo();
      if (!track) return;
      const { mode } = loadPrefs();
      fetchInlineTab(track, mode);
      resolveTab("songsterr", track, mode);
      resolveTab("ug", track, mode);
    }, 500);
  }

  // ───────────────────────── Notes storage ─────────────────────────

  function loadNotes(track) {
    const cur = safeGet(track.storageKey);
    if (cur !== null) return cur;
    const legacy = safeGet(track.legacyKey);
    if (legacy !== null) {
      safeSet(track.storageKey, legacy);
      safeDel(track.legacyKey);
      return legacy;
    }
    return "";
  }

  function saveNotes(track, text) {
    const ok = text ? safeSet(track.storageKey, text) : safeDel(track.storageKey);
    safeDel(track.legacyKey);
    return ok;
  }

  // ───────────────────────── Pitch detection ─────────────────────────

  function detectPitchYIN(buffer, sampleRate) {
    const halfLen = Math.floor(buffer.length / 2);
    let energy = 0;
    for (let i = 0; i < buffer.length; i++) energy += buffer[i] * buffer[i];
    if (Math.sqrt(energy / buffer.length) < 0.015) return -1;

    const minLag = Math.max(2, Math.floor(sampleRate / 1200));
    const maxLag = Math.min(halfLen - 1, Math.floor(sampleRate / 28));
    if (maxLag <= minLag) return -1;

    const yin = new Float32Array(maxLag + 1);
    yin[0] = 1;
    let runningSum = 0;
    for (let tau = 1; tau <= maxLag; tau++) {
      let sum = 0;
      for (let i = 0; i < halfLen; i++) {
        const d = buffer[i] - buffer[i + tau];
        sum += d * d;
      }
      runningSum += sum;
      yin[tau] = runningSum > 0 ? (sum * tau) / runningSum : 1;
    }

    let tauEst = -1;
    for (let tau = minLag; tau <= maxLag; tau++) {
      if (yin[tau] < 0.15) {
        while (tau + 1 <= maxLag && yin[tau + 1] < yin[tau]) tau++;
        tauEst = tau;
        break;
      }
    }
    if (tauEst === -1) return -1;

    let betterTau = tauEst;
    if (tauEst > minLag && tauEst < maxLag) {
      const s0 = yin[tauEst - 1], s1 = yin[tauEst], s2 = yin[tauEst + 1];
      const denom = 2 * (2 * s1 - s2 - s0);
      if (denom !== 0) betterTau = tauEst + (s2 - s0) / denom;
    }

    const freq = sampleRate / betterTau;
    return freq >= 28 && freq <= 1200 ? freq : -1;
  }

  function evaluatePitch(freq, strings) {
    let best = null;
    for (const [label, target] of strings) {
      const cents = 1200 * Math.log2(freq / target);
      if (!best || Math.abs(cents) < Math.abs(best.cents)) best = { label, target, cents };
    }
    if (best && Math.abs(best.cents) <= 150) {
      return { note: best.label, cents: Math.round(best.cents), detail: `${freq.toFixed(1)} Hz -> ${best.target.toFixed(1)} Hz` };
    }
    const noteNum = 12 * Math.log2(freq / 440);
    const rounded = Math.round(noteNum);
    const midi = rounded + 69;
    return {
      note: `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`,
      cents: Math.round((noteNum - rounded) * 100),
      detail: `${freq.toFixed(1)} Hz`
    };
  }

  // ───────────────────────── Tuner (audio) ─────────────────────────

  function createTuner(ui, getStrings, getToneProfile) {
    let toneCtx = null;
    let micCtx = null;
    let micStream = null;
    let raf = 0;
    let session = 0;
    let running = false;

    const show = ({ note = "--", text = "", cents = 0, inTune = false }) => {
      ui.note.textContent = note;
      ui.note.classList.toggle("sgt-ok", inTune);
      ui.readout.textContent = text;
      ui.needle.style.left = `${50 + Math.max(-50, Math.min(50, cents))}%`;
      ui.needle.classList.toggle("sgt-ok", inTune);
    };

    function stopMic() {
      session++;
      running = false;
      cancelAnimationFrame(raf);
      raf = 0;
      micStream?.getTracks().forEach((t) => t.stop());
      micStream = null;
      micCtx?.close().catch(() => {});
      micCtx = null;
      ui.mic.disabled = false;
      ui.mic.textContent = "Mic";
      ui.mic.classList.remove("sgt-on");
    }

    function destroy() {
      stopMic();
      toneCtx?.close().catch(() => {});
      toneCtx = null;
    }

    function playTone(freq, label) {
      stopMic();
      try {
        if (!toneCtx || toneCtx.state === "closed") toneCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (toneCtx.state === "suspended") toneCtx.resume();

        const profile = getToneProfile();
        const t = toneCtx.currentTime;
        const osc1 = toneCtx.createOscillator();
        const osc2 = toneCtx.createOscillator();
        const filter = toneCtx.createBiquadFilter();
        const gain = toneCtx.createGain();

        osc1.type = profile.osc1;
        osc1.frequency.setValueAtTime(freq, t);
        osc2.type = profile.osc2;
        osc2.frequency.setValueAtTime(freq * profile.mult2, t);
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(freq * profile.cutoff, t);
        filter.frequency.exponentialRampToValueAtTime(freq * 1.5, t + 2.2);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(profile.gain, t + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0008, t + 2.4);

        osc1.connect(filter);
        osc2.connect(filter);
        filter.connect(gain);
        gain.connect(toneCtx.destination);
        osc1.start(t); osc2.start(t);
        osc1.stop(t + 2.5); osc2.stop(t + 2.5);

        show({ note: label, text: `Reference ${freq.toFixed(2)} Hz`, inTune: true });
      } catch (_) {
        show({ text: "Audio playback is blocked" });
      }
    }

    async function toggleMic() {
      if (running) {
        stopMic();
        show({ text: "Mic stopped" });
        return;
      }

      const id = ++session;
      ui.mic.disabled = true;
      ui.mic.textContent = "Starting...";
      let stream = null;

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
        });
        if (id !== session || !ui.root.isConnected) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        micCtx = new (window.AudioContext || window.webkitAudioContext)();
        micStream = stream;
        stream = null;

        const analyser = micCtx.createAnalyser();
        analyser.fftSize = 4096;
        micCtx.createMediaStreamSource(micStream).connect(analyser);
        const buffer = new Float32Array(analyser.fftSize);

        running = true;
        ui.mic.disabled = false;
        ui.mic.textContent = "Stop";
        ui.mic.classList.add("sgt-on");
        show({ text: "Pluck one string" });

        let lastCheck = 0;
        let lastSignal = 0;
        let smoothed = null;

        const loop = (now) => {
          if (!running || id !== session || !micCtx) return;
          if (now - lastCheck >= 40) {
            lastCheck = now;
            analyser.getFloatTimeDomainData(buffer);
            const raw = detectPitchYIN(buffer, micCtx.sampleRate);
            if (raw !== -1) {
              lastSignal = now;
              smoothed = (!smoothed || Math.abs(12 * Math.log2(raw / smoothed)) > 1.5) ? raw : smoothed * 0.65 + raw * 0.35;
              const info = evaluatePitch(smoothed, getStrings());
              const inTune = Math.abs(info.cents) <= 4;
              const advice = inTune ? "In tune" : info.cents < 0 ? `Tune up ${-info.cents}c` : `Tune down ${info.cents}c`;
              show({ note: info.note, text: `${advice} · ${info.detail}`, cents: info.cents, inTune });
            } else if (lastSignal && now - lastSignal > 1200) {
              lastSignal = 0;
              smoothed = null;
              show({ text: "Listening..." });
            }
          }
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      } catch (_) {
        stream?.getTracks().forEach((t) => t.stop());
        if (id === session) {
          stopMic();
          show({ text: "Mic blocked — click a string button to tune by ear" });
        }
      }
    }

    return { playTone, toggleMic, stopMic, destroy, show };
  }

  // ───────────────────────── Styles (Matte Frosted Bento) ─────────────────────────

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      #${MODAL_ID},
      #${CHANGELOG_ID} {
        position: fixed;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
        background: rgba(0, 0, 0, 0.42);
        font-family: var(--encore-body-font-stack, var(--font-family, CircularSp, -apple-system, BlinkMacSystemFont, system-ui, sans-serif));
        -webkit-font-smoothing: antialiased;
        animation: sgt-fade-in 0.16s ease-out;
      }

      #${MODAL_ID} {
        z-index: 99998;
      }

      #${CHANGELOG_ID} {
        z-index: 99999;
      }

      .sgt-card {
        width: 100%;
        max-width: 780px;
        max-height: 88vh;
        display: flex;
        flex-direction: column;
        gap: 14px;
        padding: 20px 22px 16px;
        border-radius: 22px;
        color: rgba(255, 255, 255, 0.94);
        background: rgba(20, 20, 24, 0.54);
        -webkit-backdrop-filter: blur(32px) saturate(1.15);
        backdrop-filter: blur(32px) saturate(1.15);
        border: 1px solid rgba(255, 255, 255, 0.11);
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.48);
        animation: sgt-scale-in 0.18s cubic-bezier(0.2, 0.8, 0.2, 1);
      }

      .sgt-card.sgt-wide {
        max-width: 1160px;
        height: 88vh;
      }

      .sgt-changelog-card {
        max-width: 560px;
        max-height: 82vh;
        background: rgba(22, 22, 27, 0.72);
      }

      .sgt-row {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }

      .sgt-spread {
        justify-content: space-between;
      }

      /* ── Top Utility Bar ────────────────────────────────────────────── */
      .sgt-topbar {
        display: flex;
        align-items: center;
        gap: 8px;
      }

      .sgt-now-pill {
        flex: 1;
        min-width: 0;
        height: 38px;
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 0 14px;
        border-radius: 12px;
        background: rgba(0, 0, 0, 0.24);
        border: 1px solid rgba(255, 255, 255, 0.06);
      }

      .sgt-now-icon {
        color: rgba(255, 255, 255, 0.45);
        flex-shrink: 0;
        display: flex;
      }

      .sgt-now {
        font-size: 13px;
        color: rgba(255, 255, 255, 0.62);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .sgt-now strong {
        color: #fff;
        font-weight: 600;
      }

      .sgt-win-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        height: 38px;
        min-width: 38px;
        padding: 0 11px;
        border-radius: 12px;
        background: rgba(255, 255, 255, 0.055);
        border: 1px solid rgba(255, 255, 255, 0.08);
        color: rgba(255, 255, 255, 0.78);
        font-family: inherit;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
        transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
      }

      .sgt-win-btn:hover {
        background: rgba(255, 255, 255, 0.11);
        border-color: rgba(255, 255, 255, 0.16);
        color: #fff;
      }

      .sgt-win-btn:focus-visible {
        outline: 2px solid rgba(255, 255, 255, 0.7);
        outline-offset: 1px;
      }

      .sgt-win-btn span {
        font-size: 11px;
        color: rgba(255, 255, 255, 0.45);
      }

      /* ── Section Header + Gear / External Controls ──────────────────── */
      .sgt-section-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
      }

      .sgt-title-group {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
      }

      .sgt-title {
        margin: 0;
        font-size: 20px;
        font-weight: 600;
        letter-spacing: -0.02em;
        color: #fff;
      }

      .sgt-gear-spec {
        font-size: 11.5px;
        color: rgba(255, 255, 255, 0.48);
        padding: 3px 9px;
        border-radius: 8px;
        background: rgba(255, 255, 255, 0.04);
        border: 1px solid rgba(255, 255, 255, 0.06);
      }

      .sgt-source {
        position: relative;
        display: inline-flex;
        align-items: center;
        gap: 7px;
        height: 32px;
        padding: 0 11px;
        border-radius: 9px;
        background: rgba(255, 255, 255, 0.055);
        border: 1px solid rgba(255, 255, 255, 0.08);
        color: rgba(255, 255, 255, 0.88);
        font-family: inherit;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
        transition: background-color 0.14s ease, border-color 0.14s ease;
      }

      .sgt-source:hover {
        background: rgba(255, 255, 255, 0.11);
        border-color: rgba(255, 255, 255, 0.16);
        color: #fff;
      }

      .sgt-source:focus-visible {
        outline: 2px solid rgba(255, 255, 255, 0.7);
        outline-offset: 1px;
      }

      .sgt-source::before {
        content: "";
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: rgba(255, 255, 255, 0.28);
        flex-shrink: 0;
      }

      .sgt-source[data-state="direct"]::before {
        background: #34d399;
      }

      .sgt-source[data-state="pending"]::before {
        background: #fbbf24;
      }

      .sgt-source kbd {
        font-family: inherit;
        font-size: 10px;
        color: rgba(255, 255, 255, 0.42);
      }

      /* ── Segmented Pill Trays ───────────────────────────────────────── */
      .sgt-segment-tray {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        padding: 3px;
        border-radius: 10px;
        background: rgba(0, 0, 0, 0.25);
        border: 1px solid rgba(255, 255, 255, 0.06);
      }

      .sgt-btn,
      .sgt-select {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        height: 27px;
        padding: 0 10px;
        border: 0;
        border-radius: 7px;
        background: transparent;
        color: rgba(255, 255, 255, 0.72);
        font-family: inherit;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
        transition: background-color 0.14s ease, color 0.14s ease;
      }

      .sgt-btn:hover:not(:disabled),
      .sgt-select:hover:not(:disabled) {
        background: rgba(255, 255, 255, 0.09);
        color: #fff;
      }

      .sgt-btn:disabled,
      .sgt-select:disabled {
        opacity: 0.4;
        cursor: not-allowed;
      }

      .sgt-btn:focus-visible,
      .sgt-select:focus-visible,
      .sgt-textarea:focus-visible,
      .sgt-online-pre:focus-visible,
      .sgt-footer-btn:focus-visible {
        outline: 2px solid rgba(255, 255, 255, 0.7);
        outline-offset: 1px;
      }

      .sgt-btn.sgt-on {
        background: rgba(255, 255, 255, 0.14);
        color: #fff;
      }

      .sgt-btn[data-armed="true"] {
        background: rgba(248, 113, 113, 0.2);
        color: #fca5a5;
      }

      .sgt-select {
        color-scheme: dark;
      }

      .sgt-select option {
        background: #1c1c20;
        color: #f4f4f6;
      }

      /* ── Bento Card: Main Workspace (Online Tab + My Notes) ─────────── */
      .sgt-workspace {
        display: flex;
        flex-direction: column;
        gap: 11px;
        flex: 1;
        min-height: 0;
        padding: 14px 16px;
        border-radius: 16px;
        background: rgba(255, 255, 255, 0.04);
        border: 1px solid rgba(255, 255, 255, 0.08);
      }

      .sgt-status {
        font-size: 11px;
        font-weight: 500;
        color: #34d399;
      }

      .sgt-pane {
        display: none;
        flex-direction: column;
        gap: 10px;
        flex: 1;
        min-height: 0;
      }

      .sgt-pane.sgt-active {
        display: flex;
      }

      .sgt-meta-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
        font-size: 11.5px;
        color: rgba(255, 255, 255, 0.56);
      }

      .sgt-meta-badges {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }

      .sgt-badge {
        padding: 2px 8px;
        border-radius: 6px;
        background: rgba(255, 255, 255, 0.06);
        border: 1px solid rgba(255, 255, 255, 0.07);
        color: rgba(255, 255, 255, 0.8);
        font-size: 11px;
        font-weight: 500;
      }

      .sgt-badge-green {
        background: rgba(52, 211, 153, 0.14);
        border-color: rgba(52, 211, 153, 0.28);
        color: #6ee7b7;
      }

      .sgt-online-pre,
      .sgt-textarea {
        flex: 1;
        min-height: 240px;
        width: 100%;
        box-sizing: border-box;
        margin: 0;
        background: rgba(0, 0, 0, 0.22);
        color: rgba(255, 255, 255, 0.92);
        border: 1px solid rgba(255, 255, 255, 0.06);
        border-radius: 12px;
        padding: 13px 15px;
        font: 12.5px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        white-space: pre;
        overflow: auto;
        scrollbar-width: thin;
        scrollbar-color: rgba(255, 255, 255, 0.18) transparent;
      }

      .sgt-textarea {
        resize: vertical;
      }

      .sgt-textarea::placeholder {
        color: rgba(255, 255, 255, 0.34);
        font-family: var(--encore-body-font-stack, system-ui, sans-serif);
      }

      .sgt-card.sgt-wide .sgt-textarea {
        resize: none;
      }

      .sgt-online-empty {
        flex: 1;
        min-height: 240px;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 10px;
        padding: 24px;
        text-align: center;
        border-radius: 12px;
        background: rgba(0, 0, 0, 0.22);
        border: 1px solid rgba(255, 255, 255, 0.06);
        color: rgba(255, 255, 255, 0.58);
        font-size: 13px;
      }

      /* ── Bento Card: Tuner ──────────────────────────────────────────── */
      .sgt-tuner {
        display: none;
        flex-direction: column;
        gap: 11px;
        padding: 13px 15px;
        border-radius: 16px;
        background: rgba(255, 255, 255, 0.04);
        border: 1px solid rgba(255, 255, 255, 0.08);
      }

      .sgt-tuner.sgt-open {
        display: flex;
      }

      .sgt-string {
        min-width: 34px;
        height: 27px;
        padding: 0 8px;
        border: 0;
        border-radius: 7px;
        background: transparent;
        color: rgba(255, 255, 255, 0.85);
        font-family: inherit;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        transition: background-color 0.14s ease, color 0.14s ease;
      }

      .sgt-string:hover {
        background: rgba(255, 255, 255, 0.11);
        color: #fff;
      }

      .sgt-string:focus-visible {
        outline: 2px solid rgba(255, 255, 255, 0.7);
      }

      .sgt-tuner-row {
        display: flex;
        align-items: center;
        gap: 14px;
      }

      .sgt-note {
        min-width: 44px;
        font-size: 20px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        color: #fff;
      }

      .sgt-note.sgt-ok {
        color: #34d399;
      }

      .sgt-readout {
        min-width: 185px;
        font-size: 11.5px;
        color: rgba(255, 255, 255, 0.58);
        font-family: ui-monospace, Menlo, Consolas, monospace;
      }

      .sgt-meter {
        position: relative;
        flex: 1;
        height: 6px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.1);
        overflow: visible;
      }

      .sgt-meter::before {
        content: "";
        position: absolute;
        left: 50%;
        top: -3px;
        bottom: -3px;
        width: 2px;
        margin-left: -1px;
        border-radius: 2px;
        background: rgba(255, 255, 255, 0.45);
        z-index: 1;
      }

      .sgt-needle {
        position: absolute;
        top: 0;
        bottom: 0;
        width: 14px;
        margin-left: -7px;
        left: 50%;
        border-radius: 999px;
        background: #fbbf24;
        transition: left 0.08s ease, background-color 0.15s ease;
        z-index: 2;
      }

      .sgt-needle.sgt-ok {
        background: #34d399;
      }

      /* ── Update Log List ────────────────────────────────────────────── */
      .sgt-log-scroll {
        display: flex;
        flex-direction: column;
        gap: 10px;
        overflow-y: auto;
        padding-right: 2px;
        scrollbar-width: thin;
        scrollbar-color: rgba(255, 255, 255, 0.18) transparent;
      }

      .sgt-log-entry {
        padding: 13px 15px;
        border-radius: 14px;
        background: rgba(255, 255, 255, 0.04);
        border: 1px solid rgba(255, 255, 255, 0.08);
      }

      .sgt-log-entry.sgt-log-latest {
        background: rgba(255, 255, 255, 0.065);
        border-color: rgba(255, 255, 255, 0.14);
      }

      .sgt-log-title {
        margin: 8px 0 6px;
        font-size: 13.5px;
        font-weight: 600;
        color: #fff;
      }

      .sgt-log-list {
        margin: 0;
        padding-left: 16px;
        display: flex;
        flex-direction: column;
        gap: 5px;
        font-size: 12.5px;
        line-height: 1.45;
        color: rgba(255, 255, 255, 0.76);
      }

      /* ── Footer ─────────────────────────────────────────────────────── */
      .sgt-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        font-size: 11.5px;
        color: rgba(255, 255, 255, 0.44);
      }

      .sgt-footer-btn {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        height: 32px;
        padding: 0 13px;
        border-radius: 9px;
        background: rgba(255, 255, 255, 0.055);
        border: 1px solid rgba(255, 255, 255, 0.08);
        color: rgba(255, 255, 255, 0.85);
        font-family: inherit;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
        transition: background-color 0.14s ease, border-color 0.14s ease;
      }

      .sgt-footer-btn:hover {
        background: rgba(255, 255, 255, 0.11);
        border-color: rgba(255, 255, 255, 0.16);
        color: #fff;
      }

      .sgt-footer-btn.sgt-on {
        background: rgba(255, 255, 255, 0.15);
        border-color: rgba(255, 255, 255, 0.24);
        color: #fff;
      }

      .sgt-footer-btn.sgt-primary {
        background: rgba(255, 255, 255, 0.14);
        border-color: rgba(255, 255, 255, 0.22);
        color: #fff;
      }

      .sgt-footer-btn.sgt-primary:hover {
        background: rgba(255, 255, 255, 0.22);
      }

      @keyframes sgt-fade-in {
        from { opacity: 0; }
        to { opacity: 1; }
      }

      @keyframes sgt-scale-in {
        from { opacity: 0; transform: scale(0.98); }
        to { opacity: 1; transform: scale(1); }
      }
    `;
    document.head.appendChild(style);
  }

  // ───────────────────────── Update Log Modal ─────────────────────────

  function closeChangelog() {
    document.getElementById(CHANGELOG_ID)?.remove();
  }

  function openChangelog({ standalone = false, isAutoUpdate = false } = {}) {
    injectStyles();
    closeChangelog();

    const logOverlay = document.createElement("div");
    logOverlay.id = CHANGELOG_ID;

    const closeSelf = () => {
      document.removeEventListener("keydown", onLogKey, true);
      logOverlay.remove();
    };

    const onLogKey = (e) => {
      if (!logOverlay.isConnected) return closeSelf();
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        closeSelf();
      }
    };
    document.addEventListener("keydown", onLogKey, true);

    logOverlay.addEventListener("mousedown", (e) => {
      if (e.target === logOverlay) closeSelf();
    });

    const entriesHtml = CHANGELOG.map((entry, idx) => `
      <div class="sgt-log-entry${idx === 0 ? " sgt-log-latest" : ""}">
        <div class="sgt-row sgt-spread">
          <div class="sgt-meta-badges">
            <span class="sgt-badge${idx === 0 ? " sgt-badge-green" : ""}">v${escapeHtml(entry.version)}</span>
            ${idx === 0 && isAutoUpdate ? `<span class="sgt-badge sgt-badge-green">Updated</span>` : ""}
          </div>
          <span style="font-size:11px;color:rgba(255,255,255,0.42)">${escapeHtml(entry.date)}</span>
        </div>
        <div class="sgt-log-title">${escapeHtml(entry.title)}</div>
        <ul class="sgt-log-list">
          ${entry.items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}
        </ul>
      </div>
    `).join("");

    logOverlay.innerHTML = `
      <div class="sgt-card sgt-changelog-card" role="dialog" aria-modal="true" aria-label="Guitar Tabs Update Log">
        <div class="sgt-row sgt-spread">
          <div class="sgt-title-group">
            <h2 class="sgt-title">${isAutoUpdate ? "Guitar Tabs Updated" : "Update Log"}</h2>
            <span class="sgt-badge">v${escapeHtml(VERSION)}</span>
          </div>
          <button class="sgt-win-btn" id="sgt-log-close" title="Close (Esc)" aria-label="Close"><span>Esc</span>&times;</button>
        </div>
        <div class="sgt-log-scroll">${entriesHtml}</div>
        <div class="sgt-footer">
          <span>${isAutoUpdate ? "Shown once after updating" : "Release notes"}</span>
          <div class="sgt-row">
            ${standalone ? `<button class="sgt-footer-btn sgt-primary" id="sgt-log-open-main">Open Guitar Tabs</button>` : ""}
            <button class="sgt-footer-btn" id="sgt-log-done">Close</button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(logOverlay);

    logOverlay.querySelector("#sgt-log-close").addEventListener("click", closeSelf);
    logOverlay.querySelector("#sgt-log-done").addEventListener("click", closeSelf);
    const openMainBtn = logOverlay.querySelector("#sgt-log-open-main");
    if (openMainBtn) {
      openMainBtn.addEventListener("click", () => {
        closeSelf();
        openModal();
      });
    }
    logOverlay.querySelector("#sgt-log-done").focus();
  }

  // ───────────────────────── Main Modal ─────────────────────────

  let activeSongChangeHandler = null;
  let activeKeydownHandler = null;
  let activeTuner = null;
  let prevFocus = null;

  function closeModal() {
    closeChangelog();
    activeTuner?.destroy();
    activeTuner = null;
    if (activeSongChangeHandler) {
      Spicetify.Player.removeEventListener("songchange", activeSongChangeHandler);
      activeSongChangeHandler = null;
    }
    if (activeKeydownHandler) {
      document.removeEventListener("keydown", activeKeydownHandler, true);
      activeKeydownHandler = null;
    }
    document.getElementById(MODAL_ID)?.remove();
    if (prevFocus && typeof prevFocus.focus === "function") prevFocus.focus();
    prevFocus = null;
  }

  function trapTabKey(e, container) {
    const focusables = Array.from(container.querySelectorAll("button:not([disabled]), select:not([disabled]), textarea:not([disabled]), input:not([disabled])"))
      .filter((el) => el.offsetParent !== null);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  async function openModal() {
    injectStyles();
    closeModal();
    prevFocus = document.activeElement;

    const prefs = loadPrefs();
    let currentMode = prefs.mode;
    let currentModelId = prefs.model;
    let activeTabView = "online";
    let tabFontSize = 12.5;
    let currentOnlineTab = null;

    const getModelObj = () => INSTRUMENTS[currentMode].find((m) => m.id === currentModelId) || INSTRUMENTS[currentMode][0];

    const overlay = document.createElement("div");
    overlay.id = MODAL_ID;
    overlay.addEventListener("mousedown", (e) => { if (e.target === overlay) closeModal(); });

    overlay.innerHTML = `
      <div class="sgt-card" role="dialog" aria-modal="true" aria-label="Guitar Tabs">
        <div class="sgt-topbar">
          <div class="sgt-now-pill">
            <span class="sgt-now-icon" aria-hidden="true">
              <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor"><path d="M6 13c0 1.105-1.12 2-2.5 2S1 14.105 1 13c0-1.104 1.12-2 2.5-2s2.5.896 2.5 2zm9-2c0 1.105-1.12 2-2.5 2s-2.5-.895-2.5-2 1.12-2 2.5-2 2.5.895 2.5 2z"/><path fill-rule="evenodd" d="M14 11V2h1v9h-1zM6 3v10H5V3h1z"/><path d="M5 2.905a1 1 0 0 1 .9-.995l8-.8a1 1 0 0 1 1.1.995V3L5 4V2.905z"/></svg>
            </span>
            <div class="sgt-now" id="sgt-now" aria-live="polite">Checking current track...</div>
          </div>
          <button class="sgt-win-btn" id="sgt-expand" title="Expand / collapse" aria-label="Expand or collapse">
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 2h4v4M6 14H2v-4M14 2l-4.5 4.5M2 14l4.5-4.5"/></svg>
          </button>
          <button class="sgt-win-btn" id="sgt-close" title="Close (Esc)" aria-label="Close"><span>Esc</span>&times;</button>
        </div>

        <div class="sgt-section-head">
          <div class="sgt-title-group">
            <h2 class="sgt-title" id="sgt-heading">Guitar Tabs</h2>
            <div class="sgt-segment-tray" role="group" aria-label="Instrument type">
              <button class="sgt-btn" id="sgt-mode-guitar" data-mode="guitar">Guitar</button>
              <button class="sgt-btn" id="sgt-mode-bass" data-mode="bass">Bass</button>
            </div>
            <div class="sgt-segment-tray">
              <select class="sgt-select" id="sgt-model" aria-label="Guitar or bass model"></select>
            </div>
            <span class="sgt-gear-spec" id="sgt-gear-spec"></span>
          </div>

          <div class="sgt-row" id="sgt-sources">
            ${SOURCES.map((s) => `<button class="sgt-source" data-source="${s.id}" data-state="idle" title="Open ${escapeHtml(s.label)} (Alt+${s.key})"><span class="sgt-source-name">${escapeHtml(s.label)}</span><kbd>Alt+${s.key}</kbd></button>`).join("")}
          </div>
        </div>

        <div class="sgt-workspace">
          <div class="sgt-row sgt-spread">
            <div class="sgt-row">
              <div class="sgt-segment-tray" role="tablist" aria-label="Tab workspace view">
                <button class="sgt-btn sgt-on" id="sgt-view-online" role="tab" aria-selected="true">Online Tab</button>
                <button class="sgt-btn" id="sgt-view-notes" role="tab" aria-selected="false">My Notes</button>
              </div>
              <span class="sgt-status" id="sgt-status" aria-live="polite"></span>
            </div>

            <div class="sgt-segment-tray" id="sgt-online-tools">
              <button class="sgt-btn" id="sgt-font-down" title="Decrease font size" aria-label="Decrease font size">A-</button>
              <button class="sgt-btn" id="sgt-font-up" title="Increase font size" aria-label="Increase font size">A+</button>
              <button class="sgt-btn" id="sgt-online-copy">Copy to Notes</button>
              <button class="sgt-btn" id="sgt-online-refresh">Refresh</button>
            </div>

            <div class="sgt-segment-tray" id="sgt-notes-tools" style="display:none">
              <select class="sgt-select" id="sgt-template" aria-label="Insert tab template">
                <option value="">+ Insert...</option>
                <option value="rig">Rig &amp; tuning header</option>
                ${Object.keys(TAB_TEMPLATES).map((k) => `<option value="${escapeHtml(k)}">${escapeHtml(k)} staff</option>`).join("")}
              </select>
              <button class="sgt-btn" id="sgt-copy">Copy</button>
              <button class="sgt-btn" id="sgt-clear">Clear</button>
            </div>
          </div>

          <div class="sgt-pane sgt-active" id="sgt-pane-online">
            <div class="sgt-meta-bar" id="sgt-online-meta"></div>
            <div class="sgt-online-empty" id="sgt-online-empty">Loading online tab...</div>
            <pre class="sgt-online-pre" id="sgt-online-pre" tabindex="0" style="display:none"></pre>
          </div>

          <div class="sgt-pane" id="sgt-pane-notes">
            <textarea class="sgt-textarea" id="sgt-textarea" spellcheck="false" placeholder="Write tabs, chords, tuning or notes here. Saved automatically per song."></textarea>
          </div>
        </div>

        <div class="sgt-tuner" id="sgt-tuner">
          <div class="sgt-row sgt-spread">
            <div class="sgt-segment-tray">
              <select class="sgt-select" id="sgt-tuning" aria-label="Tuning"></select>
              <div class="sgt-row" id="sgt-strings" style="gap:2px"></div>
            </div>
            <div class="sgt-segment-tray">
              <button class="sgt-btn" id="sgt-mic">Mic</button>
            </div>
          </div>
          <div class="sgt-tuner-row">
            <span class="sgt-note" id="sgt-note">--</span>
            <span class="sgt-readout" id="sgt-readout">Click a string to hear it, or start the mic.</span>
            <div class="sgt-meter"><div class="sgt-needle" id="sgt-needle"></div></div>
          </div>
        </div>

        <div class="sgt-footer">
          <div class="sgt-row">
            <button class="sgt-footer-btn" id="sgt-tuner-toggle" aria-expanded="false">
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 2v5.5a2.5 2.5 0 0 0 5 0V2M8 10v4M6 14h4"/></svg>
              <span>Tuner</span>
            </button>
            <button class="sgt-footer-btn" id="sgt-changelog-btn" title="View update log">
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M8 5v3.5l2.2 1.3"/></svg>
              <span>v${escapeHtml(VERSION)} · Update log</span>
            </button>
          </div>
          <span>Ctrl+S save · Alt+1–3 external · T tuner · B guitar/bass · Esc close</span>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const $ = (id) => overlay.querySelector(`#${id}`);
    const card = overlay.querySelector(".sgt-card");
    const nowEl = $("sgt-now");
    const headingEl = $("sgt-heading");
    const modeGuitarBtn = $("sgt-mode-guitar");
    const modeBassBtn = $("sgt-mode-bass");
    const modelSelect = $("sgt-model");
    const gearSpecEl = $("sgt-gear-spec");

    const viewOnlineBtn = $("sgt-view-online");
    const viewNotesBtn = $("sgt-view-notes");
    const onlineTools = $("sgt-online-tools");
    const notesTools = $("sgt-notes-tools");
    const paneOnline = $("sgt-pane-online");
    const paneNotes = $("sgt-pane-notes");
    const onlineMetaEl = $("sgt-online-meta");
    const onlineEmptyEl = $("sgt-online-empty");
    const onlinePreEl = $("sgt-online-pre");
    const onlineCopyBtn = $("sgt-online-copy");
    const onlineRefreshBtn = $("sgt-online-refresh");

    const textarea = $("sgt-textarea");
    const statusEl = $("sgt-status");
    const clearBtn = $("sgt-clear");
    const copyBtn = $("sgt-copy");
    const templateSelect = $("sgt-template");
    const sourceBtns = Object.fromEntries(SOURCES.map((s) => [s.id, overlay.querySelector(`[data-source="${s.id}"]`)]));

    let track = null;
    let clearTimer = null;
    const links = {};

    // ── View Switcher (Online Tab vs My Notes) ──
    function setWorkspaceView(view) {
      activeTabView = view;
      const isOnline = view === "online";
      viewOnlineBtn.classList.toggle("sgt-on", isOnline);
      viewOnlineBtn.setAttribute("aria-selected", String(isOnline));
      viewNotesBtn.classList.toggle("sgt-on", !isOnline);
      viewNotesBtn.setAttribute("aria-selected", String(!isOnline));
      onlineTools.style.display = isOnline ? "inline-flex" : "none";
      notesTools.style.display = isOnline ? "none" : "inline-flex";
      paneOnline.classList.toggle("sgt-active", isOnline);
      paneNotes.classList.toggle("sgt-active", !isOnline);
      if (!isOnline && !textarea.disabled) textarea.focus();
    }

    viewOnlineBtn.addEventListener("click", () => setWorkspaceView("online"));
    viewNotesBtn.addEventListener("click", () => setWorkspaceView("notes"));

    $("sgt-font-down").addEventListener("click", () => {
      tabFontSize = Math.max(10.5, tabFontSize - 1);
      onlinePreEl.style.fontSize = `${tabFontSize}px`;
      textarea.style.fontSize = `${tabFontSize}px`;
    });
    $("sgt-font-up").addEventListener("click", () => {
      tabFontSize = Math.min(18, tabFontSize + 1);
      onlinePreEl.style.fontSize = `${tabFontSize}px`;
      textarea.style.fontSize = `${tabFontSize}px`;
    });

    // ── Tuner & Instrument Mode ──
    const tuningSelect = $("sgt-tuning");
    const stringsRow = $("sgt-strings");
    const tunerEl = $("sgt-tuner");
    const tunerToggle = $("sgt-tuner-toggle");

    const tuner = createTuner(
      { root: overlay, note: $("sgt-note"), readout: $("sgt-readout"), needle: $("sgt-needle"), mic: $("sgt-mic") },
      () => TUNINGS[tuningSelect.value]?.strings || TUNINGS["E Standard"].strings,
      () => getModelObj().tone
    );
    activeTuner = tuner;

    function renderTuningOptions(preferredTuning = null) {
      const entries = Object.entries(TUNINGS);
      const sorted = [
        ...entries.filter(([, v]) => v.mode === currentMode),
        ...entries.filter(([, v]) => v.mode !== currentMode)
      ];
      tuningSelect.innerHTML = sorted
        .map(([name]) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`)
        .join("");
      if (preferredTuning && TUNINGS[preferredTuning]) {
        tuningSelect.value = preferredTuning;
      } else {
        tuningSelect.value = currentMode === "bass" ? "Bass (4-string)" : "E Standard";
      }
      renderStrings();
    }

    function renderStrings() {
      const strings = TUNINGS[tuningSelect.value]?.strings || [];
      stringsRow.innerHTML = strings
        .map(([label, freq]) => `<button class="sgt-string" data-freq="${freq}" data-label="${escapeHtml(label)}">${escapeHtml(label)}</button>`)
        .join("");
    }

    function applyInstrumentUI(shouldRefreshTrack = false) {
      modeGuitarBtn.classList.toggle("sgt-on", currentMode === "guitar");
      modeBassBtn.classList.toggle("sgt-on", currentMode === "bass");
      headingEl.textContent = currentMode === "bass" ? "Bass Tabs" : "Guitar Tabs";

      const models = INSTRUMENTS[currentMode];
      if (!models.some((m) => m.id === currentModelId)) {
        currentModelId = models[0].id;
      }
      modelSelect.innerHTML = models
        .map((m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.label)}</option>`)
        .join("");
      modelSelect.value = currentModelId;

      const modelObj = getModelObj();
      gearSpecEl.textContent = modelObj.spec;
      savePrefs({ mode: currentMode, model: currentModelId });

      tuner.stopMic();
      renderTuningOptions(modelObj.defaultTuning || null);
      if (shouldRefreshTrack && track) syncTrack();
    }

    modeGuitarBtn.addEventListener("click", () => {
      if (currentMode === "guitar") return;
      currentMode = "guitar";
      applyInstrumentUI(true);
    });

    modeBassBtn.addEventListener("click", () => {
      if (currentMode === "bass") return;
      currentMode = "bass";
      applyInstrumentUI(true);
    });

    modelSelect.addEventListener("change", () => {
      currentModelId = modelSelect.value;
      const modelObj = getModelObj();
      gearSpecEl.textContent = modelObj.spec;
      savePrefs({ mode: currentMode, model: currentModelId });
      if (modelObj.defaultTuning) {
        tuner.stopMic();
        renderTuningOptions(modelObj.defaultTuning);
      }
    });

    tuningSelect.addEventListener("change", () => { tuner.stopMic(); tuner.show({ text: "Ready" }); renderStrings(); });
    stringsRow.addEventListener("click", (e) => {
      const btn = e.target.closest(".sgt-string");
      if (btn) tuner.playTone(parseFloat(btn.dataset.freq), btn.dataset.label);
    });
    $("sgt-mic").addEventListener("click", tuner.toggleMic);
    tunerToggle.addEventListener("click", () => {
      const open = tunerEl.classList.toggle("sgt-open");
      tunerToggle.classList.toggle("sgt-on", open);
      tunerToggle.setAttribute("aria-expanded", String(open));
      if (!open) tuner.stopMic();
    });

    $("sgt-changelog-btn").addEventListener("click", () => {
      openChangelog({ standalone: false, isAutoUpdate: false });
    });

    applyInstrumentUI(false);

    // ── Tab sources (external fallback buttons) ──
    function setSourceState(id, state) {
      sourceBtns[id].dataset.state = state;
    }

    async function openSource(src) {
      const link = links[src.id];
      if (link?.pending) {
        const btn = sourceBtns[src.id];
        const nameEl = btn.querySelector(".sgt-source-name");
        const label = nameEl.textContent;
        nameEl.textContent = "Matching...";
        await Promise.race([link.pending, sleep(2500)]);
        nameEl.textContent = label;
      }
      openExternalUrl(links[src.id]?.url || (track ? fallbackUrl(src.id, track, currentMode) : src.home));
    }
    SOURCES.forEach((src) => sourceBtns[src.id].addEventListener("click", () => openSource(src)));

    // ── Notes & Online Tab Actions ──
    const flashStatus = (msg) => { statusEl.textContent = msg; };
    const persist = () => { if (track) flashStatus(saveNotes(track, textarea.value) ? "Saved" : "Storage full"); };

    const resetClearArm = () => {
      clearTimeout(clearTimer);
      clearTimer = null;
      clearBtn.dataset.armed = "false";
      clearBtn.textContent = "Clear";
    };

    textarea.addEventListener("input", persist);

    onlineCopyBtn.addEventListener("click", () => {
      if (!track || !currentOnlineTab?.content) return;
      const modelObj = getModelObj();
      const header = `# ${track.rawTitle}${track.rawArtist ? ` — ${track.rawArtist}` : ""}\n# Gear: ${modelObj.label} (${modelObj.spec}) · Source: ${currentOnlineTab.source}${currentOnlineTab.tuning ? ` · Tuning: ${currentOnlineTab.tuning}` : ""}\n\n`;
      textarea.value = textarea.value.trim()
        ? `${textarea.value.trim()}\n\n${header}${currentOnlineTab.content}`
        : `${header}${currentOnlineTab.content}`;
      persist();
      setWorkspaceView("notes");
    });

    onlineRefreshBtn.addEventListener("click", () => {
      if (track) loadOnlineTabForTrack(track, true);
    });

    templateSelect.addEventListener("change", () => {
      const name = templateSelect.value;
      templateSelect.value = "";
      if (!name || !track) return;
      let tpl;
      if (name === "rig") {
        const modelObj = getModelObj();
        tpl = `# Instrument: ${modelObj.label} (${modelObj.spec}) | Tuning: ${tuningSelect.value} | Capo: None`;
      } else {
        tpl = buildTemplate(TAB_TEMPLATES[name]);
      }
      const s = textarea.selectionStart ?? textarea.value.length;
      const e = textarea.selectionEnd ?? textarea.value.length;
      const before = textarea.value.slice(0, s);
      const after = textarea.value.slice(e);
      const insert = (before && !before.endsWith("\n") ? "\n\n" : "") + tpl + (after && !after.startsWith("\n") ? "\n\n" : "\n");
      textarea.value = before + insert + after;
      textarea.focus();
      textarea.selectionStart = textarea.selectionEnd = before.length + insert.length;
      persist();
    });

    copyBtn.addEventListener("click", async () => {
      if (!textarea.value) return;
      try {
        await navigator.clipboard.writeText(textarea.value);
      } catch (_) {
        textarea.select();
        document.execCommand("copy");
      }
      copyBtn.textContent = "Copied";
      setTimeout(() => { copyBtn.textContent = "Copy"; }, 1500);
    });

    clearBtn.addEventListener("click", () => {
      if (!track || !textarea.value) return;
      if (clearBtn.dataset.armed !== "true") {
        clearBtn.dataset.armed = "true";
        clearBtn.textContent = "Confirm?";
        clearTimer = setTimeout(resetClearArm, 2500);
        return;
      }
      resetClearArm();
      textarea.value = "";
      saveNotes(track, "");
      flashStatus("Cleared");
    });

    // ── Inline Tab Loader ──
    async function loadOnlineTabForTrack(activeTrack, forceRefresh = false) {
      const snapKey = `${currentMode}::${activeTrack.storageKey}`;
      currentOnlineTab = null;
      onlineCopyBtn.disabled = true;
      onlineMetaEl.innerHTML = "";
      onlinePreEl.style.display = "none";
      onlineEmptyEl.style.display = "flex";
      onlineEmptyEl.textContent = `Searching ${currentMode} tab for "${activeTrack.cleanTitle}"...`;

      const result = await fetchInlineTab(activeTrack, currentMode, forceRefresh);
      if (`${currentMode}::${track?.storageKey}` !== snapKey) return;

      if (result && result.content) {
        currentOnlineTab = result;
        onlineCopyBtn.disabled = false;
        const badges = [
          `<span class="sgt-badge">${escapeHtml(result.source)}</span>`,
          result.type ? `<span class="sgt-badge">${escapeHtml(result.type)}</span>` : "",
          result.tuning ? `<span class="sgt-badge">Tuning: ${escapeHtml(result.tuning)}</span>` : "",
          result.capo ? `<span class="sgt-badge">${escapeHtml(result.capo)}</span>` : "",
          result.difficulty ? `<span class="sgt-badge">${escapeHtml(result.difficulty)}</span>` : ""
        ].filter(Boolean).join("");
        onlineMetaEl.innerHTML = `<div class="sgt-meta-badges">${badges}</div><span>Loaded inline</span>`;
        onlineEmptyEl.style.display = "none";
        onlinePreEl.textContent = result.content;
        onlinePreEl.style.display = "block";
      } else {
        onlineEmptyEl.textContent = `No inline ${currentMode} tab found automatically. Use Songsterr, Ultimate Guitar, or Web search above, or write your own in My Notes.`;
      }
    }

    // ── Track sync ──
    async function syncTrack() {
      resetClearArm();
      track = getCurrentTrackInfo();
      textarea.disabled = clearBtn.disabled = copyBtn.disabled = templateSelect.disabled = onlineRefreshBtn.disabled = !track;

      if (!track) {
        nowEl.textContent = "Nothing playing. Start a track in Spotify to load tabs.";
        textarea.value = "";
        statusEl.textContent = "";
        onlineMetaEl.innerHTML = "";
        onlinePreEl.style.display = "none";
        onlineEmptyEl.style.display = "flex";
        onlineEmptyEl.textContent = "Play any song in Spotify to fetch tabs automatically.";
        onlineCopyBtn.disabled = true;
        SOURCES.forEach((s) => { links[s.id] = null; setSourceState(s.id, "idle"); });
        return;
      }

      nowEl.innerHTML = `<strong>${escapeHtml(track.rawTitle)}</strong>${track.rawArtist ? ` — ${escapeHtml(track.rawArtist)}` : ""}`;
      textarea.value = loadNotes(track);
      statusEl.textContent = textarea.value ? "Saved notes" : "";

      loadOnlineTabForTrack(track, false);

      const snapKey = `${currentMode}::${track.storageKey}`;
      for (const src of SOURCES) {
        if (!finders[src.id]) {
          links[src.id] = { url: fallbackUrl(src.id, track, currentMode), direct: false };
          setSourceState(src.id, "idle");
          continue;
        }
        const pending = resolveTab(src.id, track, currentMode);
        links[src.id] = { url: fallbackUrl(src.id, track, currentMode), direct: false, pending };
        setSourceState(src.id, "pending");
        pending.then((res) => {
          if (`${currentMode}::${track?.storageKey}` !== snapKey) return;
          links[src.id] = { url: res.url, direct: res.isDirect };
          setSourceState(src.id, res.isDirect ? "direct" : "idle");
          sourceBtns[src.id].title = `${res.isDirect ? "Direct match" : "Search results"} — Alt+${src.key}`;
        });
      }
    }

    // ── Wiring & Global Capture Shortcuts ──
    $("sgt-close").addEventListener("click", closeModal);
    $("sgt-expand").addEventListener("click", () => card.classList.toggle("sgt-wide"));

    activeKeydownHandler = (e) => {
      if (!overlay.isConnected) return closeModal();
      if (document.getElementById(CHANGELOG_ID)) return;

      const tag = document.activeElement?.tagName;
      const inEditable = tag === "TEXTAREA" || tag === "INPUT" || tag === "SELECT";
      const codeDigit = e.code?.startsWith("Digit") ? e.code.slice(5) : null;
      const keyDigit = /^[1-9]$/.test(e.key) ? e.key : null;
      const digit = codeDigit || keyDigit;

      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        return closeModal();
      }

      if (e.key === "Tab") {
        return trapTabKey(e, overlay);
      }

      if ((e.ctrlKey || e.metaKey) && (e.code === "KeyS" || e.key.toLowerCase() === "s")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (track) flashStatus(saveNotes(track, textarea.value) ? "Saved" : "Storage full");
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey && digit) {
        const src = SOURCES.find((s) => s.key === digit);
        if (src) {
          e.preventDefault();
          e.stopImmediatePropagation();
          openSource(src);
        }
        return;
      }

      if (!inEditable && !e.altKey && !e.ctrlKey && !e.metaKey) {
        if (digit) {
          const src = SOURCES.find((s) => s.key === digit);
          if (src) {
            e.preventDefault();
            e.stopImmediatePropagation();
            openSource(src);
          }
          return;
        }
        if (e.code === "KeyT" || e.key.toLowerCase() === "t") {
          e.preventDefault();
          e.stopImmediatePropagation();
          tunerToggle.click();
          return;
        }
        if (e.code === "KeyB" || e.key.toLowerCase() === "b") {
          e.preventDefault();
          e.stopImmediatePropagation();
          currentMode = currentMode === "guitar" ? "bass" : "guitar";
          applyInstrumentUI(true);
        }
      }
    };
    document.addEventListener("keydown", activeKeydownHandler, true);

    activeSongChangeHandler = () => { if (overlay.isConnected) syncTrack(); else closeModal(); };
    Spicetify.Player.addEventListener("songchange", activeSongChangeHandler);

    await syncTrack();
    onlinePreEl.focus();
  }

  // ───────────────────────── Startup & Auto Update Log ─────────────────────────

  const ICON_SVG = `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M6 13c0 1.105-1.12 2-2.5 2S1 14.105 1 13c0-1.104 1.12-2 2.5-2s2.5.896 2.5 2zm9-2c0 1.105-1.12 2-2.5 2s-2.5-.895-2.5-2 1.12-2 2.5-2 2.5.895 2.5 2z"/><path fill-rule="evenodd" d="M14 11V2h1v9h-1zM6 3v10H5V3h1z"/><path d="M5 2.905a1 1 0 0 1 .9-.995l8-.8a1 1 0 0 1 1.1.995V3L5 4V2.905z"/></svg>`;
  new Spicetify.Topbar.Button(`Guitar Tabs v${VERSION}`, ICON_SVG, openModal, false);

  Spicetify.Player.addEventListener("songchange", scheduleBackgroundPrefetch);
  scheduleBackgroundPrefetch();

  const lastSeenVersion = safeGet(LAST_VERSION_KEY);
  if (lastSeenVersion !== VERSION) {
    safeSet(LAST_VERSION_KEY, VERSION);
    setTimeout(() => {
      if (!document.getElementById(MODAL_ID)) {
        openChangelog({ standalone: true, isAutoUpdate: true });
      }
    }, 1200);
  }
})();
