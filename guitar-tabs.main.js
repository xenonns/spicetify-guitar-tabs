(async function GuitarTabsExtension() {
  if (window.__spicetifyGuitarTabsLoaded) return;

  const initStart = Date.now();
  while (!window.Spicetify?.Player || !Spicetify.Platform || !Spicetify.Topbar || !document.body) {
    if (Date.now() - initStart > 30000) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  window.__spicetifyGuitarTabsLoaded = true;

  // ───────────────────────── Constants ─────────────────────────

  const VERSION = "3.0.0";
  const STORAGE_PREFIX = "spicetify-guitar-tabs:v2:"; // unchanged, so existing notes keep working
  const LEGACY_PREFIX = "guitar-tabs-";
  const STYLE_ID = "sgt-styles";
  const MODAL_ID = "sgt-modal-overlay";
  const NEGATIVE_TTL_MS = 120000;

  const TUNINGS = {
    "E Standard": [["E2", 82.41], ["A2", 110.0], ["D3", 146.83], ["G3", 196.0], ["B3", 246.94], ["E4", 329.63]],
    "Drop D": [["D2", 73.42], ["A2", 110.0], ["D3", 146.83], ["G3", 196.0], ["B3", 246.94], ["E4", 329.63]],
    "Eb Standard": [["Eb2", 77.78], ["Ab2", 103.83], ["Db3", 138.59], ["Gb3", 185.0], ["Bb3", 233.08], ["Eb4", 311.13]],
    "D Standard": [["D2", 73.42], ["G2", 98.0], ["C3", 130.81], ["F3", 174.61], ["A3", 220.0], ["D4", 293.66]],
    "Drop C": [["C2", 65.41], ["G2", 98.0], ["C3", 130.81], ["F3", 174.61], ["A3", 220.0], ["D4", 293.66]],
    "Bass (4-string)": [["E1", 41.2], ["A1", 55.0], ["D2", 73.42], ["G2", 98.0]]
  };
  const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

  const TAB_TEMPLATES = {
    "6-string": ["e", "B", "G", "D", "A", "E"],
    "7-string": ["e", "B", "G", "D", "A", "E", "B"],
    "Bass": ["G", "D", "A", "E"]
  };
  const buildTemplate = (strings) => strings.map((s) => `${s}|${"-".repeat(41)}|`).join("\n");

  // Tab sources. Alt+<key> opens each one.
  const SOURCES = [
    { id: "songsterr", label: "Songsterr", key: "1", home: "https://www.songsterr.com/" },
    { id: "ug", label: "Ultimate Guitar", key: "2", home: "https://www.ultimate-guitar.com/" },
    { id: "web", label: "Web search", key: "3", home: "https://duckduckgo.com/?q=guitar+tabs" }
  ];

  // ───────────────────────── Small helpers ─────────────────────────

  const safeGet = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const safeSet = (k, v) => { try { localStorage.setItem(k, v); return true; } catch (_) { return false; } };
  const safeDel = (k) => { try { localStorage.removeItem(k); return true; } catch (_) { return false; } };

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

  // ───────────────────────── Tab lookup ─────────────────────────

  const fallbackUrl = (id, track) => {
    const q = encodeURIComponent(track.searchQuery);
    if (id === "songsterr") return `https://www.songsterr.com/?pattern=${q}`;
    if (id === "ug") return `https://www.ultimate-guitar.com/search.php?search_type=title&value=${q}`;
    return `https://duckduckgo.com/?q=${encodeURIComponent(`${track.searchQuery} guitar tab`)}`;
  };

  async function fetchTextWithTimeout(url, timeoutMs = 4000) {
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

  // Tries public CORS relays two at a time and returns the first result the validator accepts.
  async function runBoundedRelay(targetUrl, validate, timeoutMs = 4000) {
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

  // Finds a direct page URL by scraping DuckDuckGo Lite results.
  function resolveDirectUrlViaSearch(query, urlPattern) {
    return runBoundedRelay(`https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`, (html) => {
      if (!html || typeof html !== "string") return null;
      const urls = [];
      let m;
      const uddgRe = /uddg=([^&"'\s<>]+)/gi;
      while ((m = uddgRe.exec(html)) !== null) {
        try { urls.push(decodeURIComponent(m[1])); } catch (_) {}
      }
      const rawRe = /https?:\/\/[^\s"'<>]+/gi;
      while ((m = rawRe.exec(html)) !== null) urls.push(m[0].replace(/&amp;/g, "&"));
      for (const u of urls) {
        const clean = u.split("#")[0].split("?")[0];
        if (urlPattern.test(clean)) return clean;
      }
      return null;
    });
  }

  const finders = {
    async songsterr(track) {
      const q = encodeURIComponent(track.searchQuery);
      const searchApi = `https://www.songsterr.com/api/search?pattern=${q}`;
      const songsApi = `https://www.songsterr.com/api/songs?size=20&pattern=${q}`;
      return matchBestSongsterrUrl(await fetchTextWithTimeout(searchApi, 2200), track)
        || matchBestSongsterrUrl(await fetchTextWithTimeout(songsApi, 2200), track)
        || await runBoundedRelay(searchApi, (t) => matchBestSongsterrUrl(t, track))
        || await resolveDirectUrlViaSearch(`site:songsterr.com/a/wsa ${track.searchQuery}`, /^https?:\/\/(www\.)?songsterr\.com\/a\/wsa\/[a-z0-9-]+-tab-s\d+/i);
    },
    ug(track) {
      return resolveDirectUrlViaSearch(
        `site:tabs.ultimate-guitar.com/tab ${track.searchQuery}`,
        /^https?:\/\/tabs\.ultimate-guitar\.com\/tab\/[a-z0-9-]+\/[a-z0-9-]+-\d+/i
      );
    }
  };

  const tabCache = { songsterr: new Map(), ug: new Map() };
  const tabInFlight = { songsterr: new Map(), ug: new Map() };

  // Resolves a tab source for a track. Always resolves to { url, isDirect }.
  async function resolveTab(id, track) {
    if (!finders[id]) return { url: fallbackUrl(id, track), isDirect: false };
    const cache = tabCache[id];
    const key = track.storageKey;

    const cached = cache.get(key);
    if (cached && !(cached.expiresAt && Date.now() > cached.expiresAt)) return cached;
    if (tabInFlight[id].has(key)) return tabInFlight[id].get(key);

    const job = (async () => {
      let direct = null;
      try { direct = await finders[id](track); } catch (_) {}
      const res = direct
        ? { url: direct, isDirect: true }
        : { url: fallbackUrl(id, track), isDirect: false, expiresAt: Date.now() + NEGATIVE_TTL_MS };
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
      resolveTab("songsterr", track);
      resolveTab("ug", track);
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

  // YIN pitch detection. Returns frequency in Hz, or -1 when there is no clear pitch.
  function detectPitchYIN(buffer, sampleRate) {
    const halfLen = Math.floor(buffer.length / 2);
    let energy = 0;
    for (let i = 0; i < buffer.length; i++) energy += buffer[i] * buffer[i];
    if (Math.sqrt(energy / buffer.length) < 0.015) return -1;

    const minLag = Math.max(2, Math.floor(sampleRate / 1200));
    const maxLag = Math.min(halfLen - 1, Math.floor(sampleRate / 35));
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
    return freq >= 35 && freq <= 1200 ? freq : -1;
  }

  // Compares a frequency to the nearest string in the tuning (or the nearest chromatic note if far off).
  function evaluatePitch(freq, strings) {
    let best = null;
    for (const [label, target] of strings) {
      const cents = 1200 * Math.log2(freq / target);
      if (!best || Math.abs(cents) < Math.abs(best.cents)) best = { label, target, cents };
    }
    if (best && Math.abs(best.cents) <= 150) {
      return { note: best.label, cents: Math.round(best.cents), detail: `${freq.toFixed(1)} Hz → ${best.target.toFixed(1)} Hz` };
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

  function createTuner(ui, getStrings) {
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

        const t = toneCtx.currentTime;
        const osc1 = toneCtx.createOscillator();
        const osc2 = toneCtx.createOscillator();
        const filter = toneCtx.createBiquadFilter();
        const gain = toneCtx.createGain();

        osc1.type = "triangle";
        osc1.frequency.setValueAtTime(freq, t);
        osc2.type = "sine";
        osc2.frequency.setValueAtTime(freq * 2, t);
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(freq * 6, t);
        filter.frequency.exponentialRampToValueAtTime(freq * 1.5, t + 2.2);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.28, t + 0.03);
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
      ui.mic.textContent = "Starting…";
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
              const advice = inTune ? "✓ In tune" : info.cents < 0 ? `♭ Tune up ${-info.cents}¢` : `♯ Tune down ${info.cents}¢`;
              show({ note: info.note, text: `${advice} · ${info.detail}`, cents: info.cents, inTune });
            } else if (lastSignal && now - lastSignal > 1200) {
              lastSignal = 0;
              smoothed = null;
              show({ text: "Listening…" });
            }
          }
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      } catch (_) {
        stream?.getTracks().forEach((t) => t.stop());
        if (id === session) {
          stopMic();
          show({ text: "Mic blocked — use the string buttons to tune by ear" });
        }
      }
    }

    return { playTone, toggleMic, stopMic, destroy, show };
  }

  // ───────────────────────── Styles (Liquid Glass + Apple HIG) ─────────────────────────

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      #${MODAL_ID} {
        --sgt-text-primary: hsla(0, 0%, 100%, 0.92);
        --sgt-text-secondary: hsla(0, 0%, 100%, 0.60);
        --sgt-text-tertiary: hsla(0, 0%, 100%, 0.36);
        --sgt-tint: rgba(255, 255, 255, 0.06);
        --sgt-tint-hover: rgba(255, 255, 255, 0.11);
        --sgt-hairline: rgba(255, 255, 255, 0.09);
        --sgt-hairline-strong: rgba(255, 255, 255, 0.18);
        --sgt-success: rgba(110, 231, 160, 0.95);
        --sgt-warning: rgba(255, 195, 110, 0.95);
        --sgt-liquid-edge:
          inset 0 1px 0 rgba(255, 255, 255, 0.34),
          inset 0 0 0 1px rgba(255, 255, 255, 0.12),
          inset 0 -1px 0 rgba(255, 255, 255, 0.18);
        --sgt-liquid-cast:
          0 32px 72px -12px rgba(6, 8, 16, 0.78),
          0 10px 24px -4px rgba(6, 8, 16, 0.45);
        --sgt-ease: cubic-bezier(0.23, 1, 0.32, 1);

        position: fixed;
        inset: 0;
        z-index: 99999;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
        background: rgba(6, 8, 14, 0.62);
        -webkit-backdrop-filter: blur(10px) saturate(1.4);
        backdrop-filter: blur(10px) saturate(1.4);
        font-family: var(--encore-body-font-stack, var(--font-family, CircularSp, -apple-system, BlinkMacSystemFont, system-ui, sans-serif));
        -webkit-font-smoothing: antialiased;
        animation: sgt-overlay-in 0.2s var(--sgt-ease);
      }

      /* ── Liquid Glass Surface ───────────────────────────────────────── */
      .sgt-card {
        position: relative;
        width: 100%;
        max-width: 660px;
        max-height: 88vh;
        display: flex;
        flex-direction: column;
        gap: 14px;
        padding: 22px 24px 18px;
        border-radius: 18px;
        color: var(--sgt-text-primary);
        background: linear-gradient(165deg, rgba(34, 36, 46, 0.9) 0%, rgba(18, 19, 26, 0.95) 100%);
        box-shadow: var(--sgt-liquid-cast), var(--sgt-liquid-edge);
        animation: sgt-modal-in 0.24s var(--sgt-ease);
        transition: max-width 0.28s var(--sgt-ease), height 0.28s var(--sgt-ease);
      }

      .sgt-card.sgt-wide {
        max-width: 1080px;
        height: 88vh;
      }

      /* ── Layout Helpers ─────────────────────────────────────────────── */
      .sgt-row {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }

      .sgt-spread {
        justify-content: space-between;
      }

      /* ── Header & Grouped Window Capsule (GroupedViewControls.css) ───── */
      .sgt-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 16px;
      }

      .sgt-heading-group {
        display: flex;
        flex-direction: column;
        gap: 3px;
        min-width: 0;
        flex: 1;
      }

      .sgt-eyebrow {
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--sgt-text-tertiary);
      }

      .sgt-title {
        margin: 0;
        font-size: 20px;
        font-weight: 700;
        letter-spacing: -0.025em;
        line-height: 1.15;
        color: var(--sgt-text-primary);
      }

      .sgt-now {
        margin-top: 2px;
        font-size: 13px;
        line-height: 1.35;
        color: var(--sgt-text-secondary);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .sgt-now strong {
        color: var(--sgt-text-primary);
        font-weight: 600;
      }

      .sgt-window-capsule {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 4px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.07);
        box-shadow:
          inset 0 1px 0 rgba(255, 255, 255, 0.22),
          inset 0 0 0 1px rgba(255, 255, 255, 0.09);
        flex-shrink: 0;
      }

      .sgt-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 30px;
        height: 30px;
        padding: 0;
        border: 0;
        border-radius: 50%;
        background: transparent;
        color: var(--sgt-text-secondary);
        font-size: 15px;
        cursor: pointer;
        transition:
          background-color 0.15s ease,
          color 0.15s ease,
          transform 0.14s var(--sgt-ease);
      }

      .sgt-icon:hover {
        background: rgba(255, 255, 255, 0.12);
        color: #fff;
      }

      .sgt-icon:active {
        transform: scale(0.93);
      }

      .sgt-icon:focus-visible {
        outline: 2px solid var(--sgt-text-primary);
        outline-offset: 1px;
      }

      /* ── Tab Source Dock (Frosted Pill Strip) ───────────────────────── */
      .sgt-source-dock {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
        padding: 5px;
        border-radius: 13px;
        background: rgba(0, 0, 0, 0.28);
        box-shadow:
          inset 0 1px 2px rgba(0, 0, 0, 0.38),
          inset 0 0 0 1px rgba(255, 255, 255, 0.06);
      }

      .sgt-source {
        position: relative;
        flex: 1 1 auto;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 7px;
        height: 34px;
        padding: 0 14px;
        border: 0;
        border-radius: 9px;
        background: var(--sgt-tint);
        box-shadow:
          inset 0 1px 0 rgba(255, 255, 255, 0.16),
          inset 0 0 0 1px var(--sgt-hairline);
        color: var(--sgt-text-primary);
        font-size: 12.5px;
        font-weight: 600;
        letter-spacing: 0.005em;
        cursor: pointer;
        transition:
          background-color 0.16s ease,
          box-shadow 0.16s ease,
          transform 0.14s var(--sgt-ease);
      }

      .sgt-source:hover {
        background: var(--sgt-tint-hover);
        box-shadow:
          inset 0 1px 0 rgba(255, 255, 255, 0.26),
          inset 0 0 0 1px var(--sgt-hairline-strong);
      }

      .sgt-source:active {
        transform: scale(0.97);
      }

      .sgt-source:focus-visible {
        outline: 2px solid var(--sgt-text-primary);
        outline-offset: 1px;
      }

      .sgt-source::before {
        content: "";
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: rgba(255, 255, 255, 0.25);
        flex-shrink: 0;
        transition: background-color 0.2s ease, box-shadow 0.2s ease;
      }

      .sgt-source[data-state="direct"]::before {
        background: var(--sgt-success);
        box-shadow: 0 0 8px rgba(110, 231, 160, 0.65);
      }

      .sgt-source[data-state="pending"]::before {
        background: var(--sgt-warning);
        box-shadow: 0 0 8px rgba(255, 195, 110, 0.55);
        animation: sgt-pulse 1.2s ease-in-out infinite;
      }

      .sgt-source kbd {
        margin-left: auto;
        padding: 1px 5px;
        border-radius: 5px;
        background: rgba(255, 255, 255, 0.07);
        box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08);
        color: var(--sgt-text-secondary);
        font-family: inherit;
        font-size: 10px;
        font-weight: 600;
      }

      /* ── Inset Grouped Notes Card (settings-panel.css inspired) ────── */
      .sgt-notes {
        display: flex;
        flex-direction: column;
        flex: 1;
        min-height: 0;
        border-radius: 14px;
        background: var(--sgt-tint);
        box-shadow: inset 0 0 0 1px var(--sgt-hairline);
        overflow: hidden;
      }

      .sgt-notes-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
        padding: 10px 14px;
        background: rgba(255, 255, 255, 0.02);
        box-shadow: inset 0 -1px 0 var(--sgt-hairline);
      }

      .sgt-label {
        font-size: 12.5px;
        font-weight: 600;
        color: var(--sgt-text-primary);
      }

      .sgt-status {
        display: inline-flex;
        align-items: center;
        margin-left: 8px;
        padding: 1px 8px;
        border-radius: 999px;
        background: rgba(110, 231, 160, 0.14);
        box-shadow: inset 0 0 0 1px rgba(110, 231, 160, 0.28);
        color: var(--sgt-success);
        font-size: 11px;
        font-weight: 600;
      }

      .sgt-status:empty {
        display: none;
      }

      /* ── Buttons & Selects (primitives.css) ─────────────────────────── */
      .sgt-btn,
      .sgt-select {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        height: 29px;
        padding: 0 11px;
        border: 0;
        border-radius: 8px;
        background: var(--sgt-tint);
        box-shadow: inset 0 0 0 1px var(--sgt-hairline);
        color: var(--sgt-text-primary);
        font-family: inherit;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        transition:
          background-color 0.15s ease,
          box-shadow 0.15s ease,
          color 0.15s ease,
          transform 0.12s var(--sgt-ease);
      }

      .sgt-btn:hover:not(:disabled),
      .sgt-select:hover:not(:disabled) {
        background: var(--sgt-tint-hover);
        box-shadow: inset 0 0 0 1px var(--sgt-hairline-strong);
      }

      .sgt-btn:active:not(:disabled) {
        transform: scale(0.96);
      }

      .sgt-btn:disabled,
      .sgt-select:disabled {
        opacity: 0.42;
        cursor: not-allowed;
      }

      .sgt-btn:focus-visible,
      .sgt-select:focus-visible,
      .sgt-textarea:focus-visible {
        outline: 2px solid var(--sgt-text-primary);
        outline-offset: 1px;
      }

      /* Luminance-opposed active pill (settings-panel.css) */
      .sgt-btn.sgt-on {
        background: rgba(255, 255, 255, 0.9);
        color: #101218;
        box-shadow:
          0 2px 10px rgba(255, 255, 255, 0.18),
          inset 0 1px 0 #fff;
      }

      .sgt-btn.sgt-on:hover:not(:disabled) {
        background: #fff;
        color: #090b10;
      }

      /* Destructive arm state for Clear */
      .sgt-btn[data-armed="true"] {
        background: rgba(255, 95, 95, 0.2);
        box-shadow: inset 0 0 0 1px rgba(255, 110, 110, 0.42);
        color: rgba(255, 145, 145, 0.98);
      }

      .sgt-select {
        padding-right: 8px;
        color-scheme: dark;
      }

      .sgt-select option {
        background: #1a1b24;
        color: #f4f4f6;
      }

      /* ── Monospace Tab Editor ───────────────────────────────────────── */
      .sgt-textarea {
        flex: 1;
        min-height: 225px;
        width: 100%;
        box-sizing: border-box;
        resize: vertical;
        border: 0;
        background: rgba(8, 9, 14, 0.45);
        color: var(--sgt-text-primary);
        padding: 14px 16px;
        font: 12.5px/1.5 ui-monospace, "SF Mono", "Cascadia Mono", Menlo, Consolas, monospace;
        white-space: pre;
        overflow: auto;
        scrollbar-width: thin;
        scrollbar-color: rgba(255, 255, 255, 0.18) transparent;
      }

      .sgt-textarea::placeholder {
        color: var(--sgt-text-tertiary);
        font-family: var(--encore-body-font-stack, system-ui, sans-serif);
      }

      .sgt-card.sgt-wide .sgt-textarea {
        resize: none;
        font-size: 13.5px;
      }

      /* ── Collapsible Liquid Glass Tuner ─────────────────────────────── */
      .sgt-tuner {
        display: none;
        flex-direction: column;
        gap: 11px;
        padding: 13px 15px;
        border-radius: 14px;
        background: rgba(0, 0, 0, 0.3);
        box-shadow:
          inset 0 1px 2px rgba(0, 0, 0, 0.34),
          inset 0 0 0 1px var(--sgt-hairline);
      }

      .sgt-tuner.sgt-open {
        display: flex;
        animation: sgt-drawer-in 0.2s var(--sgt-ease);
      }

      .sgt-string {
        min-width: 36px;
        height: 29px;
        padding: 0 9px;
        border: 0;
        border-radius: 8px;
        background: var(--sgt-tint);
        box-shadow:
          inset 0 1px 0 rgba(255, 255, 255, 0.16),
          inset 0 0 0 1px var(--sgt-hairline);
        color: var(--sgt-text-primary);
        font-size: 12px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        cursor: pointer;
        transition:
          background-color 0.14s ease,
          box-shadow 0.14s ease,
          transform 0.12s var(--sgt-ease);
      }

      .sgt-string:hover {
        background: var(--sgt-tint-hover);
        box-shadow:
          inset 0 1px 0 rgba(255, 255, 255, 0.28),
          inset 0 0 0 1px var(--sgt-hairline-strong);
      }

      .sgt-string:active {
        transform: scale(0.94);
        background: rgba(255, 255, 255, 0.88);
        color: #101218;
      }

      .sgt-string:focus-visible {
        outline: 2px solid var(--sgt-text-primary);
        outline-offset: 1px;
      }

      .sgt-tuner-display {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 8px 12px;
        border-radius: 10px;
        background: rgba(255, 255, 255, 0.03);
        box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.06);
      }

      .sgt-note {
        min-width: 48px;
        font-size: 22px;
        font-weight: 800;
        letter-spacing: -0.03em;
        font-variant-numeric: tabular-nums;
        color: var(--sgt-text-primary);
        transition: color 0.15s ease, text-shadow 0.15s ease;
      }

      .sgt-note.sgt-ok {
        color: var(--sgt-success);
        text-shadow: 0 0 14px rgba(110, 231, 160, 0.45);
      }

      .sgt-readout {
        flex: 1;
        font-size: 11.5px;
        color: var(--sgt-text-secondary);
        font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
      }

      /* Recessed Cents Groove (settings-panel.css slider track) */
      .sgt-meter {
        position: relative;
        height: 8px;
        border-radius: 999px;
        background: rgba(0, 0, 0, 0.46);
        box-shadow:
          inset 0 1px 2px rgba(0, 0, 0, 0.5),
          inset 0 0 0 1px rgba(255, 255, 255, 0.07);
        overflow: visible;
      }

      .sgt-meter::before {
        content: "";
        position: absolute;
        left: 50%;
        top: -2px;
        bottom: -2px;
        width: 2px;
        margin-left: -1px;
        border-radius: 2px;
        background: rgba(255, 255, 255, 0.45);
        z-index: 1;
      }

      .sgt-needle {
        position: absolute;
        top: 1px;
        bottom: 1px;
        width: 12px;
        margin-left: -6px;
        left: 50%;
        border-radius: 999px;
        background: var(--sgt-warning);
        box-shadow: 0 0 10px rgba(255, 195, 110, 0.55);
        transition: left 0.08s ease, background-color 0.15s ease, box-shadow 0.15s ease;
        z-index: 2;
      }

      .sgt-needle.sgt-ok {
        background: var(--sgt-success);
        box-shadow: 0 0 12px rgba(110, 231, 160, 0.75);
      }

      /* ── Footer ─────────────────────────────────────────────────────── */
      .sgt-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        padding-top: 2px;
        font-size: 11px;
        color: var(--sgt-text-tertiary);
      }

      .sgt-hints {
        display: inline-flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
      }

      .sgt-hints kbd {
        padding: 1px 5px;
        border-radius: 4px;
        background: rgba(255, 255, 255, 0.05);
        box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08);
        color: var(--sgt-text-secondary);
        font-family: inherit;
        font-size: 10px;
        font-weight: 600;
      }

      @keyframes sgt-overlay-in {
        from { opacity: 0; }
        to { opacity: 1; }
      }

      @keyframes sgt-modal-in {
        from { opacity: 0; transform: scale(0.96) translateY(6px); }
        to { opacity: 1; transform: scale(1) translateY(0); }
      }

      @keyframes sgt-pulse {
        0%, 100% { opacity: 0.45; }
        50% { opacity: 1; }
      }

      @keyframes sgt-drawer-in {
        from { opacity: 0; transform: translateY(-4px); }
        to { opacity: 1; transform: translateY(0); }
      }

      @media (prefers-reduced-motion: reduce) {
        #${MODAL_ID},
        .sgt-card,
        .sgt-tuner,
        .sgt-btn,
        .sgt-source,
        .sgt-icon,
        .sgt-string,
        .sgt-needle {
          animation: none !important;
          transition-duration: 0.01ms !important;
        }
      }
    `;
    document.head.appendChild(style);
  }

  // ───────────────────────── Modal ─────────────────────────

  let activeSongChangeHandler = null;
  let activeKeydownHandler = null;
  let activeTuner = null;
  let prevFocus = null;

  function closeModal() {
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

    const overlay = document.createElement("div");
    overlay.id = MODAL_ID;
    overlay.addEventListener("mousedown", (e) => { if (e.target === overlay) closeModal(); });

    overlay.innerHTML = `
      <div class="sgt-card" role="dialog" aria-modal="true" aria-label="Guitar Tabs">
        <div class="sgt-header">
          <div class="sgt-heading-group">
            <span class="sgt-eyebrow">Spicetify · v${VERSION}</span>
            <h2 class="sgt-title">Guitar Tabs</h2>
            <div class="sgt-now" id="sgt-now" aria-live="polite">Checking current track…</div>
          </div>
          <div class="sgt-window-capsule">
            <button class="sgt-icon" id="sgt-expand" title="Expand / collapse" aria-label="Expand or collapse">⛶</button>
            <button class="sgt-icon" id="sgt-close" title="Close (Esc)" aria-label="Close">&times;</button>
          </div>
        </div>

        <div class="sgt-source-dock" id="sgt-sources">
          ${SOURCES.map((s) => `<button class="sgt-source" data-source="${s.id}" data-state="idle" title="Open ${escapeHtml(s.label)} (Alt+${s.key})"><span>${escapeHtml(s.label)}</span><kbd>Alt+${s.key}</kbd></button>`).join("")}
        </div>

        <div class="sgt-notes">
          <div class="sgt-notes-bar">
            <div><span class="sgt-label">Notes &amp; tabs</span><span class="sgt-status" id="sgt-status" aria-live="polite"></span></div>
            <div class="sgt-row">
              <select class="sgt-select" id="sgt-template" aria-label="Insert tab template">
                <option value="">+ Insert…</option>
                ${Object.keys(TAB_TEMPLATES).map((k) => `<option value="${escapeHtml(k)}">${escapeHtml(k)} staff</option>`).join("")}
              </select>
              <button class="sgt-btn" id="sgt-copy">Copy</button>
              <button class="sgt-btn" id="sgt-clear">Clear</button>
            </div>
          </div>
          <textarea class="sgt-textarea" id="sgt-textarea" spellcheck="false" placeholder="Write tabs, chords, tuning or notes here. Saved automatically per song."></textarea>
        </div>

        <div class="sgt-tuner" id="sgt-tuner">
          <div class="sgt-row">
            <select class="sgt-select" id="sgt-tuning" aria-label="Tuning">
              ${Object.keys(TUNINGS).map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join("")}
            </select>
            <div class="sgt-row" id="sgt-strings"></div>
            <button class="sgt-btn" id="sgt-mic" style="margin-left:auto">Mic</button>
          </div>
          <div class="sgt-tuner-display">
            <span class="sgt-note" id="sgt-note">--</span>
            <span class="sgt-readout" id="sgt-readout">Click a string to hear it, or start the mic.</span>
          </div>
          <div class="sgt-meter"><div class="sgt-needle" id="sgt-needle"></div></div>
        </div>

        <div class="sgt-footer">
          <button class="sgt-btn" id="sgt-tuner-toggle" aria-expanded="false">🎸 Tuner</button>
          <div class="sgt-hints">
            <span><kbd>Ctrl+S</kbd> Save</span>
            <span><kbd>Alt+1-3</kbd> Open tabs</span>
            <span><kbd>Esc</kbd> Close</span>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const $ = (id) => overlay.querySelector(`#${id}`);
    const card = overlay.querySelector(".sgt-card");
    const nowEl = $("sgt-now");
    const textarea = $("sgt-textarea");
    const statusEl = $("sgt-status");
    const clearBtn = $("sgt-clear");
    const copyBtn = $("sgt-copy");
    const templateSelect = $("sgt-template");
    const sourceBtns = Object.fromEntries(SOURCES.map((s) => [s.id, overlay.querySelector(`[data-source="${s.id}"]`)]));

    let track = null;
    let clearTimer = null;
    const links = {}; // per-source: { url, direct, pending }

    // ── Tuner ──
    const tuningSelect = $("sgt-tuning");
    const stringsRow = $("sgt-strings");
    const tunerEl = $("sgt-tuner");
    const tunerToggle = $("sgt-tuner-toggle");

    const tuner = createTuner(
      { root: overlay, note: $("sgt-note"), readout: $("sgt-readout"), needle: $("sgt-needle"), mic: $("sgt-mic") },
      () => TUNINGS[tuningSelect.value]
    );
    activeTuner = tuner;

    function renderStrings() {
      stringsRow.innerHTML = TUNINGS[tuningSelect.value]
        .map(([label, freq]) => `<button class="sgt-string" data-freq="${freq}" data-label="${escapeHtml(label)}">${escapeHtml(label)}</button>`)
        .join("");
    }
    renderStrings();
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

    // ── Tab sources ──
    function setSourceState(id, state) {
      sourceBtns[id].dataset.state = state;
    }

    async function openSource(src) {
      const link = links[src.id];
      if (link?.pending) {
        const btn = sourceBtns[src.id];
        const label = btn.firstChild.textContent;
        btn.firstChild.textContent = "Matching…";
        await Promise.race([link.pending, sleep(2500)]);
        btn.firstChild.textContent = label;
      }
      openExternalUrl(links[src.id]?.url || (track ? fallbackUrl(src.id, track) : src.home));
    }
    SOURCES.forEach((src) => sourceBtns[src.id].addEventListener("click", () => openSource(src)));

    // ── Notes ──
    const flashStatus = (msg) => { statusEl.textContent = msg; };
    const persist = () => { if (track) flashStatus(saveNotes(track, textarea.value) ? "Saved" : "Storage full"); };

    const resetClearArm = () => {
      clearTimeout(clearTimer);
      clearTimer = null;
      clearBtn.dataset.armed = "false";
      clearBtn.textContent = "Clear";
    };

    textarea.addEventListener("input", persist);

    templateSelect.addEventListener("change", () => {
      const name = templateSelect.value;
      templateSelect.value = "";
      if (!name || !track) return;
      const tpl = buildTemplate(TAB_TEMPLATES[name]);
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

    // ── Track sync ──
    async function syncTrack() {
      resetClearArm();
      track = getCurrentTrackInfo();
      textarea.disabled = clearBtn.disabled = copyBtn.disabled = templateSelect.disabled = !track;

      if (!track) {
        nowEl.textContent = "Nothing playing. Start a track in Spotify to look up tabs.";
        textarea.value = "";
        statusEl.textContent = "";
        SOURCES.forEach((s) => { links[s.id] = null; setSourceState(s.id, "idle"); });
        return;
      }

      nowEl.innerHTML = `<strong>${escapeHtml(track.rawTitle)}</strong>${track.rawArtist ? ` — ${escapeHtml(track.rawArtist)}` : ""}`;
      textarea.value = loadNotes(track);
      statusEl.textContent = textarea.value ? "Loaded" : "";

      const snapKey = track.storageKey;
      for (const src of SOURCES) {
        if (!finders[src.id]) {
          links[src.id] = { url: fallbackUrl(src.id, track), direct: false };
          setSourceState(src.id, "idle");
          continue;
        }
        const pending = resolveTab(src.id, track);
        links[src.id] = { url: fallbackUrl(src.id, track), direct: false, pending };
        setSourceState(src.id, "pending");
        pending.then((res) => {
          if (track?.storageKey !== snapKey) return;
          links[src.id] = { url: res.url, direct: res.isDirect };
          setSourceState(src.id, res.isDirect ? "direct" : "idle");
          sourceBtns[src.id].title = `${res.isDirect ? "Direct match" : "Search results"} — Alt+${src.key}`;
        });
      }
    }

    // ── Wiring ──
    $("sgt-close").addEventListener("click", closeModal);
    $("sgt-expand").addEventListener("click", () => card.classList.toggle("sgt-wide"));

    activeKeydownHandler = (e) => {
      if (!overlay.isConnected) return closeModal();
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        return closeModal();
      }
      if (e.key === "Tab") return trapTabKey(e, overlay);
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const src = SOURCES.find((s) => s.key === e.key);
        if (src) { e.preventDefault(); openSource(src); }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (track) flashStatus(saveNotes(track, textarea.value) ? "Saved ✓" : "Storage full");
      }
    };
    document.addEventListener("keydown", activeKeydownHandler, true);

    activeSongChangeHandler = () => { if (overlay.isConnected) syncTrack(); else closeModal(); };
    Spicetify.Player.addEventListener("songchange", activeSongChangeHandler);

    await syncTrack();
    (textarea.disabled ? sourceBtns.songsterr : textarea).focus();
  }

  // ───────────────────────── Startup ─────────────────────────

  const ICON_SVG = `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M6 13c0 1.105-1.12 2-2.5 2S1 14.105 1 13c0-1.104 1.12-2 2.5-2s2.5.896 2.5 2zm9-2c0 1.105-1.12 2-2.5 2s-2.5-.895-2.5-2 1.12-2 2.5-2 2.5.895 2.5 2z"/><path fill-rule="evenodd" d="M14 11V2h1v9h-1zM6 3v10H5V3h1z"/><path d="M5 2.905a1 1 0 0 1 .9-.995l8-.8a1 1 0 0 1 1.1.995V3L5 4V2.905z"/></svg>`;
  new Spicetify.Topbar.Button(`Guitar Tabs v${VERSION}`, ICON_SVG, openModal, false);

  Spicetify.Player.addEventListener("songchange", scheduleBackgroundPrefetch);
  scheduleBackgroundPrefetch();
})();
