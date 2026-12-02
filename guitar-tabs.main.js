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

  // ───────────────────────── Styles (Matte Frosted Bento) ─────────────────────────

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      #${MODAL_ID} {
        position: fixed;
        inset: 0;
        z-index: 99999;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
        background: rgba(0, 0, 0, 0.36);
        font-family: var(--encore-body-font-stack, var(--font-family, CircularSp, -apple-system, BlinkMacSystemFont, system-ui, sans-serif));
        -webkit-font-smoothing: antialiased;
        animation: sgt-fade-in 0.18s ease-out;
      }

      /* Main translucent matte glass canvas */
      .sgt-card {
        width: 100%;
        max-width: 720px;
        max-height: 88vh;
        display: flex;
        flex-direction: column;
        gap: 16px;
        padding: 22px 24px 18px;
        border-radius: 22px;
        color: rgba(255, 255, 255, 0.94);
        background: rgba(20, 20, 24, 0.48);
        -webkit-backdrop-filter: blur(32px) saturate(1.15);
        backdrop-filter: blur(32px) saturate(1.15);
        border: 1px solid rgba(255, 255, 255, 0.11);
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.45);
        animation: sgt-scale-in 0.2s cubic-bezier(0.2, 0.8, 0.2, 1);
      }

      .sgt-card.sgt-wide {
        max-width: 1120px;
        height: 88vh;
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

      /* ── Top Utility Bar (Track pill + Window controls) ─────────────── */
      .sgt-topbar {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .sgt-now-pill {
        flex: 1;
        min-width: 0;
        height: 40px;
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 0 14px;
        border-radius: 12px;
        background: rgba(0, 0, 0, 0.22);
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
        height: 40px;
        min-width: 40px;
        padding: 0 12px;
        border-radius: 12px;
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.08);
        color: rgba(255, 255, 255, 0.78);
        font-family: inherit;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
        transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
      }

      .sgt-win-btn:hover {
        background: rgba(255, 255, 255, 0.1);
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

      /* ── Section Header + Right-Aligned Tab Source Buttons ──────────── */
      .sgt-section-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }

      .sgt-title {
        margin: 0;
        font-size: 21px;
        font-weight: 600;
        letter-spacing: -0.02em;
        color: #fff;
      }

      .sgt-source {
        position: relative;
        display: inline-flex;
        align-items: center;
        gap: 8px;
        height: 36px;
        padding: 0 13px;
        border-radius: 10px;
        background: rgba(255, 255, 255, 0.055);
        border: 1px solid rgba(255, 255, 255, 0.08);
        color: rgba(255, 255, 255, 0.9);
        font-family: inherit;
        font-size: 12.5px;
        font-weight: 500;
        cursor: pointer;
        transition: background-color 0.15s ease, border-color 0.15s ease;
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
        margin-left: 2px;
        font-family: inherit;
        font-size: 10.5px;
        color: rgba(255, 255, 255, 0.42);
      }

      /* ── Bento Card: Notes & Tabs ───────────────────────────────────── */
      .sgt-notes {
        display: flex;
        flex-direction: column;
        gap: 12px;
        flex: 1;
        min-height: 0;
        padding: 16px;
        border-radius: 16px;
        background: rgba(255, 255, 255, 0.04);
        border: 1px solid rgba(255, 255, 255, 0.08);
      }

      .sgt-card-title {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        font-size: 13.5px;
        font-weight: 600;
        color: rgba(255, 255, 255, 0.9);
      }

      .sgt-card-title svg {
        color: rgba(255, 255, 255, 0.55);
      }

      .sgt-status {
        font-size: 11px;
        font-weight: 500;
        color: #34d399;
        margin-left: 8px;
      }

      /* Segmented Pill Tray (matches reference dashboard switcher) */
      .sgt-segment-tray {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        padding: 3px;
        border-radius: 10px;
        background: rgba(0, 0, 0, 0.24);
        border: 1px solid rgba(255, 255, 255, 0.06);
      }

      .sgt-btn,
      .sgt-select {
        height: 28px;
        padding: 0 11px;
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
      .sgt-textarea:focus-visible {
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

      .sgt-textarea {
        flex: 1;
        min-height: 220px;
        width: 100%;
        box-sizing: border-box;
        resize: vertical;
        background: rgba(0, 0, 0, 0.2);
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

      .sgt-textarea::placeholder {
        color: rgba(255, 255, 255, 0.34);
        font-family: var(--encore-body-font-stack, system-ui, sans-serif);
      }

      .sgt-card.sgt-wide .sgt-textarea {
        resize: none;
        font-size: 13.5px;
      }

      /* ── Bento Card: Tuner ──────────────────────────────────────────── */
      .sgt-tuner {
        display: none;
        flex-direction: column;
        gap: 12px;
        padding: 14px 16px;
        border-radius: 16px;
        background: rgba(255, 255, 255, 0.04);
        border: 1px solid rgba(255, 255, 255, 0.08);
      }

      .sgt-tuner.sgt-open {
        display: flex;
      }

      .sgt-string {
        min-width: 34px;
        height: 28px;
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
        min-width: 170px;
        font-size: 11.5px;
        color: rgba(255, 255, 255, 0.58);
        font-family: ui-monospace, Menlo, Consolas, monospace;
      }

      /* Clean horizontal progress-style cents bar */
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

      /* ── Footer ─────────────────────────────────────────────────────── */
      .sgt-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        font-size: 11.5px;
        color: rgba(255, 255, 255, 0.42);
      }

      .sgt-footer-btn {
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
        transition: background-color 0.15s ease, border-color 0.15s ease;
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
        <div class="sgt-topbar">
          <div class="sgt-now-pill">
            <span class="sgt-now-icon" aria-hidden="true">
              <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor"><path d="M6 13c0 1.105-1.12 2-2.5 2S1 14.105 1 13c0-1.104 1.12-2 2.5-2s2.5.896 2.5 2zm9-2c0 1.105-1.12 2-2.5 2s-2.5-.895-2.5-2 1.12-2 2.5-2 2.5.895 2.5 2z"/><path fill-rule="evenodd" d="M14 11V2h1v9h-1zM6 3v10H5V3h1z"/><path d="M5 2.905a1 1 0 0 1 .9-.995l8-.8a1 1 0 0 1 1.1.995V3L5 4V2.905z"/></svg>
            </span>
            <div class="sgt-now" id="sgt-now" aria-live="polite">Checking current track…</div>
          </div>
          <button class="sgt-win-btn" id="sgt-expand" title="Expand / collapse" aria-label="Expand or collapse">⛶</button>
          <button class="sgt-win-btn" id="sgt-close" title="Close (Esc)" aria-label="Close"><span>Esc</span>&times;</button>
        </div>

        <div class="sgt-section-head">
          <h2 class="sgt-title">Guitar Tabs</h2>
          <div class="sgt-row" id="sgt-sources">
            ${SOURCES.map((s) => `<button class="sgt-source" data-source="${s.id}" data-state="idle" title="Open ${escapeHtml(s.label)} (Alt+${s.key})"><span class="sgt-source-name">${escapeHtml(s.label)}</span><kbd>Alt+${s.key}</kbd></button>`).join("")}
          </div>
        </div>

        <div class="sgt-notes">
          <div class="sgt-row sgt-spread">
            <div class="sgt-card-title">
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M3 3.5h10M3 8h10M3 12.5h6"/></svg>
              <span>Notes &amp; tabs</span>
              <span class="sgt-status" id="sgt-status" aria-live="polite"></span>
            </div>
            <div class="sgt-segment-tray">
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
          <div class="sgt-row sgt-spread">
            <div class="sgt-segment-tray">
              <select class="sgt-select" id="sgt-tuning" aria-label="Tuning">
                ${Object.keys(TUNINGS).map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join("")}
              </select>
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
          <button class="sgt-footer-btn" id="sgt-tuner-toggle" aria-expanded="false">🎸 Tuner</button>
          <span>Ctrl+S save · Alt+1-3 open tabs · Esc close</span>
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
        const nameEl = btn.querySelector(".sgt-source-name");
        const label = nameEl.textContent;
        nameEl.textContent = "Matching…";
        await Promise.race([link.pending, sleep(2500)]);
        nameEl.textContent = label;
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
