/* ============================================================================
   CAREER WORLD 3D — Interactive Playable 3D Resume Portfolio Playground
   Inspired by Bruno Simon's iconic 3D driving portfolio — dynamically
   generated from any imported or edited resume!

   Features:
    - Stylized 3D world with 3 live switchable themes (Golden Sunset / Daylight / Cyber Night)
    - Responsive arcade Sports Rover (WASD/Arrows drive, Shift Nitro Boost, Space Jump,
      H Shockwave Honk, F/Click Plasma Blaster, R Respawn, Drag Orbit, Scroll Zoom)
    - Dynamic architectural Resume Landmarks for every section + Giant 3D Name Monument
    - 4 Playable Mini-Games: Physics Bowling, Giant Soccer Pitch, Mega Stunt Ramp & Sky Ring,
      and Arcade Target Blaster with combos + Smashable Physics Crate Towers
    - Collectible Skill Coins pulled live from the resume + 7 unlockable Achievements + XP
    - Quick-Teleport Nav Dock + Radar Minimap + Glassmorphic Portfolio Inspector Drawer
   ============================================================================ */
(function () {
  "use strict";

  // ---------------------------------------------------------------------------
  // CORE ENGINE STATE
  // ---------------------------------------------------------------------------
  let scene = null;
  let camera = null;
  let renderer = null;
  let animationFrameId = null;
  let isGameActive = false;
  let lastTime = 0;

  // Lights & Environment references (for live theme switching)
  let hemiLight = null;
  let sunLight = null;
  let roverHeadlights = [];
  let lampLights = [];
  let lampBulbs = [];
  let starField = null;
  let groundMesh = null;
  let worldClouds = [];
  let ambientMotes = null;

  // World Themes
  const THEMES = [
    {
      id: "sunset",
      name: "Golden Sunset",
      icon: "fa-sun",
      sky: 0xf4a277,
      fog: 0xec9a72,
      fogDensity: 0.008,
      hemiSky: 0xffd7b5,
      hemiGround: 0x6b4226,
      hemiIntensity: 0.65,
      sunColor: 0xffe4b8,
      sunIntensity: 0.85,
      groundBg: "#d68c59",
      groundGrid: "rgba(115, 52, 22, 0.22)",
      roadColor: "#475569",
      nightMode: false
    },
    {
      id: "day",
      name: "Daylight Campus",
      icon: "fa-cloud-sun",
      sky: 0x7cc4f8,
      fog: 0x9fd3f7,
      fogDensity: 0.0072,
      hemiSky: 0xffffff,
      hemiGround: 0x3f6b2e,
      hemiIntensity: 0.7,
      sunColor: 0xfff8df,
      sunIntensity: 0.85,
      groundBg: "#6da851",
      groundGrid: "rgba(32, 74, 24, 0.18)",
      roadColor: "#4b5563",
      nightMode: false
    },
    {
      id: "night",
      name: "Cyber Night",
      icon: "fa-moon",
      sky: 0x0b1026,
      fog: 0x0e1535,
      fogDensity: 0.011,
      hemiSky: 0x4f46e5,
      hemiGround: 0x0f172a,
      hemiIntensity: 0.55,
      sunColor: 0x93c5fd,
      sunIntensity: 0.55,
      groundBg: "#131c36",
      groundGrid: "rgba(56, 189, 248, 0.24)",
      roadColor: "#1e293b",
      nightMode: true
    }
  ];
  let currentThemeIdx = 0;

  // Minimap
  let minimapCanvas = null;
  let minimapCtx = null;

  // Input & Camera Orbit
  const keys = { w: false, a: false, s: false, d: false, shift: false, space: false };
  const camOrbit = { yaw: 0, pitch: 0.42, distance: 11.5, targetDistance: 11.5 };
  let isPointerDown = false;
  let pointerMovedDist = 0;
  let prevPointer = { x: 0, y: 0 };
  let cameraShake = 0;

  // Rover Vehicle Physics
  const WORLD_LIMIT = 46;
  const rover = {
    x: 0,
    y: 0,
    z: 7.5,
    vx: 0,
    vy: 0,
    vz: 0,
    speed: 0,
    yaw: Math.PI, // Facing North (-Z) toward Hero Name Monument
    steerAngle: 0,
    isGrounded: true,
    nitro: 100,
    maxSpeed: 0.34,
    nitroSpeed: 0.56,
    accel: 0.016,
    friction: 0.955,
    jumpVel: 0.29,
    pitchTilt: 0,
    rollTilt: 0,
    wheelSpin: 0,
    hornCooldown: 0,
    blastCooldown: 0,
    group: null,
    chassis: null,
    antenna: null,
    wheels: [],
    frontWheelPivots: [],
    brakeLights: [],
    flameMeshes: []
  };

  // World Interactive Entities
  let zones = [];             // Resume section landmarks + profile plaza
  let skillCoins = [];        // Collectible floating skill coins
  let crates = [];            // Smashable physics crates
  let projectiles = [];       // Fired plasma orbs
  let particles = [];         // Explosion/boost/confetti particles
  let shockwaves = [];        // Expanding honk/impact rings
  let animObjects = [];       // Generic rotating/floating decorative meshes
  let staticColliders = [];   // Cylindrical solid pillars/monuments { x, z, r }

  // Mini-Games State
  const bowling = {
    laneX: -30,
    laneZ: -16,
    ballStart: { x: -30, y: 0.8, z: -5.5 },
    ball: null,
    ballVel: { x: 0, y: 0, z: 0 },
    ballRadius: 0.78,
    pins: [],
    score: 0,
    strikes: 0,
    resetPending: false
  };

  const soccer = {
    centerX: 32,
    centerZ: 0,
    halfW: 9,
    halfL: 13,
    ball: null,
    ballVel: { x: 0, y: 0, z: 0 },
    ballRadius: 1.1,
    goals: 0,
    goalCooldown: 0
  };

  const stunt = {
    rampX: -14,
    rampZ: 22,
    rampWidth: 5.5,
    rampLength: 9.0,
    rampHeight: 3.6,
    ringPos: { x: -14, y: 6.2, z: 33.5 },
    ringMesh: null,
    trophyMesh: null,
    ringCooldown: 0,
    jumps: 0
  };

  const range = {
    originX: 16,
    originZ: 29,
    targets: [],
    hits: 0,
    combo: 0,
    comboTimer: 0,
    score: 0
  };

  // Player Progress & Achievements
  let xp = 0;
  let visitedSections = new Set();
  let collectedCoins = 0;
  let activeZoneId = null;
  let drawerManuallyClosedZone = null;
  let activeMinigameKey = null;

  const ACHIEVEMENTS = [
    { id: "first_contact", icon: "👋", name: "First Contact", desc: "Explore your first resume zone", unlocked: false },
    { id: "speed_demon",   icon: "🔥", name: "Speed Demon", desc: "Hit full Nitro Boost speed", unlocked: false },
    { id: "strike",        icon: "🎳", name: "Strike Master", desc: "Knock down all 10 bowling pins", unlocked: false },
    { id: "goal",          icon: "⚽", name: "Goooal!", desc: "Score a goal on the soccer pitch", unlocked: false },
    { id: "airborne",      icon: "🚀", name: "Airborne!", desc: "Fly through the Stunt Sky Ring", unlocked: false },
    { id: "sharpshooter",  icon: "🎯", name: "Sharpshooter", desc: "Hit 3 arcade targets in a row", unlocked: false },
    { id: "full_sweep",    icon: "🏆", name: "Full Portfolio Tour", desc: "Visit every section of the resume", unlocked: false }
  ];

  // Shared Geometries for performance
  let sharedParticleGeo = null;

  // ---------------------------------------------------------------------------
  // WEB AUDIO SYNTHESIZER (Tasteful Procedural SFX + Ambient)
  // ---------------------------------------------------------------------------
  let audioCtx = null;
  let bgmTimer = null;
  let bgmStep = 0;
  let isMuted = false;

  // Chill pentatonic major-9th arpeggio
  const BGM_NOTES = [261.63, 329.63, 392.0, 493.88, 587.33, 493.88, 392.0, 329.63, 293.66, 392.0, 440.0, 587.33, 523.25, 440.0, 392.0, 329.63];

  function ensureAudio() {
    if (isMuted) return;
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audioCtx = new AC();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    startBGM();
  }

  function startBGM() {
    if (bgmTimer || isMuted || !audioCtx) return;
    bgmTimer = setInterval(() => {
      if (!isGameActive || isMuted || !audioCtx || audioCtx.state !== "running") return;
      const freq = BGM_NOTES[bgmStep % BGM_NOTES.length];
      bgmStep++;
      playTone(freq, 0.35, "sine", 0.022);
    }, 460);
  }

  function stopBGM() {
    if (bgmTimer) {
      clearInterval(bgmTimer);
      bgmTimer = null;
    }
  }

  function playTone(freq, dur, type = "sine", vol = 0.06, slideTo = null) {
    if (!audioCtx || isMuted || audioCtx.state !== "running") return;
    try {
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), now + dur);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + dur);
    } catch (e) {}
  }

  function sfxJump() { playTone(160, 0.16, "triangle", 0.07, 480); }
  function sfxHorn() {
    playTone(349.23, 0.22, "sawtooth", 0.045);
    playTone(440.0, 0.22, "sawtooth", 0.045);
  }
  function sfxBlast() { playTone(680, 0.14, "sawtooth", 0.05, 110); }
  function sfxCoin() {
    playTone(880, 0.09, "sine", 0.07);
    setTimeout(() => playTone(1318.5, 0.16, "sine", 0.07), 65);
  }
  function sfxHit(combo = 1) {
    const base = 440 * Math.pow(1.09, Math.min(combo, 8));
    playTone(base, 0.09, "triangle", 0.08, base * 1.35);
  }
  function sfxImpact() { playTone(120, 0.14, "triangle", 0.08, 45); }
  function sfxPin() { playTone(320 + Math.random() * 140, 0.1, "triangle", 0.05, 180); }
  function sfxFanfare() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
      setTimeout(() => playTone(f, 0.28, "triangle", 0.075), idx * 85);
    });
  }

  window.toggleMuteAudio = function () {
    isMuted = !isMuted;
    const btn = document.getElementById("btn-mute-game");
    if (btn) {
      btn.classList.toggle("muted", isMuted);
      btn.innerHTML = isMuted
        ? '<i class="fa-solid fa-volume-xmark"></i>'
        : '<i class="fa-solid fa-volume-high"></i>';
    }
    if (isMuted) stopBGM();
    else ensureAudio();
  };

  // ---------------------------------------------------------------------------
  // HELPER UTILITIES (Canvas Textures, Markdown, Accent Color)
  // ---------------------------------------------------------------------------
  function getPortfolioAccentHex() {
    const raw = window.designData?.accentColor || "#6366f1";
    // If resume accent is pure black/very dark grey, pick a vibrant electric indigo for 3D pop!
    const clean = raw.replace("#", "");
    if (clean.length === 6) {
      const r = parseInt(clean.slice(0, 2), 16);
      const g = parseInt(clean.slice(2, 4), 16);
      const b = parseInt(clean.slice(4, 6), 16);
      if (Math.max(r, g, b) < 75) return "#6366f1";
    }
    return raw;
  }

  function hexToInt(hex) {
    return parseInt(String(hex || "#6366f1").replace("#", ""), 16) || 0x6366f1;
  }

  function safeParseMarkdown(text) {
    if (!text) return "";
    if (typeof window.parseMarkdown === "function") {
      return window.parseMarkdown(text);
    }
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/\*(.+?)\*/g, "<em>$1</em>");
  }

  function escText(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getResumeRoleTagline() {
    const data = window.resumeData || {};
    const exp = (data.sections || []).find(s => /exp|work/i.test(s.id) || /exp|work/i.test(s.name || ""));
    if (exp && exp.items && exp.items[0]) {
      const it = exp.items[0];
      const rawTitle = (it.title || "").replace(/\*\*|\*|~/g, "").trim();
      const rawSub = (it.subtitle || "").replace(/\*\*|\*|~/g, "").trim();
      // If title contains pipe ("Company | Role"), extract cleanly
      if (rawTitle.includes("|")) {
        const parts = rawTitle.split("|").map(s => s.trim()).filter(Boolean);
        if (parts.length >= 2) return `${parts[1].split("—")[0].trim()} @ ${parts[0]}`;
      }
      const cleanSub = rawSub.length <= 60 ? rawSub.split("—")[0].trim() : "";
      if (cleanSub && rawTitle) return `${cleanSub} @ ${rawTitle}`;
      if (cleanSub) return cleanSub;
      if (rawTitle && rawTitle.length <= 50) return rawTitle;
    }
    return "Interactive 3D Portfolio";
  }

  function collectResumeSkillsList() {
    const skills = [];
    const data = window.resumeData || {};
    (data.sections || []).forEach(sec => {
      if (sec.type === "tags" && Array.isArray(sec.categories)) {
        sec.categories.forEach(cat => {
          (cat.tags || []).forEach(tag => {
            const clean = String(tag).replace(/\*\*|\*|~/g, "").replace(/\([^)]*\)/g, "").trim();
            if (clean && clean.length <= 22 && !skills.includes(clean)) {
              skills.push(clean);
            }
          });
        });
      }
    });
    if (skills.length === 0) {
      return ["JavaScript", "Python", "C++", "React", "Node.js", "AWS", "Docker", "SQL", "AI/ML", "Three.js"];
    }
    return skills;
  }

  /**
   * Generates a crisp, high-DPI stylized 3D sign texture with rounded pill border & accent bar.
   */
  function createSignTexture(title, subtitle, accentHex = "#6366f1", bgHex = "#0f172a") {
    const c = document.createElement("canvas");
    c.width = 768;
    c.height = 224;
    const ctx = c.getContext("2d");

    // Rounded background card
    const r = 28;
    ctx.fillStyle = bgHex;
    ctx.beginPath();
    ctx.moveTo(r, 8);
    ctx.lineTo(c.width - r, 8);
    ctx.quadraticCurveTo(c.width - 8, 8, c.width - 8, r);
    ctx.lineTo(c.width - 8, c.height - r);
    ctx.quadraticCurveTo(c.width - 8, c.height - 8, c.width - r, c.height - 8);
    ctx.lineTo(r, c.height - 8);
    ctx.quadraticCurveTo(8, c.height - 8, 8, c.height - r);
    ctx.lineTo(8, r);
    ctx.quadraticCurveTo(8, 8, r, 8);
    ctx.closePath();
    ctx.fill();

    // Accent border & top stripe
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 8;
    ctx.stroke();

    ctx.fillStyle = accentHex;
    ctx.fillRect(28, 22, c.width - 56, 8);

    // Title
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    let fontSize = 58;
    ctx.font = `800 ${fontSize}px 'Outfit', 'Inter', sans-serif`;
    while (ctx.measureText(title).width > c.width - 80 && fontSize > 30) {
      fontSize -= 4;
      ctx.font = `800 ${fontSize}px 'Outfit', 'Inter', sans-serif`;
    }
    ctx.fillText(title, c.width / 2, subtitle ? 100 : 122);

    // Subtitle
    if (subtitle) {
      ctx.fillStyle = "#cbd5e1";
      ctx.font = `600 30px 'Inter', sans-serif`;
      const trimmedSub = subtitle.length > 44 ? subtitle.slice(0, 42) + "…" : subtitle;
      ctx.fillText(trimmedSub, c.width / 2, 166);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    return tex;
  }

  function createGroundTexture(theme) {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext("2d");

    ctx.fillStyle = theme.groundBg;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle organic speckle variation
    for (let i = 0; i < 650; i++) {
      ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.03)" : "rgba(0,0,0,0.035)";
      ctx.fillRect(Math.random() * 512, Math.random() * 512, 6 + Math.random() * 14, 6 + Math.random() * 14);
    }

    // Crisp stylized grid lines
    ctx.strokeStyle = theme.groundGrid;
    ctx.lineWidth = 2;
    const step = 64;
    for (let x = 0; x <= 512; x += step) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 512); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, x); ctx.lineTo(512, x); ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(16, 16);
    tex.anisotropy = 4;
    return tex;
  }

  function createSoccerBallTexture() {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = "#111827";
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 8; col++) {
        if ((row + col) % 2 === 0) {
          ctx.beginPath();
          ctx.arc(col * 32 + 16, row * 32 + 16, 10, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    return new THREE.CanvasTexture(c);
  }

  function createRampChevronTexture() {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 512;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(0, 0, 256, 512);

    // Side safety stripes
    ctx.fillStyle = "#f59e0b";
    ctx.fillRect(0, 0, 22, 512);
    ctx.fillRect(234, 0, 22, 512);

    // Glowing cyan turbo chevrons
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 18;
    ctx.lineCap = "round";
    for (let y = 70; y < 512; y += 110) {
      ctx.beginPath();
      ctx.moveTo(56, y + 40);
      ctx.lineTo(128, y - 16);
      ctx.lineTo(200, y + 40);
      ctx.stroke();
    }
    return new THREE.CanvasTexture(c);
  }

  // ---------------------------------------------------------------------------
  // LIFECYCLE: START & CLOSE
  // ---------------------------------------------------------------------------
  window.start3DResumeGame = function () {
    if (isGameActive) return;
    isGameActive = true;

    const dialog = document.getElementById("game3d-dialog");
    if (!dialog) return;
    dialog.showModal();

    const loader = document.getElementById("game-loader");
    const loaderTitle = document.getElementById("g3d-loader-title");
    const candidateName = (window.resumeData?.personal?.name || "Portfolio").trim();
    if (loaderTitle) loaderTitle.textContent = `Building ${candidateName}'s 3D World...`;
    if (loader) {
      loader.style.opacity = "1";
      loader.style.display = "flex";
    }

    setTimeout(() => {
      try {
        resetRuntimeState();
        initScene();
        buildWorld();
        buildHUDAndNavigation();
        setupListeners();
        handleResize();

        lastTime = performance.now();
        animate(lastTime);

        if (loader) {
          loader.style.opacity = "0";
          setTimeout(() => {
            if (loader) loader.style.display = "none";
          }, 420);
        }

        showTicker("Drive with WASD + Shift Nitro! Click any top pill to teleport, or hit Bowling, Soccer & Stunt Ramp!");
      } catch (err) {
        console.error("[Career World 3D] Init error:", err);
        if (loader) loader.style.display = "none";
      }
    }, 120);
  };

  window.close3DResumeGame = function () {
    if (!isGameActive) return;
    isGameActive = false;

    stopBGM();
    if (animationFrameId) {
      cancelAnimationFrame(animationFrameId);
      animationFrameId = null;
    }

    removeListeners();
    disposeScene();

    const dialog = document.getElementById("game3d-dialog");
    if (dialog && dialog.open) dialog.close();

    document.getElementById("hud-details")?.classList.remove("active");
    document.getElementById("g3d-minigame-bar")?.classList.remove("active");
    document.getElementById("g3d-help-popover")?.classList.remove("open");
  };

  function resetRuntimeState() {
    keys.w = keys.a = keys.s = keys.d = keys.shift = keys.space = false;
    camOrbit.yaw = 0;
    camOrbit.pitch = 0.42;
    camOrbit.distance = 11.5;
    camOrbit.targetDistance = 11.5;
    cameraShake = 0;

    rover.x = 0; rover.y = 0; rover.z = 7.5;
    rover.vx = 0; rover.vy = 0; rover.vz = 0;
    rover.speed = 0; rover.yaw = Math.PI; rover.steerAngle = 0;
    rover.isGrounded = true; rover.nitro = 100;
    rover.pitchTilt = 0; rover.rollTilt = 0; rover.wheelSpin = 0;
    rover.hornCooldown = 0; rover.blastCooldown = 0;
    rover.wheels = []; rover.frontWheelPivots = [];
    rover.brakeLights = []; rover.flameMeshes = [];

    zones = [];
    skillCoins = [];
    crates = [];
    projectiles = [];
    particles = [];
    shockwaves = [];
    animObjects = [];
    staticColliders = [];
    roverHeadlights = [];
    lampLights = [];
    lampBulbs = [];
    worldClouds = [];
    starField = null;
    groundMesh = null;
    ambientMotes = null;

    bowling.pins = []; bowling.ball = null; bowling.score = 0; bowling.strikes = 0; bowling.resetPending = false;
    soccer.ball = null; soccer.goals = 0; soccer.goalCooldown = 0;
    stunt.ringMesh = null; stunt.trophyMesh = null; stunt.ringCooldown = 0; stunt.jumps = 0;
    range.targets = []; range.hits = 0; range.combo = 0; range.comboTimer = 0; range.score = 0;

    xp = 0;
    visitedSections = new Set();
    collectedCoins = 0;
    activeZoneId = null;
    drawerManuallyClosedZone = null;
    activeMinigameKey = null;
    ACHIEVEMENTS.forEach(a => { a.unlocked = false; });

    const toastStack = document.getElementById("g3d-toast-stack");
    if (toastStack) toastStack.innerHTML = "";
  }

  // ---------------------------------------------------------------------------
  // THREE.JS SCENE & LIGHTING SETUP
  // ---------------------------------------------------------------------------
  function initScene() {
    const container = document.getElementById("game-container");
    const canvas = document.getElementById("game3d-canvas");
    minimapCanvas = document.getElementById("game3d-minimap");
    minimapCtx = minimapCanvas ? minimapCanvas.getContext("2d") : null;

    const width = container.clientWidth || window.innerWidth || 1200;
    const height = container.clientHeight || window.innerHeight || 800;

    const theme = THEMES[currentThemeIdx];

    scene = new THREE.Scene();
    scene.background = new THREE.Color(theme.sky);
    scene.fog = new THREE.FogExp2(theme.fog, theme.fogDensity);

    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if (THREE.sRGBEncoding) renderer.outputEncoding = THREE.sRGBEncoding;

    camera = new THREE.PerspectiveCamera(56, width / height, 0.2, 220);

    // Hemisphere + Directional Sun
    hemiLight = new THREE.HemisphereLight(theme.hemiSky, theme.hemiGround, theme.hemiIntensity);
    scene.add(hemiLight);

    sunLight = new THREE.DirectionalLight(theme.sunColor, theme.sunIntensity);
    sunLight.position.set(35, 55, 28);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 5;
    sunLight.shadow.camera.far = 160;
    const d = 52;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    scene.add(sunLight);

    sharedParticleGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
  }

  function applyWorldTheme(idx) {
    currentThemeIdx = idx % THEMES.length;
    const theme = THEMES[currentThemeIdx];
    if (!scene) return;

    scene.background = new THREE.Color(theme.sky);
    scene.fog = new THREE.FogExp2(theme.fog, theme.fogDensity);

    if (hemiLight) {
      hemiLight.color.setHex(theme.hemiSky);
      hemiLight.groundColor.setHex(theme.hemiGround);
      hemiLight.intensity = theme.hemiIntensity;
    }
    if (sunLight) {
      sunLight.color.setHex(theme.sunColor);
      sunLight.intensity = theme.sunIntensity;
    }
    if (groundMesh && groundMesh.material) {
      if (groundMesh.material.map) groundMesh.material.map.dispose();
      groundMesh.material.map = createGroundTexture(theme);
      groundMesh.material.needsUpdate = true;
    }
    if (starField) starField.visible = theme.nightMode;

    roverHeadlights.forEach(l => { l.intensity = theme.nightMode ? 2.4 : 0.2; });
    lampLights.forEach(l => { l.intensity = theme.nightMode ? 1.5 : 0.0; });
    lampBulbs.forEach(m => {
      m.material.emissiveIntensity = theme.nightMode ? 1.4 : 0.3;
    });

    const btn = document.getElementById("btn-cycle-theme");
    if (btn) {
      btn.innerHTML = `<i class="fa-solid ${theme.icon}"></i>`;
      btn.title = `Theme: ${theme.name} (Click to switch)`;
    }
    showTicker(`World Theme: ${theme.name}`);
  }

  // ---------------------------------------------------------------------------
  // WORLD CONSTRUCTION
  // ---------------------------------------------------------------------------
  function buildWorld() {
    const theme = THEMES[currentThemeIdx];
    const accentHex = getPortfolioAccentHex();
    const accentInt = hexToInt(accentHex);

    // 1. Stylized Ground Plane (1 draw call!)
    const groundGeo = new THREE.PlaneGeometry(140, 140);
    const groundMat = new THREE.MeshLambertMaterial({ map: createGroundTexture(theme) });
    groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.receiveShadow = true;
    scene.add(groundMesh);

    // 2. Central Plaza & Circular Scenic Boulevard
    buildRoadsAndPlaza(accentInt);

    // 3. Giant 3D Candidate Hero Monument at (0, 0, -4.5)
    buildHeroMonument(accentHex, accentInt);

    // 4. Dynamic Resume Section Pavilions around the Boulevard
    buildResumeZones(accentHex, accentInt);

    // 5. Four Playable Mini-Game Arenas
    buildBowlingAlley();
    buildSoccerPitch();
    buildStuntRampAndSkyRing();
    buildArcheryRange();

    // 6. Smashable Physics Crate Pyramids
    buildCrateTower(-10, -10);
    buildCrateTower(12, 12);
    buildCrateTower(-21, 8);

    // 7. Collectible Floating Skill Coins (drawn from actual resume skills!)
    buildSkillCoins();

    // 8. Trees, Streetlamps, Clouds, Night Stars & Floating Dust Motes
    buildSceneryAndAtmosphere();

    // 9. Playable 3D Sports Rover
    buildSportsRover(accentInt);
  }

  function buildRoadsAndPlaza(accentInt) {
    // Central hub circle
    const plazaMat = new THREE.MeshLambertMaterial({ color: 0x334155 });
    const plaza = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 8.8, 0.08, 36), plazaMat);
    plaza.position.set(0, 0.03, 0);
    plaza.receiveShadow = true;
    scene.add(plaza);

    // Glowing inner accent ring around plaza
    const ringMat = new THREE.MeshBasicMaterial({ color: accentInt });
    const plazaRing = new THREE.Mesh(new THREE.RingGeometry(8.1, 8.45, 48), ringMat);
    plazaRing.rotation.x = -Math.PI / 2;
    plazaRing.position.set(0, 0.08, 0);
    scene.add(plazaRing);

    // Scenic Boulevard Ring (radius 18..22)
    const roadMat = new THREE.MeshLambertMaterial({ color: 0x3b4252 });
    const roadRing = new THREE.Mesh(new THREE.RingGeometry(15.2, 19.6, 64), roadMat);
    roadRing.rotation.x = -Math.PI / 2;
    roadRing.position.set(0, 0.04, 0);
    roadRing.receiveShadow = true;
    scene.add(roadRing);

    // Dashed center line on boulevard
    const dashMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const dash = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.02, 1.3), dashMat);
      dash.position.set(Math.cos(a) * 17.4, 0.055, Math.sin(a) * 17.4);
      dash.rotation.y = -a;
      scene.add(dash);
    }

    // 4 Cardinal Connecting Roads (North, South, East to Soccer, West to Bowling)
    const spokeSpecs = [
      { x: 0, z: -12, w: 3.4, l: 10 },
      { x: 0, z: 12, w: 3.4, l: 10 },
      { x: 16, z: 0, w: 18, l: 3.4 },
      { x: -18, z: -3, w: 22, l: 3.4 }
    ];
    spokeSpecs.forEach(sp => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sp.w, 0.06, sp.l), roadMat);
      m.position.set(sp.x, 0.025, sp.z);
      m.receiveShadow = true;
      scene.add(m);
    });

    // Subtle Perimeter Guard Posts at ±46m
    const postMat = new THREE.MeshLambertMaterial({ color: 0x64748b });
    const capMat = new THREE.MeshBasicMaterial({ color: accentInt });
    for (let i = -44; i <= 44; i += 11) {
      [
        [i, -46.5], [i, 46.5], [-46.5, i], [46.5, i]
      ].forEach(([px, pz]) => {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.4, 0.6), postMat);
        post.position.set(px, 0.7, pz);
        scene.add(post);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.18, 0.66), capMat);
        cap.position.set(px, 1.48, pz);
        scene.add(cap);
      });
    }
  }

  function buildHeroMonument(accentHex, accentInt) {
    const p = window.resumeData?.personal || {};
    const name = (p.name || "YOUR PORTFOLIO").toUpperCase();
    const tagline = getResumeRoleTagline();

    const group = new THREE.Group();
    group.position.set(0, 0, -4.2);

    // Stepped Monument Base
    const base1 = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.5, 2.6), new THREE.MeshLambertMaterial({ color: 0x1e293b }));
    base1.position.y = 0.25;
    base1.castShadow = true;
    base1.receiveShadow = true;
    group.add(base1);

    const trim = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.12, 2.8), new THREE.MeshBasicMaterial({ color: accentInt }));
    trim.position.y = 0.54;
    group.add(trim);

    // Twin sleek support columns
    const colMat = new THREE.MeshLambertMaterial({ color: 0x334155 });
    [-3.7, 3.7].forEach(cx => {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.55, 4.2, 0.55), colMat);
      col.position.set(cx, 2.6, 0);
      col.castShadow = true;
      group.add(col);
    });

    // Huge Crisp Hero Billboard
    const signTex = createSignTexture(name, tagline, accentHex, "#0f172a");
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(7.8, 2.4, 0.3),
      [
        colMat, colMat, colMat, colMat,
        new THREE.MeshBasicMaterial({ map: signTex }),
        new THREE.MeshBasicMaterial({ map: signTex })
      ]
    );
    board.position.set(0, 3.1, 0);
    board.castShadow = true;
    group.add(board);

    // Floating Rotating Holographic Crown Gem above Monument
    const gem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.68, 0),
      new THREE.MeshPhongMaterial({ color: accentInt, emissive: accentInt, emissiveIntensity: 0.45, shininess: 90 })
    );
    gem.position.set(0, 5.2, 0);
    group.add(gem);
    animObjects.push({ mesh: gem, baseY: 5.2, spinY: 0.025, bobAmp: 0.22, bobSpeed: 2.2 });

    // Glowing Interactive Activation Pad right in front of the monument
    const padRing = new THREE.Mesh(
      new THREE.RingGeometry(1.7, 2.15, 32),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide })
    );
    padRing.rotation.x = -Math.PI / 2;
    padRing.position.set(0, 0.09, 3.2);
    group.add(padRing);

    scene.add(group);
    staticColliders.push({ x: 0, z: -4.2, r: 2.2 });

    zones.push({
      id: "personal",
      name: "Profile",
      icon: "fa-user",
      x: 0,
      z: -1.0,
      spawnX: 0,
      spawnZ: 3.4,
      spawnYaw: Math.PI,
      radius: 3.2,
      padRing,
      color: "#38bdf8",
      isMinigame: false
    });
  }

  function buildResumeZones(accentHex, accentInt) {
    const dataSections = (window.resumeData?.sections || []).filter(sec => {
      const vis = window.designData?.sectionVisibility;
      return !vis || vis[sec.id] !== false;
    });

    const palette = ["#6366f1", "#ec4899", "#14b8a6", "#f59e0b", "#8b5cf6", "#3b82f6", "#10b981", "#f43f5e"];

    // Arrange resume landmarks cleanly along the scenic upper/side arc (-150° to -30° and inner wings)
    // avoiding West Bowling (x=-30) and East Soccer (x=+32) and South Mini-games
    const count = Math.max(1, dataSections.length);
    const startAngle = -Math.PI * 0.88; // West-North-West
    const endAngle = -Math.PI * 0.12;   // East-North-East
    const arcRadius = 21.5;

    dataSections.forEach((sec, idx) => {
      const t = count === 1 ? 0.5 : idx / (count - 1);
      const angle = startAngle + t * (endAngle - startAngle);
      const zx = Math.cos(angle) * arcRadius;
      const zz = Math.sin(angle) * arcRadius;
      const colorHex = palette[idx % palette.length];
      const colorInt = hexToInt(colorHex);

      // Face inward toward the center plaza
      const faceYaw = Math.atan2(-zx, -zz);

      const landmark = new THREE.Group();
      landmark.position.set(zx, 0, zz);
      landmark.rotation.y = faceYaw;

      const secKey = (sec.id || sec.name || "").toLowerCase();
      buildSectionArchitecture(landmark, sec, secKey, colorHex, colorInt);

      // Interactive pad directly in front of the landmark (local +Z points toward plaza!)
      const padMesh = new THREE.Mesh(
        new THREE.RingGeometry(1.85, 2.35, 36),
        new THREE.MeshBasicMaterial({ color: colorInt, side: THREE.DoubleSide })
      );
      padMesh.rotation.x = -Math.PI / 2;
      padMesh.position.set(0, 0.08, 3.9);
      landmark.add(padMesh);

      // Subtle glowing inner pad disc
      const padFill = new THREE.Mesh(
        new THREE.CircleGeometry(1.85, 32),
        new THREE.MeshBasicMaterial({ color: colorInt, transparent: true, opacity: 0.18, side: THREE.DoubleSide })
      );
      padFill.rotation.x = -Math.PI / 2;
      padFill.position.set(0, 0.07, 3.9);
      landmark.add(padFill);

      // Floating High-DPI Signboard
      const countMeta = sec.type === "tags"
        ? `${(sec.categories || []).reduce((n, c) => n + (c.tags?.length || 0), 0)} Skills`
        : `${(sec.items || []).length} ${(sec.items || []).length === 1 ? "Entry" : "Entries"}`;

      const signTex = createSignTexture(sec.name.toUpperCase(), `${countMeta} • Drive on pad to inspect`, colorHex, "#0f172a");
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(5.6, 1.65),
        new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide })
      );
      sign.position.set(0, 5.4, 0.8);
      landmark.add(sign);

      scene.add(landmark);

      // World position of the activation pad (offset +3.9 along local +Z)
      const padWorldX = zx + Math.sin(faceYaw) * 3.9;
      const padWorldZ = zz + Math.cos(faceYaw) * 3.9;
      const spawnWorldX = zx + Math.sin(faceYaw) * 6.2;
      const spawnWorldZ = zz + Math.cos(faceYaw) * 6.2;

      staticColliders.push({ x: zx, z: zz, r: 2.3 });

      zones.push({
        id: sec.id,
        name: sec.name,
        icon: getZoneIcon(secKey),
        x: padWorldX,
        z: padWorldZ,
        spawnX: spawnWorldX,
        spawnZ: spawnWorldZ,
        spawnYaw: faceYaw + Math.PI, // Facing the landmark
        radius: 3.3,
        padRing: padMesh,
        padFill,
        color: colorHex,
        isMinigame: false
      });
    });
  }

  function getZoneIcon(key) {
    if (key.includes("summary") || key.includes("profile")) return "fa-align-left";
    if (key.includes("skill")) return "fa-code";
    if (key.includes("exp") || key.includes("work")) return "fa-briefcase";
    if (key.includes("proj")) return "fa-rocket";
    if (key.includes("edu")) return "fa-graduation-cap";
    if (key.includes("cert")) return "fa-certificate";
    return "fa-trophy";
  }

  function buildSectionArchitecture(group, sec, secKey, colorHex, colorInt) {
    const stoneMat = new THREE.MeshLambertMaterial({ color: 0x1e293b });
    const lightMat = new THREE.MeshLambertMaterial({ color: 0x334155 });
    const glowMat = new THREE.MeshPhongMaterial({ color: colorInt, emissive: colorInt, emissiveIntensity: 0.55 });

    // Base plinth
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.45, 3.6), stoneMat);
    plinth.position.y = 0.225;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    group.add(plinth);

    if (secKey.includes("exp") || secKey.includes("work")) {
      // Twin Modern Glass Skyscrapers
      const tower1 = new THREE.Mesh(new THREE.BoxGeometry(1.7, 4.2, 1.7), lightMat);
      tower1.position.set(-1.1, 2.5, -0.2);
      tower1.castShadow = true;
      group.add(tower1);

      const tower2 = new THREE.Mesh(new THREE.BoxGeometry(1.5, 3.2, 1.5), stoneMat);
      tower2.position.set(1.15, 2.0, 0.1);
      tower2.castShadow = true;
      group.add(tower2);

      // Glowing horizontal floor strips
      for (let y = 1.2; y <= 4.1; y += 0.72) {
        const win = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.16, 1.76), glowMat);
        win.position.set(-1.1, y, -0.2);
        group.add(win);
      }
      for (let y = 1.1; y <= 3.1; y += 0.68) {
        const win = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.14, 1.56), glowMat);
        win.position.set(1.15, y, 0.1);
        group.add(win);
      }
    } else if (secKey.includes("skill")) {
      // Tech Crystal Core + Orbiting Glowing Skill Cubes
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(1.05, 0), glowMat);
      core.position.set(0, 2.6, 0);
      core.castShadow = true;
      group.add(core);
      animObjects.push({ mesh: core, baseY: 2.6, spinY: 0.02, spinX: 0.01, bobAmp: 0.25, bobSpeed: 2.4 });

      const orbitRing = new THREE.Group();
      orbitRing.position.set(0, 2.5, 0);
      const orbitColors = [0x38bdf8, 0xf97316, 0x34d399, 0xf43f5e, 0xfbbf24, 0xa78bfa];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const orb = new THREE.Mesh(
          new THREE.BoxGeometry(0.45, 0.45, 0.45),
          new THREE.MeshPhongMaterial({ color: orbitColors[i], emissive: orbitColors[i], emissiveIntensity: 0.4 })
        );
        orb.position.set(Math.cos(a) * 2.1, Math.sin(a * 2) * 0.35, Math.sin(a) * 2.1);
        orbitRing.add(orb);
      }
      group.add(orbitRing);
      animObjects.push({ mesh: orbitRing, baseY: 2.5, spinY: 0.022, bobAmp: 0, bobSpeed: 0 });
    } else if (secKey.includes("proj")) {
      // Sci-Fi Holographic Expo Arch + Rotating Wireframe Sphere
      const arch = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.22, 10, 28, Math.PI), lightMat);
      arch.position.set(0, 0.45, 0);
      arch.castShadow = true;
      group.add(arch);

      const holo = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.95, 0),
        new THREE.MeshBasicMaterial({ color: colorInt, wireframe: true })
      );
      holo.position.set(0, 2.3, 0);
      group.add(holo);
      animObjects.push({ mesh: holo, baseY: 2.3, spinY: 0.025, spinX: 0.012, bobAmp: 0.2, bobSpeed: 2.0 });

      const innerCore = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 12), glowMat);
      innerCore.position.set(0, 2.3, 0);
      group.add(innerCore);
    } else if (secKey.includes("edu")) {
      // Classical Pillared Observatory + Floating Cap Crystal
      [-1.7, -0.6, 0.6, 1.7].forEach(px => {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 3.0, 10), lightMat);
        col.position.set(px, 1.95, -0.3);
        col.castShadow = true;
        group.add(col);
      });
      const roof = new THREE.Mesh(new THREE.ConeGeometry(2.7, 1.1, 4), stoneMat);
      roof.position.set(0, 3.9, -0.3);
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      group.add(roof);
      const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), glowMat);
      beacon.position.set(0, 4.7, -0.3);
      group.add(beacon);
      animObjects.push({ mesh: beacon, baseY: 4.7, spinY: 0.03, bobAmp: 0.12, bobSpeed: 2.6 });
    } else {
      // Trophy / Showcase Pedestal Monument
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.0, 2.2, 8), lightMat);
      pillar.position.set(0, 1.55, 0);
      pillar.castShadow = true;
      group.add(pillar);

      const trophy = new THREE.Mesh(new THREE.TorusKnotGeometry(0.65, 0.2, 48, 8), glowMat);
      trophy.position.set(0, 3.3, 0);
      group.add(trophy);
      animObjects.push({ mesh: trophy, baseY: 3.3, spinY: 0.022, bobAmp: 0.18, bobSpeed: 2.2 });
    }
  }

  // ---------------------------------------------------------------------------
  // MINI-GAME 1: PHYSICS BOWLING ALLEY (West Wing)
  // ---------------------------------------------------------------------------
  function buildBowlingAlley() {
    const lx = bowling.laneX;
    const group = new THREE.Group();

    // Polished wooden bowling lane
    const lane = new THREE.Mesh(
      new THREE.BoxGeometry(6.6, 0.12, 26),
      new THREE.MeshLambertMaterial({ color: 0xd99b52 })
    );
    lane.position.set(lx, 0.06, -15);
    lane.receiveShadow = true;
    group.add(lane);

    // Neon glowing lane rails
    const railMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e });
    [-3.5, 3.5].forEach(dx => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, 26), railMat);
      rail.position.set(lx + dx, 0.22, -15);
      group.add(rail);
    });

    // Backstop wall + Neon Sign
    const backWall = new THREE.Mesh(
      new THREE.BoxGeometry(7.6, 3.4, 0.6),
      new THREE.MeshLambertMaterial({ color: 0x1e293b })
    );
    backWall.position.set(lx, 1.7, -28.2);
    group.add(backWall);

    const signTex = createSignTexture("BOWLING ALLEY", "Ram the ball or press F to strike!", "#f43f5e", "#0f172a");
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 2.0), new THREE.MeshBasicMaterial({ map: signTex }));
    sign.position.set(lx, 4.4, -27.8);
    group.add(sign);

    scene.add(group);

    // Oversized glossy Bowling Ball
    const ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(bowling.ballRadius, 18, 18),
      new THREE.MeshPhongMaterial({ color: 0xe11d48, shininess: 110, specular: 0xffffff })
    );
    ballMesh.position.set(bowling.ballStart.x, bowling.ballStart.y, bowling.ballStart.z);
    ballMesh.castShadow = true;
    scene.add(ballMesh);
    bowling.ball = ballMesh;

    // 10 Bowling Pins
    const pinGeo = new THREE.CylinderGeometry(0.22, 0.32, 1.25, 10);
    const pinMat = new THREE.MeshLambertMaterial({ color: 0xf8fafc });
    const stripeGeo = new THREE.CylinderGeometry(0.25, 0.25, 0.16, 10);
    const stripeMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });

    const baseZ = -22.5;
    const sp = 1.05;
    const coords = [
      [0, 0],
      [-sp * 0.5, -sp], [sp * 0.5, -sp],
      [-sp, -sp * 2], [0, -sp * 2], [sp, -sp * 2],
      [-sp * 1.5, -sp * 3], [-sp * 0.5, -sp * 3], [sp * 0.5, -sp * 3], [sp * 1.5, -sp * 3]
    ];

    coords.forEach(([dx, dz]) => {
      const pivot = new THREE.Group();
      pivot.position.set(lx + dx, 0.12, baseZ + dz);

      const body = new THREE.Mesh(pinGeo, pinMat);
      body.position.y = 0.62;
      body.castShadow = true;
      pivot.add(body);

      const stripe = new THREE.Mesh(stripeGeo, stripeMat);
      stripe.position.y = 0.9;
      pivot.add(stripe);

      scene.add(pivot);
      bowling.pins.push({
        pivot,
        origX: lx + dx,
        origZ: baseZ + dz,
        vx: 0, vy: 0, vz: 0,
        rx: 0, rz: 0,
        vrx: 0, vrz: 0,
        toppled: false
      });
    });
  }

  function resetBowlingAlley() {
    bowling.pins.forEach(p => {
      p.pivot.position.set(p.origX, 0.12, p.origZ);
      p.pivot.rotation.set(0, 0, 0);
      p.vx = p.vy = p.vz = p.rx = p.rz = p.vrx = p.vrz = 0;
      p.toppled = false;
    });
    if (bowling.ball) {
      bowling.ball.position.set(bowling.ballStart.x, bowling.ballStart.y, bowling.ballStart.z);
    }
    bowling.ballVel = { x: 0, y: 0, z: 0 };
    bowling.resetPending = false;
    updateMinigameBar("bowling", "Bowling Alley", "Ram the ball at Nitro speed or Blast (F)!", `${bowling.score} pts`);
    showTicker("Bowling pins racked! Charge down the West lane!");
  }

  // ---------------------------------------------------------------------------
  // MINI-GAME 2: GIANT PHYSICS SOCCER PITCH (East Wing)
  // ---------------------------------------------------------------------------
  function buildSoccerPitch() {
    const cx = soccer.centerX;
    const cz = soccer.centerZ;
    const group = new THREE.Group();

    // Lush emerald field
    const pitch = new THREE.Mesh(
      new THREE.BoxGeometry(soccer.halfW * 2, 0.08, soccer.halfL * 2),
      new THREE.MeshLambertMaterial({ color: 0x16a34a })
    );
    pitch.position.set(cx, 0.04, cz);
    pitch.receiveShadow = true;
    group.add(pitch);

    // White pitch lines
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const midLine = new THREE.Mesh(new THREE.BoxGeometry(soccer.halfW * 2, 0.02, 0.2), lineMat);
    midLine.position.set(cx, 0.09, cz);
    group.add(midLine);

    const centerCircle = new THREE.Mesh(new THREE.RingGeometry(2.6, 2.85, 36), lineMat);
    centerCircle.rotation.x = -Math.PI / 2;
    centerCircle.position.set(cx, 0.095, cz);
    group.add(centerCircle);

    // 2 Soccer Goals (North & South ends)
    const postMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const netMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: true, transparent: true, opacity: 0.45 });

    [-1, 1].forEach(dir => {
      const gz = cz + dir * (soccer.halfL - 0.5);
      const goalW = 6.4;
      const goalH = 3.2;

      const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, goalH, 8), postMat);
      postL.position.set(cx - goalW / 2, goalH / 2, gz);
      group.add(postL);

      const postR = postL.clone();
      postR.position.x = cx + goalW / 2;
      group.add(postR);

      const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, goalW + 0.25, 8), postMat);
      crossbar.rotation.z = Math.PI / 2;
      crossbar.position.set(cx, goalH, gz);
      group.add(crossbar);

      const net = new THREE.Mesh(new THREE.BoxGeometry(goalW, goalH, 1.8), netMat);
      net.position.set(cx, goalH / 2, gz + dir * 0.9);
      group.add(net);
    });

    // Stadium Sign (elevated cleanly on East sideline so it never blocks driving)
    const signTex = createSignTexture("SOCCER ARENA", "Dribble & Boost-Kick into either goal!", "#22c55e", "#0f172a");
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 2.1), new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide }));
    sign.position.set(cx + soccer.halfW + 3.2, 5.4, cz);
    sign.rotation.y = -Math.PI / 2;
    group.add(sign);

    scene.add(group);

    // Bouncy Oversized Soccer Ball
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(soccer.ballRadius, 20, 20),
      new THREE.MeshPhongMaterial({ map: createSoccerBallTexture(), shininess: 45 })
    );
    ball.position.set(cx, soccer.ballRadius + 0.1, cz);
    ball.castShadow = true;
    scene.add(ball);
    soccer.ball = ball;
  }

  function resetSoccerBall() {
    if (soccer.ball) {
      soccer.ball.position.set(soccer.centerX, soccer.ballRadius + 1.2, soccer.centerZ);
    }
    soccer.ballVel = { x: 0, y: 0.05, z: 0 };
  }

  // ---------------------------------------------------------------------------
  // MINI-GAME 3: MEGA STUNT RAMP & FLOATING SKY RING (South-West)
  // ---------------------------------------------------------------------------
  function buildStuntRampAndSkyRing() {
    const rx = stunt.rampX;
    const rz = stunt.rampZ;
    const group = new THREE.Group();

    // Sloped wedge ramp built from stepped/tilted deck + side walls
    const deckLen = Math.hypot(stunt.rampLength, stunt.rampHeight);
    const slopeAngle = Math.atan2(stunt.rampHeight, stunt.rampLength);

    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(stunt.rampWidth, 0.35, deckLen),
      new THREE.MeshLambertMaterial({ map: createRampChevronTexture() })
    );
    deck.position.set(rx, stunt.rampHeight / 2, rz + stunt.rampLength / 2);
    deck.rotation.x = -slopeAngle;
    deck.castShadow = true;
    deck.receiveShadow = true;
    group.add(deck);

    // Support pillars under ramp high end
    const pillarMat = new THREE.MeshLambertMaterial({ color: 0x334155 });
    [-stunt.rampWidth / 2 + 0.4, stunt.rampWidth / 2 - 0.4].forEach(dx => {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.5, stunt.rampHeight, 0.5), pillarMat);
      p.position.set(rx + dx, stunt.rampHeight / 2, rz + stunt.rampLength - 0.3);
      p.castShadow = true;
      group.add(p);
    });

    // Giant Glowing Sky Ring floating ahead of the ramp (+Z)
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(3.2, 0.28, 12, 36),
      new THREE.MeshPhongMaterial({ color: 0xfbbf24, emissive: 0xf59e0b, emissiveIntensity: 0.7 })
    );
    ring.position.set(stunt.ringPos.x, stunt.ringPos.y, stunt.ringPos.z);
    group.add(ring);
    stunt.ringMesh = ring;

    // Floating Golden Star Trophy inside the ring
    const trophy = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.9, 0),
      new THREE.MeshPhongMaterial({ color: 0xfef08a, emissive: 0xf59e0b, emissiveIntensity: 0.6, shininess: 100 })
    );
    trophy.position.set(stunt.ringPos.x, stunt.ringPos.y, stunt.ringPos.z);
    group.add(trophy);
    stunt.trophyMesh = trophy;
    animObjects.push({ mesh: trophy, baseY: stunt.ringPos.y, spinY: 0.04, bobAmp: 0.3, bobSpeed: 3.0 });

    // Stunt Sign
    const signTex = createSignTexture("TURBO STUNT RAMP", "Hold SHIFT Nitro to fly through the Ring!", "#f59e0b", "#0f172a");
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 1.8), new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide }));
    sign.position.set(rx - 5.2, 3.6, rz + 4);
    sign.rotation.y = Math.PI * 0.25;
    group.add(sign);

    scene.add(group);
  }

  // ---------------------------------------------------------------------------
  // MINI-GAME 4: ARCADE TARGET BLASTER RANGE (South-East)
  // ---------------------------------------------------------------------------
  function buildArcheryRange() {
    const ox = range.originX;
    const oz = range.originZ;
    const group = new THREE.Group();

    const signTex = createSignTexture("TARGET BLASTER", "Aim & press F or Click to build Combos!", "#06b6d4", "#0f172a");
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 1.85), new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide }));
    sign.position.set(ox, 5.4, oz + 2.2);
    sign.rotation.y = Math.PI;
    group.add(sign);

    scene.add(group);

    // 5 Glowing Oscillating Bulls-Eye Targets
    const targetColors = [0x06b6d4, 0xf43f5e, 0xfbbf24, 0xa855f7, 0x22c55e];
    for (let i = 0; i < 5; i++) {
      const tx = ox - 7.0 + i * 3.5;
      const tz = oz + (i % 2 === 0 ? 0 : 1.5);
      const tGroup = new THREE.Group();
      tGroup.position.set(tx, 2.6 + (i % 2) * 0.8, tz);

      const outer = new THREE.Mesh(
        new THREE.CylinderGeometry(1.05, 1.05, 0.2, 20),
        new THREE.MeshPhongMaterial({ color: 0xf8fafc })
      );
      outer.rotation.x = Math.PI / 2;
      outer.castShadow = true;
      tGroup.add(outer);

      const midRing = new THREE.Mesh(
        new THREE.CylinderGeometry(0.7, 0.7, 0.24, 20),
        new THREE.MeshBasicMaterial({ color: targetColors[i] })
      );
      midRing.rotation.x = Math.PI / 2;
      tGroup.add(midRing);

      const bullseye = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.32, 0.28, 16),
        new THREE.MeshBasicMaterial({ color: 0xfef08a })
      );
      bullseye.rotation.x = Math.PI / 2;
      tGroup.add(bullseye);

      // Stand post
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.1, 0.12, 2.8, 8),
        new THREE.MeshLambertMaterial({ color: 0x475569 })
      );
      post.position.set(tx, 1.3, tz);
      scene.add(post);

      scene.add(tGroup);
      range.targets.push({
        mesh: tGroup,
        baseX: tx,
        baseY: 2.6 + (i % 2) * 0.8,
        baseZ: tz,
        phase: i * 1.3,
        spinVel: 0,
        points: i === 2 ? 100 : 50
      });
    }
  }

  // ---------------------------------------------------------------------------
  // SMASHABLE PHYSICS CRATE TOWERS & COLLECTIBLE SKILL COINS
  // ---------------------------------------------------------------------------
  function buildCrateTower(cx, cz) {
    const crateGeo = new THREE.BoxGeometry(1.05, 1.05, 1.05);
    const colors = [0xf97316, 0x38bdf8, 0xfbbf24, 0xa855f7];
    const layout = [
      // Bottom 3x1 + middle 2 + top 1 pyramid
      [-1.12, 0.54, 0], [0, 0.54, 0], [1.12, 0.54, 0],
      [-0.56, 1.62, 0], [0.56, 1.62, 0],
      [0, 2.7, 0]
    ];

    layout.forEach(([dx, dy, dz], idx) => {
      const mat = new THREE.MeshLambertMaterial({ color: colors[idx % colors.length] });
      const mesh = new THREE.Mesh(crateGeo, mat);
      mesh.position.set(cx + dx, dy, cz + dz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);

      crates.push({
        mesh,
        orig: { x: cx + dx, y: dy, z: cz + dz },
        vx: 0, vy: 0, vz: 0,
        rx: 0, ry: 0, rz: 0,
        awake: false
      });
    });
  }

  function buildSkillCoins() {
    const skills = collectResumeSkillsList().slice(0, 12);
    const coinGeo = new THREE.CylinderGeometry(0.62, 0.62, 0.16, 18);
    const coinMat = new THREE.MeshPhongMaterial({
      color: 0xfbbf24,
      emissive: 0xd97706,
      emissiveIntensity: 0.45,
      shininess: 120
    });

    skills.forEach((skill, idx) => {
      const a = (idx / skills.length) * Math.PI * 2 + 0.25;
      const r = idx % 2 === 0 ? 17.4 : 13.0;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;

      const mesh = new THREE.Mesh(coinGeo, coinMat);
      mesh.rotation.z = Math.PI / 2;
      mesh.position.set(x, 1.25, z);
      mesh.castShadow = true;
      scene.add(mesh);

      skillCoins.push({
        skill,
        mesh,
        x,
        z,
        collected: false,
        phase: idx * 0.7
      });
    });
  }

  function buildSceneryAndAtmosphere() {
    // Low-Poly Stylized Pine Trees around the scenic perimeter
    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.35, 1.8, 7);
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x78492a });
    const leafMat1 = new THREE.MeshLambertMaterial({ color: 0x228b49 });
    const leafMat2 = new THREE.MeshLambertMaterial({ color: 0x2ea057 });
    const cone1 = new THREE.ConeGeometry(1.7, 2.6, 7);
    const cone2 = new THREE.ConeGeometry(1.25, 2.1, 7);

    const treeCoords = [
      [-36, 18], [-38, 8], [-24, 34], [-4, 38], [6, 39], [32, 26], [40, 18],
      [41, -18], [32, -32], [18, -36], [0, -37], [-16, -36], [-38, -32], [-41, -16],
      [-28, 22], [24, 24], [-22, -26], [26, -24]
    ];

    treeCoords.forEach(([tx, tz], i) => {
      const tree = new THREE.Group();
      const s = 0.85 + (i % 4) * 0.16;
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 0.9;
      trunk.castShadow = true;
      tree.add(trunk);

      const c1 = new THREE.Mesh(cone1, i % 2 === 0 ? leafMat1 : leafMat2);
      c1.position.y = 2.6;
      c1.castShadow = true;
      tree.add(c1);

      const c2 = new THREE.Mesh(cone2, leafMat2);
      c2.position.y = 4.0;
      c2.castShadow = true;
      tree.add(c2);

      tree.scale.setScalar(s);
      tree.position.set(tx, 0, tz);
      scene.add(tree);
      staticColliders.push({ x: tx, z: tz, r: 0.7 });
    });

    // Glowing Street Lamps along the boulevard
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x334155 });
    const isNight = THEMES[currentThemeIdx].nightMode;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const lx = Math.cos(a) * 14.2;
      const lz = Math.sin(a) * 14.2;

      const lamp = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 4.4, 8), poleMat);
      pole.position.y = 2.2;
      lamp.add(pole);

      const bulbMat = new THREE.MeshPhongMaterial({
        color: 0xfef3c7,
        emissive: 0xfbbf24,
        emissiveIntensity: isNight ? 1.4 : 0.3
      });
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 10), bulbMat);
      bulb.position.y = 4.5;
      lamp.add(bulb);
      lampBulbs.push(bulb);

      if (i % 2 === 0) {
        const pt = new THREE.PointLight(0xfde68a, isNight ? 1.5 : 0.0, 16);
        pt.position.set(lx, 4.3, lz);
        scene.add(pt);
        lampLights.push(pt);
      }

      lamp.position.set(lx, 0, lz);
      scene.add(lamp);
      staticColliders.push({ x: lx, z: lz, r: 0.35 });
    }

    // Fluffy Stylized Low-Poly Clouds
    const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.88 });
    for (let i = 0; i < 10; i++) {
      const cloud = new THREE.Group();
      for (let b = 0; b < 4; b++) {
        const puff = new THREE.Mesh(
          new THREE.DodecahedronGeometry(1.5 + Math.random() * 1.1, 0),
          cloudMat
        );
        puff.position.set((b - 1.5) * 1.4, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 1.1);
        cloud.add(puff);
      }
      cloud.position.set(-45 + Math.random() * 90, 22 + Math.random() * 8, -45 + Math.random() * 90);
      scene.add(cloud);
      worldClouds.push({ mesh: cloud, speed: 0.012 + Math.random() * 0.015 });
    }

    // Night Starfield (visible in Cyber Night theme)
    const starPositions = [];
    for (let i = 0; i < 450; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.45;
      const rad = 110;
      starPositions.push(
        rad * Math.sin(phi) * Math.cos(theta),
        rad * Math.cos(phi) + 8,
        rad * Math.sin(phi) * Math.sin(theta)
      );
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.Float32BufferAttribute(starPositions, 3));
    starField = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ color: 0xe0f2fe, size: 0.85, transparent: true, opacity: 0.9 })
    );
    starField.visible = isNight;
    scene.add(starField);

    // Gentle Floating Ambient Motes
    const motePositions = [];
    for (let i = 0; i < 120; i++) {
      motePositions.push((Math.random() - 0.5) * 80, 1 + Math.random() * 10, (Math.random() - 0.5) * 80);
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute("position", new THREE.Float32BufferAttribute(motePositions, 3));
    ambientMotes = new THREE.Points(
      moteGeo,
      new THREE.PointsMaterial({ color: 0xfef08a, size: 0.22, transparent: true, opacity: 0.55 })
    );
    scene.add(ambientMotes);
  }

  // ---------------------------------------------------------------------------
  // PLAYABLE 3D SPORTS ROVER / CYBER-BUGGY MODEL
  // ---------------------------------------------------------------------------
  function buildSportsRover(accentInt) {
    const group = new THREE.Group();
    const chassis = new THREE.Group();
    group.add(chassis);

    const bodyMat = new THREE.MeshPhongMaterial({ color: accentInt, shininess: 95 });
    const darkMat = new THREE.MeshLambertMaterial({ color: 0x1e293b });
    const glassMat = new THREE.MeshPhongMaterial({ color: 0x0f172a, shininess: 140, specular: 0x93c5fd });
    const chromeMat = new THREE.MeshPhongMaterial({ color: 0xe2e8f0, shininess: 120 });

    // Lower bumper/frame
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.42, 3.15), darkMat);
    base.position.y = 0.56;
    base.castShadow = true;
    chassis.add(base);

    // Sculpted colored main body
    const mainBody = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.48, 2.95), bodyMat);
    mainBody.position.set(0, 0.88, -0.05);
    mainBody.castShadow = true;
    chassis.add(mainBody);

    // Cabin / Tinted Cockpit
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.56, 1.42), glassMat);
    cabin.position.set(0, 1.32, -0.15);
    cabin.castShadow = true;
    chassis.add(cabin);

    // Roof rack + Plasma Turret Mount
    const turretBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.16, 12), chromeMat);
    turretBase.position.set(0, 1.66, -0.15);
    chassis.add(turretBase);

    const turretOrb = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    turretOrb.position.set(0, 1.78, -0.15);
    chassis.add(turretOrb);

    // Rear Sport Spoiler
    const spoilerWing = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.1, 0.34), darkMat);
    spoilerWing.position.set(0, 1.46, -1.36);
    spoilerWing.castShadow = true;
    chassis.add(spoilerWing);
    [-0.62, 0.62].forEach(sx => {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.38, 0.14), darkMat);
      strut.position.set(sx, 1.24, -1.34);
      chassis.add(strut);
    });

    // Wobbling RC Antenna
    const antenna = new THREE.Group();
    antenna.position.set(-0.6, 1.6, -0.75);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.9, 6), chromeMat);
    rod.position.y = 0.45;
    antenna.add(rod);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
    tip.position.y = 0.92;
    antenna.add(tip);
    chassis.add(antenna);
    rover.antenna = antenna;

    // LED Headlights (Front is +Z in local rover space)
    const headMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });
    [-0.56, 0.56].forEach(hx => {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.1), headMat);
      hl.position.set(hx, 0.85, 1.47);
      chassis.add(hl);
    });
    const headLight = new THREE.PointLight(0xfef9c3, THEMES[currentThemeIdx].nightMode ? 2.4 : 0.2, 22);
    headLight.position.set(0, 1.1, 2.6);
    chassis.add(headLight);
    roverHeadlights.push(headLight);

    // Tail / Brake Lights (Rear is -Z)
    [-0.56, 0.56].forEach(tx => {
      const tailMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.15, 0.1), tailMat);
      tl.position.set(tx, 0.88, -1.52);
      chassis.add(tl);
      rover.brakeLights.push(tl);
    });

    // Twin Nitro Exhaust Thruster Cones
    const flameMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 });
    [-0.38, 0.38].forEach(ex => {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.28, 8), chromeMat);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(ex, 0.52, -1.62);
      chassis.add(pipe);

      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.85, 8), flameMat);
      flame.rotation.x = -Math.PI / 2;
      flame.position.set(ex, 0.52, -2.05);
      flame.visible = false;
      chassis.add(flame);
      rover.flameMeshes.push(flame);
    });

    // 4 Independent Wheels with Steering Front Pivots & Alloy Rims
    const tireGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.34, 16);
    tireGeo.rotateZ(Math.PI / 2);
    const tireMat = new THREE.MeshLambertMaterial({ color: 0x111827 });
    const rimGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.36, 8);
    rimGeo.rotateZ(Math.PI / 2);

    const wheelCoords = [
      { x: -0.92, y: 0.42, z: 0.96, front: true },
      { x: 0.92,  y: 0.42, z: 0.96, front: true },
      { x: -0.92, y: 0.42, z: -0.96, front: false },
      { x: 0.92,  y: 0.42, z: -0.96, front: false }
    ];

    wheelCoords.forEach(wc => {
      const pivot = new THREE.Group();
      pivot.position.set(wc.x, wc.y, wc.z);

      const wheelGroup = new THREE.Group();
      const tire = new THREE.Mesh(tireGeo, tireMat);
      tire.castShadow = true;
      wheelGroup.add(tire);
      const rim = new THREE.Mesh(rimGeo, chromeMat);
      wheelGroup.add(rim);

      pivot.add(wheelGroup);
      group.add(pivot);

      rover.wheels.push(wheelGroup);
      if (wc.front) rover.frontWheelPivots.push(pivot);
    });

    group.position.set(rover.x, rover.y, rover.z);
    group.rotation.y = rover.yaw;
    scene.add(group);

    rover.group = group;
    rover.chassis = chassis;
  }

  // ---------------------------------------------------------------------------
  // HUD & QUICK-TELEPORT NAVIGATION
  // ---------------------------------------------------------------------------
  function buildHUDAndNavigation() {
    const p = window.resumeData?.personal || {};
    const nameStr = (p.name || "Portfolio").trim();
    const nameEl = document.getElementById("g3d-player-name");
    const avatarEl = document.getElementById("g3d-avatar-dot");
    if (nameEl) nameEl.textContent = nameStr;
    if (avatarEl) avatarEl.textContent = nameStr.charAt(0).toUpperCase() || "P";

    const nav = document.getElementById("g3d-nav-dock");
    if (nav) {
      nav.innerHTML = "";

      // Resume section teleport pills
      zones.forEach(z => {
        const btn = document.createElement("button");
        btn.className = "g3d-nav-pill";
        btn.dataset.zoneId = z.id;
        btn.innerHTML = `<i class="fa-solid ${z.icon}"></i> ${escText(z.name)}`;
        btn.addEventListener("click", () => teleportToZone(z));
        nav.appendChild(btn);
      });

      // Divider
      const div = document.createElement("div");
      div.className = "g3d-nav-divider";
      nav.appendChild(div);

      // Playable Mini-game teleport pills
      const miniLocations = [
        { key: "soccer",  label: "Soccer",  icon: "fa-futbol",       x: 32,  z: 7.5, yaw: Math.PI },
        { key: "bowling", label: "Bowling", icon: "fa-bowling-ball", x: -30, z: 2,   yaw: Math.PI },
        { key: "stunt",   label: "Stunt",   icon: "fa-rocket",       x: -14, z: 12,  yaw: 0 },
        { key: "range",   label: "Blaster", icon: "fa-crosshairs",   x: 16,  z: 19,  yaw: 0 }
      ];

      miniLocations.forEach(ml => {
        const btn = document.createElement("button");
        btn.className = "g3d-nav-pill minigame-pill";
        btn.innerHTML = `<i class="fa-solid ${ml.icon}"></i> ${ml.label}`;
        btn.addEventListener("click", () => {
          ensureAudio();
          teleportRover(ml.x, ml.z, ml.yaw);
          document.getElementById("hud-details")?.classList.remove("active");
          showTicker(`Teleported to ${ml.label} Arena!`);
        });
        nav.appendChild(btn);
      });
    }

    updateStatsHUD();
    renderAchievementsList();
  }

  function teleportRover(x, z, yaw) {
    rover.x = x;
    rover.y = 0.6;
    rover.z = z;
    rover.vx = rover.vy = rover.vz = rover.speed = 0;
    rover.yaw = yaw;
    rover.isGrounded = false;
    camOrbit.yaw = yaw - Math.PI;
    spawnBurst(new THREE.Vector3(x, 1.0, z), 0x38bdf8, 12);
    sfxJump();
  }

  function teleportToZone(zone) {
    ensureAudio();
    drawerManuallyClosedZone = null;
    teleportRover(zone.spawnX, zone.spawnZ, zone.spawnYaw);
    markZoneVisited(zone);
    openSectionDrawer(zone.id);
  }

  function updateStatsHUD() {
    const xpEl = document.getElementById("g3d-stat-xp");
    const secEl = document.getElementById("g3d-stat-sections");
    const coinEl = document.getElementById("g3d-stat-coins");
    if (xpEl) xpEl.innerHTML = `<i class="fa-solid fa-bolt"></i> ${xp} XP`;
    if (secEl) secEl.innerHTML = `<i class="fa-solid fa-compass"></i> ${visitedSections.size}/${zones.length}`;
    if (coinEl) coinEl.innerHTML = `<i class="fa-solid fa-coins"></i> ${collectedCoins}/${skillCoins.length}`;
  }

  function addXP(amount) {
    xp += amount;
    updateStatsHUD();
  }

  function unlockAchievement(id) {
    const ach = ACHIEVEMENTS.find(a => a.id === id);
    if (!ach || ach.unlocked) return;
    ach.unlocked = true;
    addXP(150);
    sfxFanfare();
    showToast(ach.icon, `Achievement Unlocked: ${ach.name}`, `${ach.desc} (+150 XP)`);
    renderAchievementsList();
  }

  function renderAchievementsList() {
    const list = document.getElementById("g3d-ach-list");
    const countEl = document.getElementById("g3d-ach-count");
    if (!list) return;
    const unlockedCount = ACHIEVEMENTS.filter(a => a.unlocked).length;
    if (countEl) countEl.textContent = `${unlockedCount}/${ACHIEVEMENTS.length}`;
    list.innerHTML = ACHIEVEMENTS.map(a => `
      <div class="g3d-ach-item ${a.unlocked ? "unlocked" : ""}">
        <span class="g3d-ach-icon">${a.icon}</span>
        <div>
          <div class="g3d-ach-name">${escText(a.name)}</div>
          <div class="g3d-ach-desc">${escText(a.desc)}</div>
        </div>
      </div>
    `).join("");
  }

  function showToast(emoji, title, sub, extraClass = "") {
    const stack = document.getElementById("g3d-toast-stack");
    if (!stack) return;
    const el = document.createElement("div");
    el.className = `g3d-toast ${extraClass}`;
    el.innerHTML = `
      <span class="g3d-toast-emoji">${emoji}</span>
      <div>
        <div class="g3d-toast-title">${escText(title)}</div>
        <div class="g3d-toast-sub">${escText(sub)}</div>
      </div>
    `;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateX(-16px)";
      el.style.transition = "all 0.25s ease";
      setTimeout(() => el.remove(), 260);
    }, 3400);
  }

  function showCelebration(text) {
    const el = document.getElementById("strike-overlay");
    if (!el) return;
    el.textContent = text;
    el.classList.add("show");
    setTimeout(() => el.classList.remove("show"), 1900);
  }

  let tickerTimeout = null;
  function showTicker(text) {
    const el = document.getElementById("ticker-text");
    const pill = document.getElementById("g3d-ticker");
    if (el) el.textContent = text;
    if (pill) {
      pill.style.opacity = "1";
      if (tickerTimeout) clearTimeout(tickerTimeout);
      tickerTimeout = setTimeout(() => {
        if (pill) pill.style.opacity = "0";
      }, 4500);
    }
  }

  function updateMinigameBar(key, title, sub, scoreText) {
    const bar = document.getElementById("g3d-minigame-bar");
    if (!bar) return;
    if (!key) {
      activeMinigameKey = null;
      bar.classList.remove("active");
      return;
    }
    activeMinigameKey = key;
    const iconMap = {
      bowling: "fa-bowling-ball",
      soccer: "fa-futbol",
      stunt: "fa-rocket",
      range: "fa-crosshairs"
    };
    document.getElementById("g3d-mg-icon").innerHTML = `<i class="fa-solid ${iconMap[key] || "fa-gamepad"}"></i>`;
    document.getElementById("g3d-mg-title").textContent = title;
    document.getElementById("g3d-mg-sub").textContent = sub;
    document.getElementById("g3d-mg-score").textContent = scoreText;
    bar.classList.add("active");
  }

  // ---------------------------------------------------------------------------
  // PORTFOLIO INSPECTOR DRAWER (Fixes all old undefined bugs + Full Markdown!)
  // ---------------------------------------------------------------------------
  function openSectionDrawer(secId) {
    const drawer = document.getElementById("hud-details");
    const badgeEl = document.getElementById("g3d-drawer-badge");
    const titleEl = document.getElementById("hud-title");
    const bodyEl = document.getElementById("hud-content");
    if (!drawer || !titleEl || !bodyEl) return;

    // Highlight active nav pill
    document.querySelectorAll(".g3d-nav-pill[data-zone-id]").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.zoneId === secId);
    });

    let html = "";

    if (secId === "personal") {
      const p = window.resumeData?.personal || {};
      if (badgeEl) badgeEl.textContent = "CANDIDATE PROFILE";
      titleEl.textContent = p.name || "Portfolio Profile";

      const links = [];
      if (p.email) {
        links.push(`<a class="g3d-contact-btn" href="mailto:${escText(p.email)}"><i class="fa-solid fa-envelope"></i> ${escText(p.email)}</a>`);
      }
      if (p.phone) {
        links.push(`<div class="g3d-contact-btn"><i class="fa-solid fa-phone"></i> ${escText(p.phone)}</div>`);
      }
      if (p.location) {
        links.push(`<div class="g3d-contact-btn"><i class="fa-solid fa-location-dot"></i> ${escText(p.location)}</div>`);
      }
      if (p.linkedin && (p.linkedin.username || p.linkedin.url)) {
        const href = p.linkedin.url || `https://${p.linkedin.username}`;
        links.push(`<a class="g3d-contact-btn" href="${escText(href)}" target="_blank" rel="noopener noreferrer"><i class="fa-brands fa-linkedin"></i> ${escText(p.linkedin.username || p.linkedin.url)}</a>`);
      }
      if (p.github && (p.github.username || p.github.url)) {
        const href = p.github.url || `https://${p.github.username}`;
        links.push(`<a class="g3d-contact-btn" href="${escText(href)}" target="_blank" rel="noopener noreferrer"><i class="fa-brands fa-github"></i> ${escText(p.github.username || p.github.url)}</a>`);
      }
      if (p.leetcode && (p.leetcode.username || p.leetcode.url)) {
        const href = p.leetcode.url || `https://${p.leetcode.username}`;
        links.push(`<a class="g3d-contact-btn" href="${escText(href)}" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-code"></i> ${escText(p.leetcode.username || p.leetcode.url)}</a>`);
      }
      if (p.hackerrank && (p.hackerrank.username || p.hackerrank.url)) {
        const href = p.hackerrank.url || `https://${p.hackerrank.username}`;
        links.push(`<a class="g3d-contact-btn" href="${escText(href)}" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-square-poll-vertical"></i> ${escText(p.hackerrank.username || p.hackerrank.url)}</a>`);
      }

      html = `
        <div class="g3d-card">
          <h4>${escText(getResumeRoleTagline())}</h4>
          <div class="g3d-contact-links">${links.join("")}</div>
          ${p.email ? `<button class="g3d-contact-btn" id="btn-g3d-copy-email" style="margin-top:10px;width:100%;justify-content:center;background:rgba(99,102,241,0.22);border-color:rgba(129,140,248,0.45);"><i class="fa-solid fa-copy"></i> Copy Email Address</button>` : ""}
        </div>
      `;
    } else {
      const sec = (window.resumeData?.sections || []).find(s => s.id === secId);
      if (!sec) return;
      if (badgeEl) badgeEl.textContent = sec.type === "tags" ? "SKILLS & TECH" : "PORTFOLIO SECTION";
      titleEl.textContent = sec.name;

      if (sec.type === "tags") {
        (sec.categories || []).forEach(cat => {
          const label = cat.label || cat.name || "Skills";
          const tags = cat.tags || [];
          if (tags.length === 0) return;
          html += `
            <div class="g3d-card">
              <h4>${safeParseMarkdown(label)}</h4>
              <div class="g3d-skill-chips">
                ${tags.map(t => `<span class="g3d-skill-chip">${safeParseMarkdown(t)}</span>`).join("")}
              </div>
            </div>
          `;
        });
      } else {
        const isPara = sec.style?.displayMode === "paragraph";
        (sec.items || []).forEach(item => {
          const highlights = (item.highlights || []).filter(h => h && h.trim());
          const hasHeader = item.title || item.duration;
          const hasSub = item.subtitle || item.location;

          let bodyPart = "";
          if (highlights.length > 0) {
            if (isPara) {
              bodyPart = highlights.map(h => `<p class="g3d-card-para">${safeParseMarkdown(h)}</p>`).join("");
            } else {
              bodyPart = `<ul class="g3d-card-bullets">${highlights.map(h => `<li>${safeParseMarkdown(h)}</li>`).join("")}</ul>`;
            }
          }

          html += `
            <div class="g3d-card">
              ${hasHeader ? `
                <div class="g3d-card-top">
                  <h4>${safeParseMarkdown(item.title || "")}</h4>
                  ${item.duration ? `<span class="g3d-card-date">${safeParseMarkdown(item.duration)}</span>` : ""}
                </div>
              ` : ""}
              ${hasSub ? `
                <div class="g3d-card-sub">
                  <span>${safeParseMarkdown(item.subtitle || "")}</span>
                  <span>${safeParseMarkdown(item.location || "")}</span>
                </div>
              ` : ""}
              ${bodyPart}
            </div>
          `;
        });
      }
    }

    bodyEl.innerHTML = html;
    drawer.classList.add("active");

    const copyBtn = document.getElementById("btn-g3d-copy-email");
    if (copyBtn && window.resumeData?.personal?.email) {
      copyBtn.addEventListener("click", () => {
        navigator.clipboard?.writeText(window.resumeData.personal.email).catch(() => {});
        copyBtn.innerHTML = '<i class="fa-solid fa-check"></i> Copied to Clipboard!';
        setTimeout(() => {
          copyBtn.innerHTML = '<i class="fa-solid fa-copy"></i> Copy Email Address';
        }, 1800);
      });
    }
  }

  function markZoneVisited(zone) {
    if (visitedSections.has(zone.id)) return;
    visitedSections.add(zone.id);
    addXP(100);
    sfxCoin();

    // Turn pad ring emerald green to celebrate discovery
    if (zone.padRing && zone.padRing.material) {
      zone.padRing.material.color.setHex(0x34d399);
    }
    if (zone.padFill && zone.padFill.material) {
      zone.padFill.material.color.setHex(0x34d399);
    }

    const navBtn = document.querySelector(`.g3d-nav-pill[data-zone-id="${zone.id}"]`);
    if (navBtn) navBtn.classList.add("visited");

    updateStatsHUD();
    showToast("📍", `Discovered: ${zone.name}`, "+100 XP", "coin-toast");

    if (visitedSections.size >= 1) unlockAchievement("first_contact");
    if (visitedSections.size >= zones.length) unlockAchievement("full_sweep");
  }

  // ---------------------------------------------------------------------------
  // SPECIAL ACTIONS: JUMP, SHOCKWAVE HONK, PLASMA BLASTER, PARTICLES
  // ---------------------------------------------------------------------------
  function triggerJump() {
    ensureAudio();
    if (!rover.isGrounded) return;
    rover.vy = rover.jumpVel;
    rover.isGrounded = false;
    sfxJump();
    spawnBurst(new THREE.Vector3(rover.x, rover.y + 0.3, rover.z), 0xfbbf24, 8);
  }

  function triggerShockwaveHonk() {
    ensureAudio();
    if (rover.hornCooldown > 0) return;
    rover.hornCooldown = 28;
    sfxHorn();
    cameraShake = Math.max(cameraShake, 0.16);

    // Visual expanding ring
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1.35, 32),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(rover.x, rover.y + 0.35, rover.z);
    scene.add(ring);
    shockwaves.push({ mesh: ring, scale: 1, life: 26, maxLife: 26 });

    // Knock nearby physics crates, soccer ball, bowling ball & pins outward!
    const blastRadius = 8.5;
    crates.forEach(c => {
      const dx = c.mesh.position.x - rover.x;
      const dz = c.mesh.position.z - rover.z;
      const d = Math.hypot(dx, dz);
      if (d < blastRadius && d > 0.01) {
        const f = (1 - d / blastRadius) * 0.45;
        c.vx += (dx / d) * f;
        c.vz += (dz / d) * f;
        c.vy += 0.22 + f * 0.3;
        c.rx = (Math.random() - 0.5) * 0.25;
        c.rz = (Math.random() - 0.5) * 0.25;
        c.awake = true;
      }
    });

    if (soccer.ball) {
      const dx = soccer.ball.position.x - rover.x;
      const dz = soccer.ball.position.z - rover.z;
      const d = Math.hypot(dx, dz);
      if (d < blastRadius && d > 0.01) {
        const f = (1 - d / blastRadius) * 0.65;
        soccer.ballVel.x += (dx / d) * f;
        soccer.ballVel.z += (dz / d) * f;
        soccer.ballVel.y += 0.24;
      }
    }

    if (bowling.ball) {
      const dx = bowling.ball.position.x - rover.x;
      const dz = bowling.ball.position.z - rover.z;
      const d = Math.hypot(dx, dz);
      if (d < blastRadius && d > 0.01) {
        const f = (1 - d / blastRadius) * 0.6;
        bowling.ballVel.x += (dx / d) * f;
        bowling.ballVel.z += (dz / d) * f;
      }
    }
  }

  function firePlasmaOrb() {
    ensureAudio();
    if (!isGameActive || rover.blastCooldown > 0) return;
    rover.blastCooldown = 10;
    sfxBlast();

    // Shoot in camera forward look direction (aimed slightly forward from rover turret)
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    dir.y = Math.max(-0.18, Math.min(0.32, dir.y + 0.08));
    dir.normalize();

    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    orb.position.set(rover.x, rover.y + 1.85, rover.z);
    scene.add(orb);

    projectiles.push({
      mesh: orb,
      vx: dir.x * 0.95,
      vy: dir.y * 0.95 + 0.04,
      vz: dir.z * 0.95,
      life: 110
    });
  }

  function spawnBurst(pos, colorHexInt, count = 14) {
    const palette = Array.isArray(colorHexInt) ? colorHexInt : [colorHexInt, 0xffffff, 0xfbbf24];
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: palette[i % palette.length],
        transparent: true,
        opacity: 1
      });
      const mesh = new THREE.Mesh(sharedParticleGeo, mat);
      mesh.position.copy(pos);
      scene.add(mesh);
      particles.push({
        mesh,
        vx: (Math.random() - 0.5) * 0.34,
        vy: 0.1 + Math.random() * 0.28,
        vz: (Math.random() - 0.5) * 0.34,
        life: 32 + Math.floor(Math.random() * 20),
        maxLife: 52
      });
    }
  }

  function spawnConfetti(pos, count = 36) {
    spawnBurst(pos, [0xfbbf24, 0xf43f5e, 0x38bdf8, 0x34d399, 0xa855f7], count);
  }

  // ---------------------------------------------------------------------------
  // MAIN GAME LOOP & PHYSICS UPDATES
  // ---------------------------------------------------------------------------
  function animate(now) {
    if (!isGameActive) return;
    animationFrameId = requestAnimationFrame(animate);

    const dt = Math.min(2.2, Math.max(0.4, ((now - lastTime) || 16.6) / 16.667));
    lastTime = now;
    const time = now * 0.001;

    updateRoverPhysics(dt, time);
    updateWorldAnimations(time);
    updateSkillCoins(time);
    updateProjectiles(dt);
    updateCrates(dt);
    updateBowling(dt);
    updateSoccer(dt);
    updateStuntRamp(time);
    updateTargets(time);
    updateZoneProximity();
    updateParticlesAndShockwaves(dt);
    updateCamera(dt);
    updateDashboardHUD();
    renderRadarMinimap();

    renderer.render(scene, camera);
  }

  function getRampHeightAt(x, z) {
    const halfW = stunt.rampWidth / 2 + 0.5;
    if (
      Math.abs(x - stunt.rampX) <= halfW &&
      z >= stunt.rampZ &&
      z <= stunt.rampZ + stunt.rampLength
    ) {
      const progress = (z - stunt.rampZ) / stunt.rampLength;
      return progress * stunt.rampHeight + 0.18;
    }
    return 0;
  }

  function updateRoverPhysics(dt, time) {
    if (!rover.group) return;

    if (rover.hornCooldown > 0) rover.hornCooldown -= dt;
    if (rover.blastCooldown > 0) rover.blastCooldown -= dt;

    const isBoosting = keys.shift && (keys.w || Math.abs(rover.speed) > 0.08) && rover.nitro > 2;
    const maxSpd = isBoosting ? rover.nitroSpeed : rover.maxSpeed;

    // Acceleration / Braking
    if (keys.w) {
      rover.speed += (isBoosting ? rover.accel * 1.7 : rover.accel) * dt;
    } else if (keys.s) {
      rover.speed -= rover.accel * 1.25 * dt;
    } else {
      rover.speed *= Math.pow(rover.friction, dt);
      if (Math.abs(rover.speed) < 0.003) rover.speed = 0;
    }

    rover.speed = Math.max(-rover.maxSpeed * 0.65, Math.min(maxSpd, rover.speed));

    // Nitro consumption & regeneration + flame visuals
    if (isBoosting) {
      rover.nitro = Math.max(0, rover.nitro - 0.85 * dt);
      if (rover.speed > rover.nitroSpeed * 0.9) unlockAchievement("speed_demon");
      if (Math.random() < 0.55) {
        const backX = rover.x - Math.sin(rover.yaw) * 1.85;
        const backZ = rover.z - Math.cos(rover.yaw) * 1.85;
        spawnBurst(new THREE.Vector3(backX, rover.y + 0.45, backZ), [0x38bdf8, 0xf97316], 1);
      }
    } else {
      rover.nitro = Math.min(100, rover.nitro + 0.35 * dt);
    }

    rover.flameMeshes.forEach(fm => {
      fm.visible = isBoosting;
      if (isBoosting) fm.scale.y = 0.8 + Math.random() * 0.65;
    });

    // Brake light glow
    rover.brakeLights.forEach(bl => {
      bl.material.color.setHex(keys.s ? 0xff4444 : 0x991b1b);
    });

    // Steering (speed-sensitive & reversed cleanly when backing up)
    const targetSteer = (keys.a ? 1 : 0) - (keys.d ? 1 : 0);
    rover.steerAngle += (targetSteer * 0.55 - rover.steerAngle) * 0.22 * dt;

    if (Math.abs(rover.speed) > 0.006) {
      const dirSign = rover.speed >= 0 ? 1 : -1;
      const turnRate = 0.055 * Math.min(1, Math.abs(rover.speed) / 0.14);
      rover.yaw += targetSteer * turnRate * dirSign * dt;
    }

    // Horizontal velocity
    const prevGroundY = getRampHeightAt(rover.x, rover.z);
    rover.vx = Math.sin(rover.yaw) * rover.speed;
    rover.vz = Math.cos(rover.yaw) * rover.speed;

    let nextX = rover.x + rover.vx * dt;
    let nextZ = rover.z + rover.vz * dt;

    // World bounds soft bounce
    if (nextX < -WORLD_LIMIT) { nextX = -WORLD_LIMIT; rover.speed *= -0.35; }
    if (nextX > WORLD_LIMIT)  { nextX = WORLD_LIMIT;  rover.speed *= -0.35; }
    if (nextZ < -WORLD_LIMIT) { nextZ = -WORLD_LIMIT; rover.speed *= -0.35; }
    if (nextZ > WORLD_LIMIT)  { nextZ = WORLD_LIMIT;  rover.speed *= -0.35; }

    // Solid landmark/tree cylindrical collision
    for (let i = 0; i < staticColliders.length; i++) {
      const c = staticColliders[i];
      const dx = nextX - c.x;
      const dz = nextZ - c.z;
      const dist = Math.hypot(dx, dz);
      const minD = c.r + 1.1;
      if (dist < minD && dist > 0.001) {
        nextX = c.x + (dx / dist) * minD;
        nextZ = c.z + (dz / dist) * minD;
        rover.speed *= 0.4;
      }
    }

    // Stunt ramp launch physics!
    const nextRampY = getRampHeightAt(nextX, nextZ);
    // Detect cresting off the top lip of the ramp at speed -> LAUNCH upward!
    if (prevGroundY > stunt.rampHeight * 0.72 && nextRampY === 0 && rover.isGrounded && rover.speed > 0.2) {
      rover.vy = Math.min(0.46, rover.speed * 0.78);
      rover.isGrounded = false;
      sfxJump();
      cameraShake = Math.max(cameraShake, 0.14);
    }

    // Vertical gravity & landing
    if (!rover.isGrounded) {
      rover.vy -= 0.0135 * dt;
    }
    let nextY = rover.y + rover.vy * dt;
    const floorY = nextRampY;

    if (nextY <= floorY) {
      if (!rover.isGrounded && rover.vy < -0.15) {
        // Landing dust puff + subtle suspension bounce
        spawnBurst(new THREE.Vector3(nextX, floorY + 0.15, nextZ), 0xe2e8f0, 6);
        rover.pitchTilt = -0.1;
      }
      nextY = floorY;
      rover.vy = 0;
      rover.isGrounded = true;
    } else if (nextY > floorY + 0.08) {
      rover.isGrounded = false;
    }

    rover.x = nextX;
    rover.y = nextY;
    rover.z = nextZ;

    // Suspension pitch/roll & ramp slope visual alignment
    const rampPitch = (nextRampY > 0 && rover.isGrounded)
      ? -Math.atan2(stunt.rampHeight, stunt.rampLength) * Math.cos(rover.yaw)
      : 0;
    const accelPitch = (keys.w ? -0.055 : (keys.s ? 0.055 : 0)) + (isBoosting ? -0.04 : 0);
    const airPitch = !rover.isGrounded ? -rover.vy * 0.45 : 0;
    rover.pitchTilt += ((rampPitch + accelPitch + airPitch) - rover.pitchTilt) * 0.18 * dt;

    const targetRoll = -targetSteer * Math.min(1, Math.abs(rover.speed) / 0.25) * 0.11;
    rover.rollTilt += (targetRoll - rover.rollTilt) * 0.18 * dt;

    rover.group.position.set(rover.x, rover.y, rover.z);
    rover.group.rotation.y = rover.yaw;
    rover.chassis.rotation.x = rover.pitchTilt;
    rover.chassis.rotation.z = rover.rollTilt;

    // Spin wheels & steer front wheels
    rover.wheelSpin += (rover.speed / 0.42) * dt;
    rover.wheels.forEach(w => { w.rotation.x = rover.wheelSpin; });
    rover.frontWheelPivots.forEach(p => { p.rotation.y = rover.steerAngle; });

    // Wobble RC antenna
    if (rover.antenna) {
      rover.antenna.rotation.x = -rover.speed * 1.1 + Math.sin(time * 9) * 0.06;
      rover.antenna.rotation.z = targetSteer * 0.25;
    }
  }

  function updateWorldAnimations(time) {
    animObjects.forEach(obj => {
      if (obj.spinY) obj.mesh.rotation.y += obj.spinY;
      if (obj.spinX) obj.mesh.rotation.x += obj.spinX;
      if (obj.bobAmp) obj.mesh.position.y = obj.baseY + Math.sin(time * obj.bobSpeed) * obj.bobAmp;
    });

    worldClouds.forEach(c => {
      c.mesh.position.x += c.speed;
      if (c.mesh.position.x > 55) c.mesh.position.x = -55;
    });

    if (ambientMotes) {
      ambientMotes.rotation.y = time * 0.02;
    }
  }

  function updateSkillCoins(time) {
    skillCoins.forEach(c => {
      if (c.collected) return;
      c.mesh.rotation.y = time * 2.4 + c.phase;
      c.mesh.position.y = 1.2 + Math.sin(time * 3.0 + c.phase) * 0.22;

      const d = Math.hypot(c.x - rover.x, c.z - rover.z);
      if (d < 2.0 && rover.y < 3.0) {
        c.collected = true;
        c.mesh.visible = false;
        collectedCoins++;
        addXP(50);
        sfxCoin();
        spawnBurst(new THREE.Vector3(c.x, 1.3, c.z), [0xfbbf24, 0xfef08a, 0x38bdf8], 14);
        showToast("🪙", `Skill Collected: ${c.skill}`, "+50 XP", "coin-toast");

        if (collectedCoins === skillCoins.length) {
          showCelebration("ALL SKILLS COLLECTED!");
          sfxFanfare();
          spawnConfetti(new THREE.Vector3(rover.x, rover.y + 3, rover.z), 48);
        }
      }
    });
  }

  function updateProjectiles(dt) {
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i];
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.vy -= 0.006 * dt;
      p.life -= dt;

      let hit = false;

      // 1. Check Arcade Targets
      for (let t = 0; t < range.targets.length; t++) {
        const tgt = range.targets[t];
        const dist = p.mesh.position.distanceTo(tgt.mesh.position);
        if (dist < 1.35) {
          hit = true;
          tgt.spinVel = 0.45;
          range.hits++;
          range.combo++;
          range.comboTimer = 240;
          const pts = tgt.points * Math.min(5, range.combo);
          range.score += pts;
          addXP(pts);
          sfxHit(range.combo);
          spawnBurst(tgt.mesh.position, [0x38bdf8, 0xfbbf24, 0xf43f5e], 18);
          showTicker(`🎯 TARGET HIT! +${pts} XP (${range.combo}x COMBO)`);
          if (range.combo >= 3) {
            showCelebration(`${range.combo}x COMBO!`);
            unlockAchievement("sharpshooter");
          }
          break;
        }
      }

      // 2. Check Crates
      if (!hit) {
        for (let c = 0; c < crates.length; c++) {
          const cr = crates[c];
          if (p.mesh.position.distanceTo(cr.mesh.position) < 1.05) {
            hit = true;
            cr.vx += p.vx * 0.45;
            cr.vy += 0.25;
            cr.vz += p.vz * 0.45;
            cr.rx = (Math.random() - 0.5) * 0.28;
            cr.rz = (Math.random() - 0.5) * 0.28;
            cr.awake = true;
            sfxImpact();
            spawnBurst(cr.mesh.position, 0xf97316, 10);
            break;
          }
        }
      }

      // 3. Check Bowling Ball & Soccer Ball
      if (!hit && bowling.ball && p.mesh.position.distanceTo(bowling.ball.position) < bowling.ballRadius + 0.5) {
        hit = true;
        bowling.ballVel.x += p.vx * 0.4;
        bowling.ballVel.z += p.vz * 0.55;
        sfxImpact();
        spawnBurst(bowling.ball.position, 0xf43f5e, 10);
      }
      if (!hit && soccer.ball && p.mesh.position.distanceTo(soccer.ball.position) < soccer.ballRadius + 0.5) {
        hit = true;
        soccer.ballVel.x += p.vx * 0.45;
        soccer.ballVel.y += 0.16;
        soccer.ballVel.z += p.vz * 0.45;
        sfxImpact();
        spawnBurst(soccer.ball.position, 0x22c55e, 10);
      }

      if (hit || p.life <= 0 || p.mesh.position.y < 0.15) {
        scene.remove(p.mesh);
        p.mesh.geometry.dispose();
        p.mesh.material.dispose();
        projectiles.splice(i, 1);
      }
    }

    if (range.comboTimer > 0) {
      range.comboTimer -= dt;
      if (range.comboTimer <= 0) range.combo = 0;
    }
  }

  function updateCrates(dt) {
    crates.forEach(c => {
      // Rover collision with crate
      const dx = c.mesh.position.x - rover.x;
      const dz = c.mesh.position.z - rover.z;
      const dy = Math.abs(c.mesh.position.y - (rover.y + 0.8));
      const dist = Math.hypot(dx, dz);
      if (dist < 1.8 && dy < 1.3 && Math.abs(rover.speed) > 0.04) {
        const push = Math.max(0.22, Math.abs(rover.speed) * 1.15);
        const nx = dist > 0.01 ? dx / dist : Math.sin(rover.yaw);
        const nz = dist > 0.01 ? dz / dist : Math.cos(rover.yaw);
        c.vx = nx * push + rover.vx * 0.4;
        c.vz = nz * push + rover.vz * 0.4;
        c.vy = 0.14 + Math.random() * 0.14;
        c.rx = (Math.random() - 0.5) * 0.24;
        c.rz = (Math.random() - 0.5) * 0.24;
        c.awake = true;
        sfxImpact();
        spawnBurst(c.mesh.position, 0xfbbf24, 5);
      }

      if (c.awake) {
        c.mesh.position.x += c.vx * dt;
        c.mesh.position.y += c.vy * dt;
        c.mesh.position.z += c.vz * dt;
        c.mesh.rotation.x += c.rx * dt;
        c.mesh.rotation.z += c.rz * dt;
        c.vy -= 0.014 * dt;

        if (c.mesh.position.y < 0.54) {
          c.mesh.position.y = 0.54;
          c.vy *= -0.35;
          c.vx *= 0.86;
          c.vz *= 0.86;
          c.rx *= 0.8;
          c.rz *= 0.8;
          if (Math.abs(c.vx) + Math.abs(c.vz) + Math.abs(c.vy) < 0.012) {
            c.vx = c.vy = c.vz = c.rx = c.rz = 0;
            c.awake = false;
          }
        }
      }
    });
  }

  function updateBowling(dt) {
    const ball = bowling.ball;
    if (!ball) return;

    // Rover ramming the bowling ball
    const dx = ball.position.x - rover.x;
    const dz = ball.position.z - rover.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1.9 && rover.y < 1.5) {
      const push = Math.max(0.32, Math.abs(rover.speed) * 1.45);
      const nx = dist > 0.01 ? dx / dist : 0;
      const nz = dist > 0.01 ? dz / dist : -1;
      bowling.ballVel.x = nx * push * 0.55;
      bowling.ballVel.z = Math.min(-0.28, nz * push);
      sfxImpact();
    }

    // Ball motion
    if (Math.hypot(bowling.ballVel.x, bowling.ballVel.z) > 0.005) {
      ball.position.x += bowling.ballVel.x * dt;
      ball.position.z += bowling.ballVel.z * dt;
      ball.rotation.x += (bowling.ballVel.z / bowling.ballRadius) * dt;
      ball.rotation.z -= (bowling.ballVel.x / bowling.ballRadius) * dt;

      // Lane rails bounce
      const relX = ball.position.x - bowling.laneX;
      if (Math.abs(relX) > 2.65) {
        ball.position.x = bowling.laneX + Math.sign(relX) * 2.65;
        bowling.ballVel.x *= -0.5;
      }
      bowling.ballVel.x *= Math.pow(0.985, dt);
      bowling.ballVel.z *= Math.pow(0.992, dt);

      // Pin collisions
      bowling.pins.forEach(pin => {
        if (pin.toppled) return;
        const pdx = pin.pivot.position.x - ball.position.x;
        const pdz = pin.pivot.position.z - ball.position.z;
        if (Math.hypot(pdx, pdz) < bowling.ballRadius + 0.42) {
          topplePin(pin, pdx * 0.35 + bowling.ballVel.x * 0.4, bowling.ballVel.z * 0.55);
        }
      });

      // Backstop wall
      if (ball.position.z < -27.2) {
        bowling.ballVel.x = bowling.ballVel.z = 0;
        ball.position.z = -27.2;
        if (!bowling.resetPending) {
          bowling.resetPending = true;
          setTimeout(() => {
            if (isGameActive && bowling.ball) {
              bowling.ball.position.set(bowling.ballStart.x, bowling.ballStart.y, bowling.ballStart.z);
              bowling.ballVel = { x: 0, y: 0, z: 0 };
              bowling.resetPending = false;
            }
          }, 1600);
        }
      }
    }

    // Pin-to-pin chain collisions & tumbling
    for (let i = 0; i < bowling.pins.length; i++) {
      const a = bowling.pins[i];
      if (!a.toppled) continue;

      a.pivot.position.x += a.vx * dt;
      a.pivot.position.z += a.vz * dt;
      a.vx *= Math.pow(0.94, dt);
      a.vz *= Math.pow(0.94, dt);
      if (Math.abs(a.rx) < Math.PI / 2) {
        a.rx += a.vrx * dt;
        a.rz += a.vrz * dt;
        a.pivot.rotation.x = a.rx;
        a.pivot.rotation.z = a.rz;
      }

      for (let j = 0; j < bowling.pins.length; j++) {
        if (i === j) continue;
        const b = bowling.pins[j];
        if (b.toppled) continue;
        const dx2 = b.pivot.position.x - a.pivot.position.x;
        const dz2 = b.pivot.position.z - a.pivot.position.z;
        if (Math.hypot(dx2, dz2) < 0.72) {
          topplePin(b, dx2 * 0.3 + a.vx * 0.5, dz2 * 0.3 + a.vz * 0.5);
        }
      }
    }
  }

  function topplePin(pin, vx, vz) {
    pin.toppled = true;
    pin.vx = vx;
    pin.vz = vz;
    pin.vrx = -0.14;
    pin.vrz = (Math.random() - 0.5) * 0.1;
    bowling.score += 10;
    addXP(15);
    sfxPin();
    spawnBurst(pin.pivot.position, 0xf8fafc, 5);

    const standing = bowling.pins.filter(p => !p.toppled).length;
    if (standing === 0) {
      bowling.strikes++;
      addXP(100);
      showCelebration("STRIKE! 🎳");
      sfxFanfare();
      spawnConfetti(new THREE.Vector3(bowling.laneX, 2.5, -23.5), 40);
      unlockAchievement("strike");
    }
  }

  function updateSoccer(dt) {
    const ball = soccer.ball;
    if (!ball) return;
    if (soccer.goalCooldown > 0) soccer.goalCooldown -= dt;

    // Rover kicking soccer ball
    const dx = ball.position.x - rover.x;
    const dz = ball.position.z - rover.z;
    const dist = Math.hypot(dx, dz);
    if (dist < soccer.ballRadius + 1.25 && rover.y < 1.8) {
      const kickPower = Math.max(0.24, Math.abs(rover.speed) * 1.65);
      const nx = dist > 0.01 ? dx / dist : Math.sin(rover.yaw);
      const nz = dist > 0.01 ? dz / dist : Math.cos(rover.yaw);
      soccer.ballVel.x = nx * kickPower + rover.vx * 0.4;
      soccer.ballVel.z = nz * kickPower + rover.vz * 0.4;
      soccer.ballVel.y = Math.min(0.32, kickPower * 0.45);
      sfxImpact();
    }

    // Ball physics
    ball.position.x += soccer.ballVel.x * dt;
    ball.position.y += soccer.ballVel.y * dt;
    ball.position.z += soccer.ballVel.z * dt;
    soccer.ballVel.y -= 0.012 * dt;

    // Ground bounce
    if (ball.position.y < soccer.ballRadius + 0.08) {
      ball.position.y = soccer.ballRadius + 0.08;
      if (Math.abs(soccer.ballVel.y) > 0.04) soccer.ballVel.y *= -0.58;
      else soccer.ballVel.y = 0;
      soccer.ballVel.x *= Math.pow(0.975, dt);
      soccer.ballVel.z *= Math.pow(0.975, dt);
    }

    // Roll rotation
    ball.rotation.x += (soccer.ballVel.z / soccer.ballRadius) * dt;
    ball.rotation.z -= (soccer.ballVel.x / soccer.ballRadius) * dt;

    // Check Goal Scoring (either North or South goal!)
    const inGoalX = Math.abs(ball.position.x - soccer.centerX) < 3.1;
    const inGoalZ = Math.abs(ball.position.z - soccer.centerZ) > soccer.halfL - 0.6;
    if (inGoalX && inGoalZ && soccer.goalCooldown <= 0) {
      soccer.goals++;
      soccer.goalCooldown = 90;
      addXP(200);
      showCelebration("GOOOAL! ⚽");
      sfxFanfare();
      cameraShake = 0.25;
      spawnConfetti(ball.position.clone().add(new THREE.Vector3(0, 2, 0)), 48);
      unlockAchievement("goal");
      setTimeout(() => { if (isGameActive) resetSoccerBall(); }, 1500);
    }

    // Keep ball near pitch bounds (soft bounce off sidelines)
    const minX = soccer.centerX - soccer.halfW - 2;
    const maxX = soccer.centerX + soccer.halfW + 2;
    const minZ = soccer.centerZ - soccer.halfL - 2.5;
    const maxZ = soccer.centerZ + soccer.halfL + 2.5;
    if (ball.position.x < minX) { ball.position.x = minX; soccer.ballVel.x *= -0.7; }
    if (ball.position.x > maxX) { ball.position.x = maxX; soccer.ballVel.x *= -0.7; }
    if (ball.position.z < minZ) { ball.position.z = minZ; soccer.ballVel.z *= -0.7; }
    if (ball.position.z > maxZ) { ball.position.z = maxZ; soccer.ballVel.z *= -0.7; }
  }

  function updateStuntRamp(time) {
    if (stunt.ringMesh) {
      stunt.ringMesh.rotation.z = time * 1.4;
    }
    if (stunt.ringCooldown > 0) stunt.ringCooldown--;

    // Detect rover flying through the Golden Sky Ring!
    const dist = Math.hypot(
      rover.x - stunt.ringPos.x,
      (rover.y + 0.8) - stunt.ringPos.y,
      rover.z - stunt.ringPos.z
    );
    if (dist < 3.8 && stunt.ringCooldown <= 0) {
      stunt.ringCooldown = 100;
      stunt.jumps++;
      addXP(250);
      showCelebration("AIRBORNE! 🚀");
      sfxFanfare();
      spawnConfetti(new THREE.Vector3(stunt.ringPos.x, stunt.ringPos.y, stunt.ringPos.z), 44);
      unlockAchievement("airborne");
    }
  }

  function updateTargets(time) {
    range.targets.forEach(t => {
      t.mesh.position.x = t.baseX + Math.sin(time * 1.6 + t.phase) * 0.9;
      t.mesh.position.y = t.baseY + Math.cos(time * 2.1 + t.phase) * 0.35;
      if (t.spinVel > 0.01) {
        t.mesh.rotation.y += t.spinVel;
        t.spinVel *= 0.92;
      } else {
        t.mesh.rotation.y *= 0.9;
      }
    });
  }

  function updateZoneProximity() {
    // 1. Check Resume Landmark Zones
    let closestZone = null;
    let minDist = Infinity;
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      const d = Math.hypot(z.x - rover.x, z.z - rover.z);
      if (d < z.radius && d < minDist) {
        minDist = d;
        closestZone = z;
      }
    }

    if (closestZone) {
      if (closestZone.id !== activeZoneId) {
        activeZoneId = closestZone.id;
        markZoneVisited(closestZone);
        if (drawerManuallyClosedZone !== closestZone.id) {
          openSectionDrawer(closestZone.id);
        }
      }
    } else {
      if (activeZoneId !== null) {
        activeZoneId = null;
        drawerManuallyClosedZone = null;
        document.getElementById("hud-details")?.classList.remove("active");
        document.querySelectorAll(".g3d-nav-pill[data-zone-id]").forEach(btn => btn.classList.remove("active"));
      }
    }

    // 2. Check Mini-Game Context Bar
    if (rover.x < -21 && rover.z < 6) {
      updateMinigameBar("bowling", "Bowling Alley", "Ram the ball at Nitro speed or press F!", `${bowling.score} pts`);
    } else if (rover.x > 19 && Math.abs(rover.z) < 17) {
      updateMinigameBar("soccer", "Soccer Arena", "Dribble & boost-kick into either goal!", `${soccer.goals} Goals`);
    } else if (rover.x < -5 && rover.z > 14) {
      updateMinigameBar("stunt", "Turbo Stunt Ramp", "Hold SHIFT Nitro to fly through the Sky Ring!", `${stunt.jumps} Jumps`);
    } else if (rover.x > 5 && rover.z > 16) {
      updateMinigameBar("range", "Target Blaster Range", "Aim & press F or Click to build Combos!", `${range.score} pts`);
    } else if (activeMinigameKey) {
      updateMinigameBar(null);
    }
  }

  function updateParticlesAndShockwaves(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.mesh.position.x += pt.vx * dt;
      pt.mesh.position.y += pt.vy * dt;
      pt.mesh.position.z += pt.vz * dt;
      pt.vy -= 0.01 * dt;
      pt.life -= dt;
      pt.mesh.material.opacity = Math.max(0, pt.life / pt.maxLife);
      pt.mesh.rotation.x += 0.1;
      pt.mesh.rotation.y += 0.1;
      if (pt.life <= 0) {
        scene.remove(pt.mesh);
        pt.mesh.material.dispose();
        particles.splice(i, 1);
      }
    }

    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const sw = shockwaves[i];
      sw.scale += 0.42 * dt;
      sw.life -= dt;
      sw.mesh.scale.set(sw.scale, sw.scale, 1);
      sw.mesh.material.opacity = Math.max(0, sw.life / sw.maxLife);
      if (sw.life <= 0) {
        scene.remove(sw.mesh);
        sw.mesh.geometry.dispose();
        sw.mesh.material.dispose();
        shockwaves.splice(i, 1);
      }
    }
  }

  function updateCamera(dt) {
    if (!camera) return;

    // Gentle auto-follow behind rover when driving and NOT dragging camera
    if (!isPointerDown && Math.abs(rover.speed) > 0.05) {
      const desiredYaw = rover.yaw - Math.PI;
      let diff = desiredYaw - camOrbit.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      camOrbit.yaw += diff * 0.045 * dt;
    }

    // Dynamic FOV kick during Nitro Boost!
    const targetFov = (keys.shift && rover.speed > 0.36) ? 66 : 56;
    if (Math.abs(camera.fov - targetFov) > 0.1) {
      camera.fov += (targetFov - camera.fov) * 0.12;
      camera.updateProjectionMatrix();
    }

    camOrbit.distance += (camOrbit.targetDistance - camOrbit.distance) * 0.12;

    const horizDist = Math.cos(camOrbit.pitch) * camOrbit.distance;
    const vertDist = Math.sin(camOrbit.pitch) * camOrbit.distance;

    const desiredPos = new THREE.Vector3(
      rover.x + Math.sin(camOrbit.yaw) * horizDist,
      Math.max(1.2, rover.y + 1.4 + vertDist),
      rover.z + Math.cos(camOrbit.yaw) * horizDist
    );

    if (cameraShake > 0.005) {
      desiredPos.x += (Math.random() - 0.5) * cameraShake;
      desiredPos.y += (Math.random() - 0.5) * cameraShake;
      cameraShake *= 0.85;
    }

    camera.position.lerp(desiredPos, Math.min(1, 0.14 * dt));
    camera.lookAt(rover.x, rover.y + 1.35, rover.z);
  }

  function updateDashboardHUD() {
    const speedEl = document.getElementById("g3d-speed-val");
    const nitroFill = document.getElementById("g3d-nitro-fill");
    const nitroPct = document.getElementById("g3d-nitro-pct");
    if (speedEl) speedEl.textContent = String(Math.round(Math.abs(rover.speed) * 195));
    const pct = Math.round(rover.nitro);
    if (nitroFill) nitroFill.style.width = `${pct}%`;
    if (nitroPct) nitroPct.textContent = `${pct}%`;
  }

  // ---------------------------------------------------------------------------
  // RADAR MINIMAP RENDERER
  // ---------------------------------------------------------------------------
  function renderRadarMinimap() {
    if (!minimapCtx || !minimapCanvas) return;
    const w = minimapCanvas.width;
    const h = minimapCanvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const scale = w / 96; // Maps [-48, 48] cleanly

    minimapCtx.fillStyle = "#0b1120";
    minimapCtx.fillRect(0, 0, w, h);

    // Subtle radar rings
    minimapCtx.strokeStyle = "rgba(148, 163, 184, 0.16)";
    minimapCtx.lineWidth = 1;
    [22, 46, 68].forEach(r => {
      minimapCtx.beginPath();
      minimapCtx.arc(cx, cy, r, 0, Math.PI * 2);
      minimapCtx.stroke();
    });

    // Boulevard ring
    minimapCtx.strokeStyle = "rgba(148, 163, 184, 0.35)";
    minimapCtx.lineWidth = 4;
    minimapCtx.beginPath();
    minimapCtx.arc(cx, cy, 17.4 * scale, 0, Math.PI * 2);
    minimapCtx.stroke();

    // Mini-game footprints
    minimapCtx.fillStyle = "rgba(34, 197, 94, 0.45)"; // Soccer
    minimapCtx.fillRect(cx + (soccer.centerX - soccer.halfW) * scale, cy + (soccer.centerZ - soccer.halfL) * scale, soccer.halfW * 2 * scale, soccer.halfL * 2 * scale);

    minimapCtx.fillStyle = "rgba(244, 63, 94, 0.55)"; // Bowling
    minimapCtx.fillRect(cx + (bowling.laneX - 3.5) * scale, cy - 28 * scale, 7 * scale, 26 * scale);

    minimapCtx.fillStyle = "rgba(245, 158, 11, 0.65)"; // Stunt ramp
    minimapCtx.fillRect(cx + (stunt.rampX - 3) * scale, cy + stunt.rampZ * scale, 6 * scale, 9 * scale);

    // Uncollected Skill Coins
    minimapCtx.fillStyle = "#fbbf24";
    skillCoins.forEach(c => {
      if (c.collected) return;
      minimapCtx.beginPath();
      minimapCtx.arc(cx + c.x * scale, cy + c.z * scale, 2, 0, Math.PI * 2);
      minimapCtx.fill();
    });

    // Resume Zones
    zones.forEach(z => {
      minimapCtx.fillStyle = visitedSections.has(z.id) ? "#34d399" : z.color;
      minimapCtx.beginPath();
      minimapCtx.arc(cx + z.x * scale, cy + z.z * scale, 4, 0, Math.PI * 2);
      minimapCtx.fill();
    });

    // Rover Player Triangle
    const rx = cx + rover.x * scale;
    const rz = cy + rover.z * scale;
    minimapCtx.save();
    minimapCtx.translate(rx, rz);
    minimapCtx.rotate(-rover.yaw + Math.PI);
    minimapCtx.fillStyle = "#ffffff";
    minimapCtx.beginPath();
    minimapCtx.moveTo(0, -6);
    minimapCtx.lineTo(-4, 4.5);
    minimapCtx.lineTo(4, 4.5);
    minimapCtx.closePath();
    minimapCtx.fill();
    minimapCtx.restore();
  }

  // ---------------------------------------------------------------------------
  // EVENT LISTENERS & CLEANUP
  // ---------------------------------------------------------------------------
  function onKeyDown(e) {
    if (!isGameActive) return;
    ensureAudio();

    const k = e.key.toLowerCase();
    if (k === "w" || e.key === "ArrowUp")    { keys.w = true; e.preventDefault(); }
    if (k === "s" || e.key === "ArrowDown")  { keys.s = true; e.preventDefault(); }
    if (k === "a" || e.key === "ArrowLeft")  { keys.a = true; e.preventDefault(); }
    if (k === "d" || e.key === "ArrowRight") { keys.d = true; e.preventDefault(); }
    if (e.key === "Shift")                   { keys.shift = true; }
    if (e.key === " ")                       { keys.space = true; e.preventDefault(); triggerJump(); }
    if (k === "h")                           { triggerShockwaveHonk(); }
    if (k === "f")                           { firePlasmaOrb(); }
    if (k === "r")                           { teleportRover(0, 7.5, Math.PI); showTicker("Respawned at Hero Plaza!"); }
    if (k === "b")                           { resetBowlingAlley(); }
    if (e.key === "Escape")                  { close3DResumeGame(); }
  }

  function onKeyUp(e) {
    if (!isGameActive) return;
    const k = e.key.toLowerCase();
    if (k === "w" || e.key === "ArrowUp")    keys.w = false;
    if (k === "s" || e.key === "ArrowDown")  keys.s = false;
    if (k === "a" || e.key === "ArrowLeft")  keys.a = false;
    if (k === "d" || e.key === "ArrowRight") keys.d = false;
    if (e.key === "Shift")                   keys.shift = false;
    if (e.key === " ")                       keys.space = false;
  }

  function onMouseDown(e) {
    ensureAudio();
    isPointerDown = true;
    pointerMovedDist = 0;
    prevPointer = { x: e.clientX, y: e.clientY };
  }

  function onMouseMove(e) {
    if (!isPointerDown || !isGameActive) return;
    const dx = e.clientX - prevPointer.x;
    const dy = e.clientY - prevPointer.y;
    pointerMovedDist += Math.hypot(dx, dy);

    camOrbit.yaw -= dx * 0.006;
    camOrbit.pitch = Math.max(0.14, Math.min(1.18, camOrbit.pitch + dy * 0.005));
    prevPointer = { x: e.clientX, y: e.clientY };
  }

  function onMouseUp(e) {
    if (!isPointerDown) return;
    isPointerDown = false;
    // Only fire plasma orb on true click (not after orbiting camera!)
    if (pointerMovedDist < 6 && e.target && e.target.id === "game3d-canvas") {
      firePlasmaOrb();
    }
  }

  function onWheel(e) {
    if (!isGameActive) return;
    if (e.target && e.target.id === "game3d-canvas") {
      e.preventDefault();
      camOrbit.targetDistance = Math.max(6.5, Math.min(24, camOrbit.targetDistance + e.deltaY * 0.01));
    }
  }

  function handleResize() {
    const container = document.getElementById("game-container");
    if (!container || !camera || !renderer) return;
    const w = container.clientWidth || window.innerWidth || 1200;
    const h = container.clientHeight || window.innerHeight || 800;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  }

  function onCycleTheme() { ensureAudio(); applyWorldTheme(currentThemeIdx + 1); }
  function onToggleHelp() { document.getElementById("g3d-help-popover")?.classList.toggle("open"); }
  function onCloseHelp() { document.getElementById("g3d-help-popover")?.classList.remove("open"); }
  function onCloseDrawer() {
    drawerManuallyClosedZone = activeZoneId;
    document.getElementById("hud-details")?.classList.remove("active");
  }
  function onIdentityClick() {
    const profileZone = zones.find(z => z.id === "personal");
    if (profileZone) teleportToZone(profileZone);
  }
  function onMinigameReset() {
    ensureAudio();
    if (activeMinigameKey === "bowling") resetBowlingAlley();
    else if (activeMinigameKey === "soccer") { resetSoccerBall(); showTicker("Soccer ball reset to center kickoff!"); }
    else if (activeMinigameKey === "stunt") { teleportRover(-14, 12, 0); showTicker("Lined up for the Turbo Stunt Ramp!"); }
    else if (activeMinigameKey === "range") { range.score = 0; range.combo = 0; showTicker("Target Blaster score reset!"); }
  }
  function onHotReset() { ensureAudio(); teleportRover(0, 7.5, Math.PI); showTicker("Back at Hero Plaza!"); }
  function onRadarClick(e) {
    if (!minimapCanvas || !isGameActive) return;
    ensureAudio();
    const rect = minimapCanvas.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    const wx = Math.max(-44, Math.min(44, (nx - 0.5) * 96));
    const wz = Math.max(-44, Math.min(44, (ny - 0.5) * 96));
    teleportRover(wx, wz, rover.yaw);
    showTicker("Teleported via Radar!");
  }

  function setupListeners() {
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    window.addEventListener("resize", handleResize);

    const canvas = document.getElementById("game3d-canvas");
    if (canvas) {
      canvas.addEventListener("mousedown", onMouseDown);
      canvas.addEventListener("wheel", onWheel, { passive: false });
    }
    if (minimapCanvas) {
      minimapCanvas.style.cursor = "crosshair";
      minimapCanvas.addEventListener("click", onRadarClick);
    }

    document.getElementById("btn-cycle-theme")?.addEventListener("click", onCycleTheme);
    document.getElementById("btn-toggle-help")?.addEventListener("click", onToggleHelp);
    document.getElementById("btn-close-help")?.addEventListener("click", onCloseHelp);
    document.getElementById("btn-close-drawer")?.addEventListener("click", onCloseDrawer);
    document.getElementById("g3d-identity-pill")?.addEventListener("click", onIdentityClick);
    document.getElementById("btn-minigame-reset")?.addEventListener("click", onMinigameReset);
    document.getElementById("btn-action-jump")?.addEventListener("click", triggerJump);
    document.getElementById("btn-action-honk")?.addEventListener("click", triggerShockwaveHonk);
    document.getElementById("btn-action-blast")?.addEventListener("click", firePlasmaOrb);
    document.getElementById("btn-action-reset")?.addEventListener("click", onHotReset);
  }

  function removeListeners() {
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("mousemove", onMouseMove);
    window.removeEventListener("mouseup", onMouseUp);
    window.removeEventListener("resize", handleResize);

    const canvas = document.getElementById("game3d-canvas");
    if (canvas) {
      canvas.removeEventListener("mousedown", onMouseDown);
      canvas.removeEventListener("wheel", onWheel);
    }
    if (minimapCanvas) {
      minimapCanvas.removeEventListener("click", onRadarClick);
    }
    if (tickerTimeout) {
      clearTimeout(tickerTimeout);
      tickerTimeout = null;
    }

    document.getElementById("btn-cycle-theme")?.removeEventListener("click", onCycleTheme);
    document.getElementById("btn-toggle-help")?.removeEventListener("click", onToggleHelp);
    document.getElementById("btn-close-help")?.removeEventListener("click", onCloseHelp);
    document.getElementById("btn-close-drawer")?.removeEventListener("click", onCloseDrawer);
    document.getElementById("g3d-identity-pill")?.removeEventListener("click", onIdentityClick);
    document.getElementById("btn-minigame-reset")?.removeEventListener("click", onMinigameReset);
    document.getElementById("btn-action-jump")?.removeEventListener("click", triggerJump);
    document.getElementById("btn-action-honk")?.removeEventListener("click", triggerShockwaveHonk);
    document.getElementById("btn-action-blast")?.removeEventListener("click", firePlasmaOrb);
    document.getElementById("btn-action-reset")?.removeEventListener("click", onHotReset);
  }

  function disposeScene() {
    if (scene) {
      scene.traverse(node => {
        if (node.geometry) node.geometry.dispose();
        if (node.material) {
          if (Array.isArray(node.material)) node.material.forEach(disposeMat);
          else disposeMat(node.material);
        }
      });
    }
    if (sharedParticleGeo) {
      sharedParticleGeo.dispose();
      sharedParticleGeo = null;
    }
    if (renderer) renderer.dispose();
    scene = null;
    camera = null;
    renderer = null;
    rover.group = null;
    rover.chassis = null;
    zones = [];
    skillCoins = [];
    crates = [];
    projectiles = [];
    particles = [];
    shockwaves = [];
    animObjects = [];
    staticColliders = [];
  }

  function disposeMat(mat) {
    if (!mat) return;
    if (mat.map) mat.map.dispose();
    mat.dispose();
  }

  // Bind launch buttons
  document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("btnPlay3D")?.addEventListener("click", window.start3DResumeGame);
    document.getElementById("btnPlay3DToolbar")?.addEventListener("click", window.start3DResumeGame);
  });
})();
