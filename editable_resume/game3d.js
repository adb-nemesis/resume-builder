/* ============================================================================
   3D PORTFOLIO WORLD — Handcrafted Open-World Architectural Diorama
   Spacious sunlit terracotta & limestone landscape dynamically generated from
   your resume. Drive a tactile coral-red desert cruiser between well-spaced
   architectural pavilions, knock down physical skill blocks, or play Soccer,
   Timber Bowling & the Distance Stunt Ramp.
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

  let hemiLight = null;
  let sunLight = null;
  let roverHeadlights = [];
  let lanternLights = [];
  let lanternBulbs = [];
  let starField = null;
  let groundMesh = null;
  let clouds = [];
  let flags = [];

  // 3 Curated Natural Lighting Moods (Warm studio palettes — zero garish neon)
  const MOODS = [
    {
      id: "terracotta",
      name: "Terracotta Sunset",
      icon: "fa-sun",
      sky: 0xf2c29b,
      fog: 0xf0be97,
      fogDensity: 0.0042,
      hemiSky: 0xffe8cf,
      hemiGround: 0x8b5a3c,
      hemiIntensity: 0.72,
      sunColor: 0xffe4bc,
      sunIntensity: 0.88,
      groundBase: "#dfa272",
      groundContour: "rgba(155, 86, 46, 0.14)",
      groundSpeck: "rgba(255, 240, 220, 0.08)",
      duskMode: false
    },
    {
      id: "daylight",
      name: "Mediterranean Day",
      icon: "fa-cloud-sun",
      sky: 0xb7dff7,
      fog: 0xc5e5f9,
      fogDensity: 0.0038,
      hemiSky: 0xffffff,
      hemiGround: 0x5c7c52,
      hemiIntensity: 0.78,
      sunColor: 0xfffaf0,
      sunIntensity: 0.88,
      groundBase: "#8fb87e",
      groundContour: "rgba(62, 102, 54, 0.14)",
      groundSpeck: "rgba(255, 255, 240, 0.06)",
      duskMode: false
    },
    {
      id: "twilight",
      name: "Twilight Lanterns",
      icon: "fa-moon",
      sky: 0x1e273d,
      fog: 0x222c45,
      fogDensity: 0.0052,
      hemiSky: 0x6b7fa8,
      hemiGround: 0x1a1d2b,
      hemiIntensity: 0.55,
      sunColor: 0xb8cce8,
      sunIntensity: 0.45,
      groundBase: "#323b52",
      groundContour: "rgba(200, 180, 150, 0.09)",
      groundSpeck: "rgba(255, 230, 190, 0.04)",
      duskMode: true
    }
  ];
  let moodIdx = 0;

  // Minimap
  let minimapCanvas = null;
  let minimapCtx = null;

  // Controls & Camera
  const keys = { w: false, a: false, s: false, d: false, shift: false, space: false };
  const cam = { yaw: 0, pitch: 0.46, distance: 13.5, targetDistance: 13.5 };
  let isDragging = false;
  let prevPointer = { x: 0, y: 0 };
  let cameraShake = 0;
  let welcomeDismissed = false;

  // Desert Cruiser Rover State
  const WORLD_RADIUS = 86;
  const rover = {
    x: 0, y: 0, z: 5.5,
    vx: 0, vy: 0, vz: 0,
    speed: 0,
    yaw: Math.PI, // Facing North (-Z) through the open archway
    steerAngle: 0,
    isGrounded: true,
    maxSpeed: 0.36,
    boostSpeed: 0.58,
    accel: 0.017,
    friction: 0.952,
    jumpVel: 0.28,
    pitchTilt: 0,
    rollTilt: 0,
    wheelSpin: 0,
    hornCooldown: 0,
    airStart: null,
    group: null,
    chassis: null,
    antenna: null,
    wheels: [],
    frontPivots: [],
    brakeLights: [],
    boostCones: []
  };

  // World Entities
  let zones = [];             // Resume section pavilions + Profile
  let skillBlocks = [];       // Tactile physics blocks labeled with real skills
  let particles = [];
  let shockwaves = [];
  let staticColliders = [];   // Solid pillars / trees { x, z, r }
  let animObjects = [];

  // Playgrounds (Spaciously laid out in the Southern Park at z = +46!)
  const bowling = {
    x: -38, z: 46,
    ballStart: { x: -38, y: 0.78, z: 36 },
    ball: null,
    ballVel: { x: 0, z: 0 },
    ballRadius: 0.78,
    pins: [],
    pinsDown: 0,
    strikes: 0,
    resetPending: false
  };

  const stunt = {
    x: 0, z: 36,
    width: 6.4,
    length: 10.5,
    height: 3.9,
    hoops: [],
    bestJumpM: 0,
    inJump: false,
    launchPos: null,
    hoopCooldown: 0
  };

  const soccer = {
    x: 38, z: 46,
    halfW: 10,
    halfL: 14,
    ball: null,
    ballVel: { x: 0, y: 0, z: 0 },
    ballRadius: 1.15,
    goals: 0,
    goalCooldown: 0
  };

  // Exploration & UI State
  let visitedSections = new Set();
  let activeZoneId = null;
  let manuallyClosedZoneId = null;
  let activeContext = null; // "bowling" | "soccer" | "stunt" | "skills" | null
  let sharedParticleGeo = null;

  // ---------------------------------------------------------------------------
  // WARM ACOUSTIC / MARIMBA AUDIO ENGINE (Subtle & pleasant, never intrusive)
  // ---------------------------------------------------------------------------
  let audioCtx = null;
  let isMuted = false;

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
  }

  function playNote(freq, dur, type = "sine", vol = 0.055, slideTo = null) {
    if (!audioCtx || isMuted || audioCtx.state !== "running") return;
    try {
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(25, slideTo), now + dur);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + dur);
    } catch (e) {}
  }

  function sfxJump() { playNote(180, 0.14, "triangle", 0.06, 440); }
  function sfxHorn() {
    playNote(392.0, 0.2, "triangle", 0.06);
    playNote(493.88, 0.2, "triangle", 0.05);
  }
  function sfxTap() { playNote(140, 0.11, "triangle", 0.055, 65); }
  function sfxPin() { playNote(340 + Math.random() * 110, 0.1, "sine", 0.045, 200); }
  function sfxChime() {
    playNote(523.25, 0.14, "sine", 0.055);
    setTimeout(() => playNote(659.25, 0.2, "sine", 0.055), 80);
  }
  function sfxCelebrate() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      setTimeout(() => playNote(f, 0.26, "triangle", 0.065), i * 80);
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
    if (!isMuted) ensureAudio();
  };

  // ---------------------------------------------------------------------------
  // HELPERS & PROCEDURAL ART-DIRECTED TEXTURES
  // ---------------------------------------------------------------------------
  function escText(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function safeParseMarkdown(text) {
    if (!text) return "";
    if (typeof window.parseMarkdown === "function") return window.parseMarkdown(text);
    return escText(text).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\*(.+?)\*/g, "<em>$1</em>");
  }

  function getRoleTagline() {
    const data = window.resumeData || {};
    const exp = (data.sections || []).find(s => /exp|work/i.test(s.id) || /exp|work/i.test(s.name || ""));
    if (exp && exp.items && exp.items[0]) {
      const it = exp.items[0];
      const t = (it.title || "").replace(/\*\*|\*|~/g, "").trim();
      const sub = (it.subtitle || "").replace(/\*\*|\*|~/g, "").trim();
      if (t.includes("|")) {
        const parts = t.split("|").map(s => s.trim()).filter(Boolean);
        if (parts.length >= 2) return `${parts[1].split("—")[0].trim()} · ${parts[0]}`;
      }
      const cleanSub = sub.length <= 55 ? sub.split("—")[0].trim() : "";
      if (cleanSub && t) return `${cleanSub} · ${t}`;
      if (cleanSub) return cleanSub;
      if (t && t.length <= 45) return t;
    }
    return "Interactive Portfolio";
  }

  function getSkillLabels() {
    const out = [];
    (window.resumeData?.sections || []).forEach(sec => {
      if (sec.type === "tags" && Array.isArray(sec.categories)) {
        sec.categories.forEach(cat => {
          (cat.tags || []).forEach(t => {
            const clean = String(t).replace(/\*\*|\*|~/g, "").replace(/\([^)]*\)/g, "").trim();
            if (clean && clean.length <= 16 && !out.includes(clean)) out.push(clean);
          });
        });
      }
    });
    return out.length > 0 ? out : ["C++", "Python", "Java", "React", "Node.js", "AWS", "Docker", "SQL", "AI/ML", "gRPC"];
  }

  function getSectionIcon(key) {
    if (key.includes("summary") || key.includes("profile")) return "fa-align-left";
    if (key.includes("skill")) return "fa-cubes";
    if (key.includes("exp") || key.includes("work")) return "fa-briefcase";
    if (key.includes("proj")) return "fa-layer-group";
    if (key.includes("edu")) return "fa-graduation-cap";
    if (key.includes("cert")) return "fa-certificate";
    return "fa-award";
  }

  function createTerrainTexture(mood) {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext("2d");

    ctx.fillStyle = mood.groundBase;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle organic warm grain
    ctx.fillStyle = mood.groundSpeck;
    for (let i = 0; i < 900; i++) {
      ctx.fillRect(Math.random() * 512, Math.random() * 512, 3 + Math.random() * 6, 3 + Math.random() * 6);
    }

    // Soft architectural contour rings (handcrafted map feel, NOT cyber grid!)
    ctx.strokeStyle = mood.groundContour;
    ctx.lineWidth = 2;
    for (let r = 64; r < 512; r += 96) {
      ctx.beginPath();
      ctx.arc(256, 256, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(9, 9);
    tex.anisotropy = 4;
    return tex;
  }

  /**
   * Painted-on-the-ground crisp editorial lettering (inspired by Bruno Simon's floor typography)
   */
  function createFloorTextTexture(mainText, subText, color = "#3b2f28", accent = "#c2410c") {
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 384;
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, c.width, c.height);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // Main bold architectural title
    let fs = 96;
    ctx.font = `800 ${fs}px 'Outfit', 'Inter', sans-serif`;
    while (ctx.measureText(mainText).width > 940 && fs > 42) {
      fs -= 6;
      ctx.font = `800 ${fs}px 'Outfit', 'Inter', sans-serif`;
    }
    ctx.fillStyle = color;
    ctx.fillText(mainText, c.width / 2, subText ? 140 : 192);

    // Thin terracotta divider rule
    ctx.fillStyle = accent;
    ctx.fillRect(c.width / 2 - 90, subText ? 210 : 260, 180, 7);

    if (subText) {
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.78;
      ctx.font = `600 38px 'Inter', sans-serif`;
      const trimmed = subText.length > 48 ? subText.slice(0, 46) + "…" : subText;
      ctx.fillText(trimmed, c.width / 2, 272);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    return tex;
  }

  /**
   * Painted floor WASD keycap visual guide right beside the spawn car!
   */
  function createFloorControlsTexture() {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 256;
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, 512, 256);

    function drawKey(x, y, w, h, label) {
      ctx.fillStyle = "rgba(255, 252, 247, 0.86)";
      ctx.strokeStyle = "rgba(59, 47, 40, 0.55)";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(x, y, w, h, 10) : ctx.rect(x, y, w, h);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#292524";
      ctx.font = "800 30px 'Inter', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, x + w / 2, y + h / 2 + 1);
    }

    drawKey(106, 28, 56, 56, "W");
    drawKey(42, 92, 56, 56, "A");
    drawKey(106, 92, 56, 56, "S");
    drawKey(170, 92, 56, 56, "D");

    drawKey(265, 28, 130, 56, "SHIFT");
    drawKey(265, 92, 130, 56, "SPACE");

    ctx.fillStyle = "rgba(41, 37, 36, 0.85)";
    ctx.font = "700 22px 'Inter', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("DRIVE", 134, 182);
    ctx.fillText("BOOST / JUMP", 330, 182);

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    return tex;
  }

  /**
   * Warm matte cream/charcoal architectural signboard texture (NO dark-navy neon boxes!)
   */
  function createStudioSignTexture(title, subtitle) {
    const c = document.createElement("canvas");
    c.width = 768;
    c.height = 200;
    const ctx = c.getContext("2d");

    // Warm ivory architectural board
    ctx.fillStyle = "#faf6ef";
    ctx.fillRect(0, 0, c.width, c.height);

    // Subtle matte charcoal frame + left terracotta accent bar
    ctx.strokeStyle = "#d6cbc0";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, c.width - 10, c.height - 10);

    ctx.fillStyle = "#d9534f";
    ctx.fillRect(26, 30, 14, c.height - 60);

    ctx.fillStyle = "#1c1917";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    let fs = 54;
    ctx.font = `800 ${fs}px 'Outfit', 'Inter', sans-serif`;
    while (ctx.measureText(title).width > c.width - 100 && fs > 30) {
      fs -= 4;
      ctx.font = `800 ${fs}px 'Outfit', 'Inter', sans-serif`;
    }
    ctx.fillText(title, 64, subtitle ? 82 : 102);

    if (subtitle) {
      ctx.fillStyle = "#78716c";
      ctx.font = `600 28px 'Inter', sans-serif`;
      ctx.fillText(subtitle, 64, 142);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    return tex;
  }

  function createWoodSignpostTexture(label) {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 112;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#5c3d28";
    ctx.fillRect(0, 0, 512, 112);
    ctx.strokeStyle = "#3e2718";
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 504, 104);

    ctx.fillStyle = "#faf6ef";
    ctx.font = "700 40px 'Outfit', 'Inter', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 256, 58);

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    return tex;
  }

  function createSkillBlockTexture(skillText, bgHex, fgHex) {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext("2d");
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = "rgba(28, 25, 23, 0.14)";
    ctx.lineWidth = 12;
    ctx.strokeRect(6, 6, 244, 244);

    ctx.fillStyle = fgHex;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    let fs = 48;
    ctx.font = `800 ${fs}px 'Outfit', 'Inter', sans-serif`;
    while (ctx.measureText(skillText).width > 210 && fs > 22) {
      fs -= 4;
      ctx.font = `800 ${fs}px 'Outfit', 'Inter', sans-serif`;
    }
    ctx.fillText(skillText, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    return tex;
  }

  function createSoccerBallTexture() {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#faf6ef";
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = "#1c1917";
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

  function createRampDeckTexture() {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 512;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#c79a6b"; // Warm timber deck
    ctx.fillRect(0, 0, 256, 512);

    // Plank lines
    ctx.strokeStyle = "rgba(92, 61, 40, 0.25)";
    ctx.lineWidth = 3;
    for (let y = 0; y < 512; y += 32) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke();
    }

    // Crisp cream & coral painted launch chevrons
    ctx.strokeStyle = "#faf6ef";
    ctx.lineWidth = 18;
    ctx.lineCap = "round";
    for (let y = 90; y < 480; y += 120) {
      ctx.beginPath();
      ctx.moveTo(58, y + 36);
      ctx.lineTo(128, y - 18);
      ctx.lineTo(198, y + 36);
      ctx.stroke();
    }
    return new THREE.CanvasTexture(c);
  }

  // ---------------------------------------------------------------------------
  // LIFECYCLE
  // ---------------------------------------------------------------------------
  window.start3DResumeGame = function () {
    if (isGameActive) return;
    isGameActive = true;

    const dialog = document.getElementById("game3d-dialog");
    if (!dialog) return;
    dialog.showModal();

    const loader = document.getElementById("game-loader");
    const nameStr = (window.resumeData?.personal?.name || "Portfolio").trim();
    const loaderTitle = document.getElementById("g3d-loader-title");
    if (loaderTitle) loaderTitle.textContent = `Preparing ${nameStr}'s Courtyard...`;
    if (loader) {
      loader.style.opacity = "1";
      loader.style.display = "flex";
    }

    setTimeout(() => {
      try {
        resetState();
        initScene();
        buildWorld();
        buildHUD();
        setupListeners();
        handleResize();

        lastTime = performance.now();
        animate(lastTime);

        if (loader) {
          loader.style.opacity = "0";
          setTimeout(() => { if (loader) loader.style.display = "none"; }, 380);
        }
      } catch (err) {
        console.error("[3D Portfolio] Init error:", err);
        if (loader) loader.style.display = "none";
      }
    }, 100);
  };

  window.close3DResumeGame = function () {
    if (!isGameActive) return;
    isGameActive = false;

    if (animationFrameId) {
      cancelAnimationFrame(animationFrameId);
      animationFrameId = null;
    }

    removeListeners();
    disposeScene();

    const dialog = document.getElementById("game3d-dialog");
    if (dialog && dialog.open) dialog.close();

    document.getElementById("hud-details")?.classList.remove("active");
    document.getElementById("p3d-jump-menu")?.classList.remove("open");
  };

  function resetState() {
    keys.w = keys.a = keys.s = keys.d = keys.shift = keys.space = false;
    cam.yaw = 0;
    cam.pitch = 0.46;
    cam.distance = 13.5;
    cam.targetDistance = 13.5;
    cameraShake = 0;
    welcomeDismissed = false;

    rover.x = 0; rover.y = 0; rover.z = 5.5;
    rover.vx = rover.vy = rover.vz = rover.speed = 0;
    rover.yaw = Math.PI;
    rover.steerAngle = 0;
    rover.isGrounded = true;
    rover.pitchTilt = 0; rover.rollTilt = 0; rover.wheelSpin = 0;
    rover.hornCooldown = 0;
    rover.wheels = []; rover.frontPivots = [];
    rover.brakeLights = []; rover.boostCones = [];

    zones = [];
    skillBlocks = [];
    particles = [];
    shockwaves = [];
    staticColliders = [];
    animObjects = [];
    roverHeadlights = [];
    lanternLights = [];
    lanternBulbs = [];
    clouds = [];
    flags = [];
    starField = null;
    groundMesh = null;

    bowling.pins = []; bowling.ball = null; bowling.pinsDown = 0; bowling.strikes = 0; bowling.resetPending = false;
    stunt.hoops = []; stunt.bestJumpM = 0; stunt.inJump = false; stunt.launchPos = null; stunt.hoopCooldown = 0;
    soccer.ball = null; soccer.goals = 0; soccer.goalCooldown = 0;

    visitedSections = new Set();
    activeZoneId = null;
    manuallyClosedZoneId = null;
    activeContext = null;

    const welcomeCard = document.getElementById("p3d-welcome-card");
    if (welcomeCard) welcomeCard.classList.remove("hidden");
    const toastStack = document.getElementById("g3d-toast-stack");
    if (toastStack) toastStack.innerHTML = "";
  }

  // ---------------------------------------------------------------------------
  // SCENE & LIGHTING
  // ---------------------------------------------------------------------------
  function initScene() {
    const container = document.getElementById("game-container");
    const canvas = document.getElementById("game3d-canvas");
    minimapCanvas = document.getElementById("game3d-minimap");
    minimapCtx = minimapCanvas ? minimapCanvas.getContext("2d") : null;

    const w = container.clientWidth || window.innerWidth || 1200;
    const h = container.clientHeight || window.innerHeight || 800;
    const mood = MOODS[moodIdx];

    scene = new THREE.Scene();
    scene.background = new THREE.Color(mood.sky);
    scene.fog = new THREE.FogExp2(mood.fog, mood.fogDensity);

    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    renderer.setSize(w, h);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if (THREE.sRGBEncoding) renderer.outputEncoding = THREE.sRGBEncoding;

    camera = new THREE.PerspectiveCamera(48, w / h, 0.3, 300);

    hemiLight = new THREE.HemisphereLight(mood.hemiSky, mood.hemiGround, mood.hemiIntensity);
    scene.add(hemiLight);

    sunLight = new THREE.DirectionalLight(mood.sunColor, mood.sunIntensity);
    sunLight.position.set(55, 72, 38);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 220;
    const d = 88;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    scene.add(sunLight);

    sharedParticleGeo = new THREE.BoxGeometry(0.22, 0.22, 0.22);
  }

  function applyMood(idx) {
    moodIdx = idx % MOODS.length;
    const mood = MOODS[moodIdx];
    if (!scene) return;

    scene.background = new THREE.Color(mood.sky);
    scene.fog = new THREE.FogExp2(mood.fog, mood.fogDensity);
    if (hemiLight) {
      hemiLight.color.setHex(mood.hemiSky);
      hemiLight.groundColor.setHex(mood.hemiGround);
      hemiLight.intensity = mood.hemiIntensity;
    }
    if (sunLight) {
      sunLight.color.setHex(mood.sunColor);
      sunLight.intensity = mood.sunIntensity;
    }
    if (groundMesh && groundMesh.material) {
      if (groundMesh.material.map) groundMesh.material.map.dispose();
      groundMesh.material.map = createTerrainTexture(mood);
      groundMesh.material.needsUpdate = true;
    }
    if (starField) starField.visible = mood.duskMode;

    roverHeadlights.forEach(l => { l.intensity = mood.duskMode ? 2.4 : 0; });
    lanternLights.forEach(l => { l.intensity = mood.duskMode ? 1.8 : 0; });
    lanternBulbs.forEach(b => { b.material.emissiveIntensity = mood.duskMode ? 1.5 : 0.25; });

    const btn = document.getElementById("btn-cycle-theme");
    if (btn) {
      btn.innerHTML = `<i class="fa-solid ${mood.icon}"></i>`;
      btn.title = `Lighting Mood: ${mood.name}`;
    }
    showToast("☀️", `Lighting: ${mood.name}`);
  }

  // ---------------------------------------------------------------------------
  // WORLD CONSTRUCTION (Spacious, Calm, Art-Directed Architectural Diorama)
  // ---------------------------------------------------------------------------
  function buildWorld() {
    const mood = MOODS[moodIdx];

    // 1. Expansive Sunlit Ground Landscape (260m x 260m)
    const groundGeo = new THREE.PlaneGeometry(260, 260);
    const groundMat = new THREE.MeshLambertMaterial({ map: createTerrainTexture(mood) });
    groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.receiveShadow = true;
    scene.add(groundMesh);

    // 2. Central Courtyard, Open Drive-Through Archway & Painted Floor Typography
    buildWelcomeCourtyard();

    // 3. Limestone Scenic Ring Road & Directional Signposts
    buildScenicRoads();

    // 4. Well-Spaced Resume Architectural Pavilions (Spread ~30m apart!)
    buildResumePavilions();

    // 5. Three Spacious Playgrounds Along the South Park (z = +36..+60)
    buildTimberBowlingAlley();
    buildCanyonStuntRamp();
    buildSunlitSoccerPitch();

    // 6. Distant Low-Poly Hills, Mediterranean Cypress Groves, Lanterns & Clouds
    buildLandscapeScenery();

    // 7. Handcrafted Coral-Red Desert Cruiser Rover
    buildCruiserRover();
  }

  function buildWelcomeCourtyard() {
    const p = window.resumeData?.personal || {};
    const name = (p.name || "YOUR PORTFOLIO").toUpperCase();
    const tagline = getRoleTagline();

    // Warm cream limestone central plaza (radius 12.5m)
    const stoneMat = new THREE.MeshLambertMaterial({ color: 0xf2e6d5 });
    const curbMat = new THREE.MeshLambertMaterial({ color: 0xd9cbb8 });
    const coralMat = new THREE.MeshLambertMaterial({ color: 0xd9534f });

    const plaza = new THREE.Mesh(new THREE.CylinderGeometry(12.2, 12.6, 0.1, 48), stoneMat);
    plaza.position.set(0, 0.04, 0);
    plaza.receiveShadow = true;
    scene.add(plaza);

    // Subtle stone outer trim ring
    const trimRing = new THREE.Mesh(new THREE.RingGeometry(11.6, 12.15, 48), curbMat);
    trimRing.rotation.x = -Math.PI / 2;
    trimRing.position.set(0, 0.095, 0);
    scene.add(trimRing);

    // Painted-on-the-floor Hero Typography right ahead of the car!
    const heroFloorTex = createFloorTextTexture(name, tagline, "#292524", "#d9534f");
    const heroFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(13.5, 5.0),
      new THREE.MeshBasicMaterial({ map: heroFloorTex, transparent: true })
    );
    heroFloor.rotation.x = -Math.PI / 2;
    heroFloor.position.set(0, 0.11, -2.5);
    scene.add(heroFloor);

    // Painted-on-the-floor Keycap Guide right beside the spawn car!
    const ctrlFloorTex = createFloorControlsTexture();
    const ctrlFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(6.8, 3.4),
      new THREE.MeshBasicMaterial({ map: ctrlFloorTex, transparent: true })
    );
    ctrlFloor.rotation.x = -Math.PI / 2;
    ctrlFloor.position.set(6.2, 0.11, 5.5);
    scene.add(ctrlFloor);

    // Wide Open Drive-Through Welcome Archway at z = -12.5 (you drive right under it!)
    const archGroup = new THREE.Group();
    archGroup.position.set(0, 0, -12.5);

    const pillarGeo = new THREE.BoxGeometry(1.4, 5.8, 1.6);
    const pillarMat = new THREE.MeshLambertMaterial({ color: 0xfaf5ec });
    [-5.2, 5.2].forEach(px => {
      const pil = new THREE.Mesh(pillarGeo, pillarMat);
      pil.position.set(px, 2.9, 0);
      pil.castShadow = true;
      pil.receiveShadow = true;
      archGroup.add(pil);

      // Terracotta base plinth
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.65, 1.9), coralMat);
      base.position.set(px, 0.32, 0);
      archGroup.add(base);

      staticColliders.push({ x: px, z: -12.5, r: 1.0 });
    });

    // Clean cantilevered lintel beam
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(12.6, 1.05, 1.8), pillarMat);
    lintel.position.set(0, 6.2, 0);
    lintel.castShadow = true;
    archGroup.add(lintel);

    const topAccent = new THREE.Mesh(new THREE.BoxGeometry(12.8, 0.22, 1.95), coralMat);
    topAccent.position.set(0, 6.82, 0);
    archGroup.add(topAccent);

    scene.add(archGroup);

    // Profile Interactive Pad tucked gently on the West edge of the central plaza (never blocking North drive!)
    const padRing = new THREE.Mesh(
      new THREE.RingGeometry(1.9, 2.35, 36),
      new THREE.MeshBasicMaterial({ color: 0xd9534f, side: THREE.DoubleSide })
    );
    padRing.rotation.x = -Math.PI / 2;
    padRing.position.set(-7.5, 0.11, 3.5);
    scene.add(padRing);

    const profileSignTex = createWoodSignpostTexture("CONTACT & PROFILE");
    const pSign = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 0.85), new THREE.MeshBasicMaterial({ map: profileSignTex, side: THREE.DoubleSide }));
    pSign.position.set(-10.2, 2.1, 3.5);
    pSign.rotation.y = Math.PI / 2;
    scene.add(pSign);
    const pPost = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 2.2, 8), new THREE.MeshLambertMaterial({ color: 0x5c3d28 }));
    pPost.position.set(-10.2, 1.1, 3.5);
    scene.add(pPost);

    zones.push({
      id: "personal",
      name: "Profile & Contact",
      icon: "fa-user",
      x: -7.5,
      z: 3.5,
      spawnX: -6.0,
      spawnZ: 5.5,
      spawnYaw: -Math.PI * 0.75,
      radius: 3.4,
      padRing
    });
  }

  function buildScenicRoads() {
    const roadMat = new THREE.MeshLambertMaterial({ color: 0xefe3d2 });
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xd9cbb8 });

    // Wide Scenic Loop Road (radius 30m..35.5m) — lots of open space around the center!
    const loop = new THREE.Mesh(new THREE.RingGeometry(29.5, 35.5, 72), roadMat);
    loop.rotation.x = -Math.PI / 2;
    loop.position.set(0, 0.035, 0);
    loop.receiveShadow = true;
    scene.add(loop);

    // Subtle centerline dashes
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const d = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.015, 1.6), lineMat);
      d.position.set(Math.cos(a) * 32.5, 0.048, Math.sin(a) * 32.5);
      d.rotation.y = -a;
      scene.add(d);
    }

    // Main North-South Avenue (Connects Center Courtyard -> North Pavilions & South Playgrounds)
    const nsRoad = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.05, 68), roadMat);
    nsRoad.position.set(0, 0.025, 2);
    nsRoad.receiveShadow = true;
    scene.add(nsRoad);

    // East-West Cross Boulevard
    const ewRoad = new THREE.Mesh(new THREE.BoxGeometry(72, 0.05, 4.6), roadMat);
    ewRoad.position.set(0, 0.024, 0);
    ewRoad.receiveShadow = true;
    scene.add(ewRoad);

    // South Playground Collector Avenue (connects Bowling x=-38, Stunt x=0, Soccer x=+38 cleanly!)
    const southRoad = new THREE.Mesh(new THREE.BoxGeometry(82, 0.05, 4.4), roadMat);
    southRoad.position.set(0, 0.025, 32);
    southRoad.receiveShadow = true;
    scene.add(southRoad);

    // Wooden Crossroad Signpost at (5.5, 0, -21) pointing clearly to zones
    buildWoodenCrossroadSign(6.5, -20, [
      { label: "↑ RESUME PAVILIONS", rotY: 0 },
      { label: "↓ PLAYGROUNDS", rotY: Math.PI },
      { label: "← BOWLING", rotY: Math.PI / 2 },
      { label: "SOCCER →", rotY: -Math.PI / 2 }
    ]);
  }

  function buildWoodenCrossroadSign(x, z, arms) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.18, 4.4, 8),
      new THREE.MeshLambertMaterial({ color: 0x5c3d28 })
    );
    post.position.y = 2.2;
    post.castShadow = true;
    g.add(post);

    arms.forEach((arm, i) => {
      const tex = createWoodSignpostTexture(arm.label);
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(3.4, 0.65, 0.12),
        new THREE.MeshLambertMaterial({ map: tex })
      );
      board.position.y = 3.9 - i * 0.72;
      board.rotation.y = arm.rotY;
      board.castShadow = true;
      g.add(board);
    });

    scene.add(g);
    staticColliders.push({ x, z, r: 0.45 });
  }

  function buildResumePavilions() {
    const sections = (window.resumeData?.sections || []).filter(sec => {
      const vis = window.designData?.sectionVisibility;
      return !vis || vis[sec.id] !== false;
    });

    // Spread widely along a grand northern/side semicircle (radius 48m, angles -168° to -12°)!
    // With 6 sections on a 48m radius arc (~130m arc length), each pavilion has ~26m of breathing room!
    const count = Math.max(1, sections.length);
    const startA = -Math.PI * 0.93;
    const endA = -Math.PI * 0.07;
    const radius = 48;

    const roadMat = new THREE.MeshLambertMaterial({ color: 0xefe3d2 });

    sections.forEach((sec, idx) => {
      const t = count === 1 ? 0.5 : idx / (count - 1);
      const angle = startA + t * (endA - startA);
      const px = Math.cos(angle) * radius;
      const pz = Math.sin(angle) * radius;
      const faceYaw = Math.atan2(-px, -pz);

      // Connecting stone walkway from the 35.5m ring road straight to this pavilion!
      const spurMidR = 40.5;
      const spur = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.04, 13), roadMat);
      spur.position.set(Math.cos(angle) * spurMidR, 0.025, Math.sin(angle) * spurMidR);
      spur.rotation.y = faceYaw;
      spur.receiveShadow = true;
      scene.add(spur);

      const group = new THREE.Group();
      group.position.set(px, 0, pz);
      group.rotation.y = faceYaw;

      // Limestone Pavilion Terrace
      const terrace = new THREE.Mesh(
        new THREE.BoxGeometry(12.5, 0.18, 10.5),
        new THREE.MeshLambertMaterial({ color: 0xf4eadb })
      );
      terrace.position.set(0, 0.09, -0.5);
      terrace.receiveShadow = true;
      group.add(terrace);

      const secKey = (sec.id || sec.name || "").toLowerCase();
      buildPavilionArchitecture(group, sec, secKey, px, pz, faceYaw);

      // Crisp Matte Architectural Signboard mounted on timber posts (clean, warm, never floating in the sky)
      const countLabel = sec.type === "tags"
        ? `${(sec.categories || []).reduce((n, c) => n + (c.tags?.length || 0), 0)} Skills`
        : `${(sec.items || []).length} ${(sec.items || []).length === 1 ? "Highlight" : "Highlights"}`;

      const signTex = createStudioSignTexture(sec.name.toUpperCase(), `${countLabel} · Park on circle to read`);
      const isSkillPavilion = sec.type === "tags" || secKey.includes("skill");
      const signBoard = new THREE.Mesh(
        new THREE.BoxGeometry(6.8, 1.75, 0.22),
        new THREE.MeshLambertMaterial({ map: signTex })
      );
      if (isSkillPavilion) {
        // Place behind the stacked physical Skill Blocks so the full pyramid is unobstructed & smashable!
        signBoard.position.set(0, 4.4, -3.5);
        signBoard.castShadow = true;
        group.add(signBoard);
        const legMat = new THREE.MeshLambertMaterial({ color: 0x5c3d28 });
        [-2.7, 2.7].forEach(lx => {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 4.0, 8), legMat);
          leg.position.set(lx, 2.0, -3.5);
          group.add(leg);
        });
      } else {
        signBoard.position.set(0, 3.4, 2.3);
        signBoard.castShadow = true;
        group.add(signBoard);
        const legMat = new THREE.MeshLambertMaterial({ color: 0x5c3d28 });
        [-2.7, 2.7].forEach(lx => {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 3.0, 8), legMat);
          leg.position.set(lx, 1.5, 2.3);
          group.add(leg);
        });
      }

      // Warm Terracotta Viewing Pad right in front of the terrace
      const padRing = new THREE.Mesh(
        new THREE.RingGeometry(2.1, 2.6, 40),
        new THREE.MeshBasicMaterial({ color: 0xd9534f, side: THREE.DoubleSide })
      );
      padRing.rotation.x = -Math.PI / 2;
      padRing.position.set(0, 0.2, 6.2);
      group.add(padRing);

      const padFill = new THREE.Mesh(
        new THREE.CircleGeometry(2.1, 36),
        new THREE.MeshBasicMaterial({ color: 0xd9534f, transparent: true, opacity: 0.14, side: THREE.DoubleSide })
      );
      padFill.rotation.x = -Math.PI / 2;
      padFill.position.set(0, 0.19, 6.2);
      group.add(padFill);

      // Two flanking potted olive/cypress shrubs
      [-5.6, 5.6].forEach(sx => {
        const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.4, 0.7, 10), new THREE.MeshLambertMaterial({ color: 0xc26d4a }));
        pot.position.set(sx, 0.5, 3.6);
        group.add(pot);
        const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(0.75, 0), new THREE.MeshLambertMaterial({ color: 0x4b7a57 }));
        bush.position.set(sx, 1.25, 3.6);
        bush.castShadow = true;
        group.add(bush);
      });

      scene.add(group);

      const padWorldX = px + Math.sin(faceYaw) * 6.2;
      const padWorldZ = pz + Math.cos(faceYaw) * 6.2;
      const spawnWorldX = px + Math.sin(faceYaw) * 9.0;
      const spawnWorldZ = pz + Math.cos(faceYaw) * 9.0;

      // Solid collider ONLY on the rear architecture (leaves front terrace & pad completely open!)
      const archWorldX = px - Math.sin(faceYaw) * 1.5;
      const archWorldZ = pz - Math.cos(faceYaw) * 1.5;
      staticColliders.push({ x: archWorldX, z: archWorldZ, r: 3.4 });

      zones.push({
        id: sec.id,
        name: sec.name,
        icon: getSectionIcon(secKey),
        x: padWorldX,
        z: padWorldZ,
        spawnX: spawnWorldX,
        spawnZ: spawnWorldZ,
        spawnYaw: faceYaw + Math.PI,
        radius: 4.0,
        padRing,
        padFill,
        isSkills: sec.type === "tags"
      });
    });
  }

  function buildPavilionArchitecture(group, sec, secKey, worldX, worldZ, faceYaw) {
    const ivory = new THREE.MeshLambertMaterial({ color: 0xfaf5ec });
    const warmStone = new THREE.MeshLambertMaterial({ color: 0xd8cbb8 });
    const terracotta = new THREE.MeshLambertMaterial({ color: 0xd9534f });
    const slate = new THREE.MeshLambertMaterial({ color: 0x3b4252 });
    const timber = new THREE.MeshLambertMaterial({ color: 0x8b5e3c });
    const warmWindow = new THREE.MeshPhongMaterial({ color: 0xfde68a, emissive: 0xf59e0b, emissiveIntensity: 0.35 });

    if (secKey.includes("exp") || secKey.includes("work")) {
      // Mid-century Modern Architectural Studio Building
      const mainVol = new THREE.Mesh(new THREE.BoxGeometry(7.2, 4.2, 3.4), ivory);
      mainVol.position.set(-0.6, 2.25, -2.5);
      mainVol.castShadow = true;
      group.add(mainVol);

      const sideTower = new THREE.Mesh(new THREE.BoxGeometry(2.6, 5.6, 2.8), slate);
      sideTower.position.set(3.6, 2.95, -2.6);
      sideTower.castShadow = true;
      group.add(sideTower);

      // Cantilevered Timber Roof Overhang
      const roof = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.32, 4.6), timber);
      roof.position.set(-0.6, 4.45, -2.2);
      roof.castShadow = true;
      group.add(roof);

      // Warm Architectural Window Strips
      for (let y = 1.4; y <= 3.6; y += 1.1) {
        const w1 = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.45, 0.12), warmWindow);
        w1.position.set(-0.6, y, -0.78);
        group.add(w1);
      }
      for (let y = 1.6; y <= 4.8; y += 1.0) {
        const w2 = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.4, 0.12), warmWindow);
        w2.position.set(3.6, y, -1.18);
        group.add(w2);
      }
    } else if (secKey.includes("proj")) {
      // Open-Air Design Exhibition Pergola & 3 Display Frames
      const pergolaRoof = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.25, 3.6), timber);
      pergolaRoof.position.set(0, 4.5, -2.4);
      pergolaRoof.castShadow = true;
      group.add(pergolaRoof);

      [-4.2, 0, 4.2].forEach(px => {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.35, 4.4, 0.35), ivory);
        col.position.set(px, 2.2, -3.8);
        group.add(col);
      });

      // 3 Matte Gallery Easel Screens
      [-3.1, 0, 3.1].forEach((ex, i) => {
        const frame = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.9, 0.2), slate);
        frame.position.set(ex, 2.1, -2.2);
        frame.castShadow = true;
        group.add(frame);

        const canvasColors = [0xd9534f, 0x3b82f6, 0x2f855a];
        const art = new THREE.Mesh(
          new THREE.BoxGeometry(1.9, 1.5, 0.24),
          new THREE.MeshLambertMaterial({ color: canvasColors[i] })
        );
        art.position.set(ex, 2.1, -2.2);
        group.add(art);
      });
    } else if (sec.type === "tags" || secKey.includes("skill")) {
      // Tactile Physical Skill-Block Workshop! (Actual smashable labeled blocks!)
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(9.2, 2.8, 0.5), warmStone);
      backWall.position.set(0, 1.5, -3.8);
      backWall.castShadow = true;
      group.add(backWall);

      const skills = getSkillLabels().slice(0, 9);
      const blockGeo = new THREE.BoxGeometry(1.35, 1.35, 1.35);
      const blockStyles = [
        { bg: "#faf6ef", fg: "#1c1917" },
        { bg: "#d9534f", fg: "#ffffff" },
        { bg: "#3b4252", fg: "#faf6ef" },
        { bg: "#c79a6b", fg: "#1c1917" }
      ];

      // Pyramid stack of 9 physical blocks sitting on the front-side of the Skills Terrace!
      const stackLocal = [
        [-2.2, 0.86, 0.2], [-0.75, 0.86, 0.2], [0.75, 0.86, 0.2], [2.2, 0.86, 0.2],
        [-1.45, 2.24, 0.2], [0, 2.24, 0.2], [1.45, 2.24, 0.2],
        [-0.72, 3.62, 0.2], [0.72, 3.62, 0.2]
      ];

      const cosY = Math.cos(faceYaw);
      const sinY = Math.sin(faceYaw);

      stackLocal.forEach(([lx, ly, lz], i) => {
        const label = skills[i % skills.length];
        const st = blockStyles[i % blockStyles.length];
        const tex = createSkillBlockTexture(label, st.bg, st.fg);
        const mat = new THREE.MeshLambertMaterial({ map: tex });
        const mesh = new THREE.Mesh(blockGeo, mat);

        // Convert local terrace position to world coordinates so physics work seamlessly!
        const wx = worldX + lx * cosY + lz * sinY;
        const wz = worldZ - lx * sinY + lz * cosY;
        mesh.position.set(wx, ly, wz);
        mesh.rotation.y = faceYaw;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        scene.add(mesh);

        skillBlocks.push({
          mesh,
          label,
          orig: { x: wx, y: ly, z: wz, rotY: faceYaw },
          vx: 0, vy: 0, vz: 0,
          rx: 0, rz: 0,
          awake: false
        });
      });
    } else if (secKey.includes("edu")) {
      // Sunlit Classical Campus Colonnade
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.6, 3.8), warmStone);
      plinth.position.set(0, 0.45, -2.5);
      group.add(plinth);

      [-3.4, -1.7, 0, 1.7, 3.4].forEach(cx => {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 3.6, 12), ivory);
        col.position.set(cx, 2.5, -2.5);
        col.castShadow = true;
        group.add(col);
      });

      const pediment = new THREE.Mesh(new THREE.ConeGeometry(5.6, 1.7, 4), terracotta);
      pediment.position.set(0, 5.1, -2.5);
      pediment.rotation.y = Math.PI / 4;
      pediment.scale.set(1.15, 1, 0.65);
      pediment.castShadow = true;
      group.add(pediment);
    } else {
      // Clean Travertine Sculpture Sanctuary (Summary / Achievements / Custom)
      const backSlab = new THREE.Mesh(new THREE.BoxGeometry(6.8, 3.8, 0.65), ivory);
      backSlab.position.set(0, 2.05, -2.9);
      backSlab.castShadow = true;
      group.add(backSlab);

      const archCut = new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.2, 12, 32), terracotta);
      archCut.position.set(0, 2.5, -2.35);
      group.add(archCut);

      const brassSun = new THREE.Mesh(
        new THREE.SphereGeometry(0.55, 16, 16),
        new THREE.MeshPhongMaterial({ color: 0xeab308, shininess: 90 })
      );
      brassSun.position.set(0, 2.5, -2.35);
      group.add(brassSun);
      animObjects.push({ mesh: brassSun, baseY: 2.5, bobAmp: 0.16, bobSpeed: 2.0, spinY: 0.01 });
    }
  }

  function restackSkillBlocks() {
    skillBlocks.forEach(b => {
      b.mesh.position.set(b.orig.x, b.orig.y, b.orig.z);
      b.mesh.rotation.set(0, b.orig.rotY, 0);
      b.vx = b.vy = b.vz = b.rx = b.rz = 0;
      b.awake = false;
    });
    sfxChime();
    showToast("🧱", "Skill blocks re-stacked!");
  }

  // ---------------------------------------------------------------------------
  // PLAYGROUND 1: TIMBER BOWLING ALLEY (South-West: x = -38, z = 46)
  // ---------------------------------------------------------------------------
  function buildTimberBowlingAlley() {
    const bx = bowling.x;
    const bz = bowling.z;
    const g = new THREE.Group();

    // Warm honey-oak lane
    const lane = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 0.14, 28),
      new THREE.MeshLambertMaterial({ color: 0xcfa068 })
    );
    lane.position.set(bx, 0.07, bz + 2);
    lane.receiveShadow = true;
    g.add(lane);

    // Clean cream & coral side curbs
    const curbMat = new THREE.MeshLambertMaterial({ color: 0xfaf5ec });
    [-3.85, 3.85].forEach(dx => {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.35, 28), curbMat);
      curb.position.set(bx + dx, 0.22, bz + 2);
      curb.castShadow = true;
      g.add(curb);
    });

    // Timber backstop + crisp signboard
    const back = new THREE.Mesh(new THREE.BoxGeometry(8.2, 3.0, 0.6), new THREE.MeshLambertMaterial({ color: 0x3b4252 }));
    back.position.set(bx, 1.5, bz + 16.2);
    back.castShadow = true;
    g.add(back);

    const signTex = createStudioSignTexture("TIMBER BOWLING", "Ram the ball down the lane!");
    const sign = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.85, 0.2), new THREE.MeshLambertMaterial({ map: signTex }));
    sign.position.set(bx, 4.1, bz + 16.1);
    sign.rotation.y = Math.PI;
    g.add(sign);

    scene.add(g);

    // Glossy Coral Bowling Ball
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(bowling.ballRadius, 20, 20),
      new THREE.MeshPhongMaterial({ color: 0xd9534f, shininess: 90, specular: 0xfff5eb })
    );
    ball.position.set(bowling.ballStart.x, bowling.ballStart.y, bowling.ballStart.z);
    ball.castShadow = true;
    scene.add(ball);
    bowling.ball = ball;

    // 10 Cream & Coral Bowling Pins (facing South at z = 54..58)
    const pinGeo = new THREE.CylinderGeometry(0.22, 0.33, 1.3, 12);
    const pinMat = new THREE.MeshLambertMaterial({ color: 0xfaf6ef });
    const stripeGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.16, 12);
    const stripeMat = new THREE.MeshLambertMaterial({ color: 0xd9534f });

    const pinBaseZ = bz + 8.5;
    const sp = 1.1;
    const layout = [
      [0, 0],
      [-sp * 0.5, sp], [sp * 0.5, sp],
      [-sp, sp * 2], [0, sp * 2], [sp, sp * 2],
      [-sp * 1.5, sp * 3], [-sp * 0.5, sp * 3], [sp * 0.5, sp * 3], [sp * 1.5, sp * 3]
    ];

    layout.forEach(([dx, dz]) => {
      const pivot = new THREE.Group();
      pivot.position.set(bx + dx, 0.14, pinBaseZ + dz);

      const body = new THREE.Mesh(pinGeo, pinMat);
      body.position.y = 0.65;
      body.castShadow = true;
      pivot.add(body);

      const stripe = new THREE.Mesh(stripeGeo, stripeMat);
      stripe.position.y = 0.94;
      pivot.add(stripe);

      scene.add(pivot);
      bowling.pins.push({
        pivot,
        origX: bx + dx,
        origZ: pinBaseZ + dz,
        vx: 0, vz: 0, rx: 0, rz: 0, vrx: 0, vrz: 0,
        toppled: false
      });
    });
  }

  function resetBowling() {
    bowling.pins.forEach(p => {
      p.pivot.position.set(p.origX, 0.14, p.origZ);
      p.pivot.rotation.set(0, 0, 0);
      p.vx = p.vz = p.rx = p.rz = p.vrx = p.vrz = 0;
      p.toppled = false;
    });
    if (bowling.ball) bowling.ball.position.set(bowling.ballStart.x, bowling.ballStart.y, bowling.ballStart.z);
    bowling.ballVel = { x: 0, z: 0 };
    bowling.pinsDown = 0;
    bowling.resetPending = false;
    sfxChime();
    showToast("🎳", "Bowling pins re-racked!");
  }

  // ---------------------------------------------------------------------------
  // PLAYGROUND 2: CANYON STUNT JUMP & DISTANCE TRACK (South-Center: x = 0, z = 36)
  // ---------------------------------------------------------------------------
  function buildCanyonStuntRamp() {
    const sx = stunt.x;
    const sz = stunt.z;
    const g = new THREE.Group();

    const deckLen = Math.hypot(stunt.length, stunt.height);
    const slope = Math.atan2(stunt.height, stunt.length);

    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(stunt.width, 0.35, deckLen),
      new THREE.MeshLambertMaterial({ map: createRampDeckTexture() })
    );
    deck.position.set(sx, stunt.height / 2, sz + stunt.length / 2);
    deck.rotation.x = -slope;
    deck.castShadow = true;
    deck.receiveShadow = true;
    g.add(deck);

    // Timber truss supports
    const woodMat = new THREE.MeshLambertMaterial({ color: 0x6b462c });
    [-stunt.width / 2 + 0.4, stunt.width / 2 - 0.4].forEach(dx => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.45, stunt.height, 0.45), woodMat);
      post.position.set(sx + dx, stunt.height / 2, sz + stunt.length - 0.35);
      post.castShadow = true;
      g.add(post);
    });

    // Two floating warm-brass Sky Hoops ahead of the ramp (+Z)
    const hoopMat = new THREE.MeshPhongMaterial({ color: 0xeab308, emissive: 0xb45309, emissiveIntensity: 0.35, shininess: 90 });
    [
      { y: 6.4, z: sz + stunt.length + 7.5 },
      { y: 5.4, z: sz + stunt.length + 17.0 }
    ].forEach(hp => {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(3.5, 0.24, 12, 36), hoopMat);
      hoop.position.set(sx, hp.y, hp.z);
      g.add(hoop);
      stunt.hoops.push({ mesh: hoop, x: sx, y: hp.y, z: hp.z });
    });

    // Painted Distance Strip on Landing Zone (10m, 20m, 30m!)
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(8.0, 0.05, 32),
      new THREE.MeshLambertMaterial({ color: 0xefe3d2 })
    );
    strip.position.set(sx, 0.025, sz + stunt.length + 16);
    strip.receiveShadow = true;
    g.add(strip);

    [10, 20, 30].forEach(distM => {
      const mTex = createFloorTextTexture(`${distM}m`, "", "#78716c", "#d9534f");
      const mark = new THREE.Mesh(
        new THREE.PlaneGeometry(5.2, 1.9),
        new THREE.MeshBasicMaterial({ map: mTex, transparent: true })
      );
      mark.rotation.x = -Math.PI / 2;
      mark.position.set(sx, 0.06, sz + stunt.length + distM);
      g.add(mark);
    });

    const signTex = createStudioSignTexture("STUNT JUMP", "Hold SHIFT Boost up the ramp!");
    const sign = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.5, 0.2), new THREE.MeshLambertMaterial({ map: signTex }));
    sign.position.set(sx - 6.8, 2.8, sz + 3);
    sign.rotation.y = Math.PI * 0.85;
    g.add(sign);

    scene.add(g);
  }

  // ---------------------------------------------------------------------------
  // PLAYGROUND 3: SUNLIT MINI-SOCCER PITCH (South-East: x = +38, z = 46)
  // ---------------------------------------------------------------------------
  function buildSunlitSoccerPitch() {
    const cx = soccer.x;
    const cz = soccer.z;
    const g = new THREE.Group();

    // Two-tone mowed emerald grass pitch
    const pitch = new THREE.Mesh(
      new THREE.BoxGeometry(soccer.halfW * 2, 0.08, soccer.halfL * 2),
      new THREE.MeshLambertMaterial({ color: 0x4d9454 })
    );
    pitch.position.set(cx, 0.04, cz);
    pitch.receiveShadow = true;
    g.add(pitch);

    // Subtle mowed darker stripes
    const stripeMat = new THREE.MeshLambertMaterial({ color: 0x43854a });
    for (let z = -soccer.halfL + 2; z < soccer.halfL; z += 4) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(soccer.halfW * 2 - 0.1, 0.02, 2), stripeMat);
      st.position.set(cx, 0.082, cz + z);
      st.receiveShadow = true;
      g.add(st);
    }

    // Crisp white painted lines
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xfaf6ef });
    const mid = new THREE.Mesh(new THREE.BoxGeometry(soccer.halfW * 2, 0.02, 0.2), lineMat);
    mid.position.set(cx, 0.095, cz);
    g.add(mid);

    const circle = new THREE.Mesh(new THREE.RingGeometry(2.7, 2.92, 36), lineMat);
    circle.rotation.x = -Math.PI / 2;
    circle.position.set(cx, 0.098, cz);
    g.add(circle);

    // 4 Corner Flags that flutter gently
    const flagMat = new THREE.MeshLambertMaterial({ color: 0xd9534f, side: THREE.DoubleSide });
    [
      [-soccer.halfW, -soccer.halfL], [soccer.halfW, -soccer.halfL],
      [-soccer.halfW, soccer.halfL],  [soccer.halfW, soccer.halfL]
    ].forEach(([dx, dz]) => {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.8, 6), lineMat);
      pole.position.set(cx + dx, 0.9, cz + dz);
      g.add(pole);
      const pennant = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.42), flagMat);
      pennant.position.set(cx + dx + 0.35, 1.55, cz + dz);
      g.add(pennant);
      flags.push(pennant);
    });

    // Two Clean White Goals (North & South)
    const netMat = new THREE.MeshBasicMaterial({ color: 0xfaf6ef, wireframe: true, transparent: true, opacity: 0.45 });
    [-1, 1].forEach(dir => {
      const gz = cz + dir * (soccer.halfL - 0.5);
      const gw = 6.8, gh = 3.3;
      const pL = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, gh, 8), lineMat);
      pL.position.set(cx - gw / 2, gh / 2, gz);
      g.add(pL);
      const pR = pL.clone();
      pR.position.x = cx + gw / 2;
      g.add(pR);
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, gw + 0.25, 8), lineMat);
      bar.rotation.z = Math.PI / 2;
      bar.position.set(cx, gh, gz);
      g.add(bar);
      const net = new THREE.Mesh(new THREE.BoxGeometry(gw, gh, 1.9), netMat);
      net.position.set(cx, gh / 2, gz + dir * 0.95);
      g.add(net);
    });

    // Elevated Signboard set cleanly back on East edge
    const signTex = createStudioSignTexture("SOCCER PITCH", "Dribble & kick into either goal!");
    const sign = new THREE.Mesh(new THREE.BoxGeometry(6.8, 1.75, 0.2), new THREE.MeshLambertMaterial({ map: signTex }));
    sign.position.set(cx + soccer.halfW + 3.5, 4.4, cz);
    sign.rotation.y = -Math.PI / 2;
    g.add(sign);

    scene.add(g);

    // Classic Paneled Bouncy Soccer Ball
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(soccer.ballRadius, 20, 20),
      new THREE.MeshPhongMaterial({ map: createSoccerBallTexture(), shininess: 35 })
    );
    ball.position.set(cx, soccer.ballRadius + 0.1, cz);
    ball.castShadow = true;
    scene.add(ball);
    soccer.ball = ball;
  }

  function resetSoccer() {
    if (soccer.ball) soccer.ball.position.set(soccer.x, soccer.ballRadius + 1.0, soccer.z);
    soccer.ballVel = { x: 0, y: 0.04, z: 0 };
  }

  // ---------------------------------------------------------------------------
  // SCENIC LANDSCAPE (Distant Dunes/Hills, Cypress Groves, Warm Lanterns, Clouds)
  // ---------------------------------------------------------------------------
  function buildLandscapeScenery() {
    // Soft Distant Sculpted Hills framing the outer horizon (radius 98..112m)
    const hillMat = new THREE.MeshLambertMaterial({ color: 0xc9895b });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const dist = 98 + (i % 3) * 10;
      const radius = 14 + (i % 4) * 6;
      const height = 7 + (i % 3) * 5;
      const hill = new THREE.Mesh(new THREE.ConeGeometry(radius, height, 7), hillMat);
      hill.position.set(Math.cos(a) * dist, height * 0.35, Math.sin(a) * dist);
      hill.rotation.y = i;
      scene.add(hill);
    }

    // Mediterranean Cypress & Rounded Olive Trees (placed ONLY in calm outer green pockets!)
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x6b462c });
    const cypressMat = new THREE.MeshLambertMaterial({ color: 0x3e6b4c });
    const oliveMat = new THREE.MeshLambertMaterial({ color: 0x5c8a62 });
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 1.8, 7);
    const cypressGeo = new THREE.ConeGeometry(1.15, 4.4, 7);
    const oliveGeo = new THREE.DodecahedronGeometry(1.6, 0);

    const groveCoords = [
      // Gentle perimeter clusters far from roads & pads
      [-22, -22], [-25, -19], [22, -22], [25, -19],
      [-22, 18], [-25, 22], [22, 18], [25, 22],
      [-64, -22], [-66, -16], [-62, 12], [-66, 20],
      [64, -22], [66, -16], [62, 12], [66, 20],
      [-56, 48], [-58, 56], [56, 48], [58, 56],
      [-24, 68], [24, 68], [-32, -64], [32, -64], [0, -68]
    ];

    groveCoords.forEach(([tx, tz], idx) => {
      const tree = new THREE.Group();
      const s = 0.9 + (idx % 3) * 0.2;
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 0.9;
      trunk.castShadow = true;
      tree.add(trunk);

      if (idx % 2 === 0) {
        const foliage = new THREE.Mesh(cypressGeo, cypressMat);
        foliage.position.y = 3.5;
        foliage.castShadow = true;
        tree.add(foliage);
      } else {
        const crown = new THREE.Mesh(oliveGeo, oliveMat);
        crown.position.y = 2.6;
        crown.scale.set(1.15, 0.85, 1.15);
        crown.castShadow = true;
        tree.add(crown);
      }
      tree.scale.setScalar(s);
      tree.position.set(tx, 0, tz);
      scene.add(tree);
      staticColliders.push({ x: tx, z: tz, r: 0.7 });
    });

    // Warm Architectural Courtyard Lanterns along the Scenic Loop
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x3b3532 });
    const isDusk = MOODS[moodIdx].duskMode;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const lx = Math.cos(a) * 27.5;
      const lz = Math.sin(a) * 27.5;

      const lamp = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 4.2, 8), poleMat);
      pole.position.y = 2.1;
      lamp.add(pole);

      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.28, 10, 10),
        new THREE.MeshPhongMaterial({ color: 0xfff3d1, emissive: 0xf59e0b, emissiveIntensity: isDusk ? 1.5 : 0.25 })
      );
      bulb.position.y = 4.35;
      lamp.add(bulb);
      lanternBulbs.push(bulb);

      if (i % 2 === 0) {
        const pt = new THREE.PointLight(0xfde68a, isDusk ? 1.8 : 0, 22);
        pt.position.set(lx, 4.2, lz);
        scene.add(pt);
        lanternLights.push(pt);
      }
      lamp.position.set(lx, 0, lz);
      scene.add(lamp);
      staticColliders.push({ x: lx, z: lz, r: 0.35 });
    }

    // Soft Sculpted Clouds drifting high overhead
    const cloudMat = new THREE.MeshLambertMaterial({ color: 0xfffaf4, transparent: true, opacity: 0.9 });
    for (let i = 0; i < 12; i++) {
      const c = new THREE.Group();
      for (let p = 0; p < 3; p++) {
        const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(2.2 + Math.random() * 1.4, 0), cloudMat);
        puff.position.set((p - 1) * 2.2, (Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 1.2);
        puff.scale.set(1.2, 0.65, 1.0);
        c.add(puff);
      }
      c.position.set(-75 + Math.random() * 150, 30 + Math.random() * 10, -75 + Math.random() * 150);
      scene.add(c);
      clouds.push({ mesh: c, speed: 0.012 + Math.random() * 0.012 });
    }

    // Starfield (Twilight mood only)
    const pts = [];
    for (let i = 0; i < 420; i++) {
      const th = Math.random() * Math.PI * 2;
      const ph = Math.random() * Math.PI * 0.44;
      const r = 165;
      pts.push(r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph) + 12, r * Math.sin(ph) * Math.sin(th));
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    starField = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xfef3c7, size: 1.0, transparent: true, opacity: 0.85 }));
    starField.visible = isDusk;
    scene.add(starField);
  }

  // ---------------------------------------------------------------------------
  // HANDCRAFTED CORAL-RED & CREAM DESERT CRUISER ROVER
  // ---------------------------------------------------------------------------
  function buildCruiserRover() {
    const group = new THREE.Group();
    const chassis = new THREE.Group();
    group.add(chassis);

    const coral = new THREE.MeshPhongMaterial({ color: 0xd9534f, shininess: 65 });
    const cream = new THREE.MeshLambertMaterial({ color: 0xfaf5ec });
    const charcoal = new THREE.MeshLambertMaterial({ color: 0x292524 });
    const wood = new THREE.MeshLambertMaterial({ color: 0x8b5e3c });
    const glass = new THREE.MeshPhongMaterial({ color: 0x1e293b, shininess: 120, specular: 0xffe8cf });
    const chrome = new THREE.MeshPhongMaterial({ color: 0xe7e5e4, shininess: 110 });

    // Lower bumper & chassis bed
    const under = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.36, 3.2), charcoal);
    under.position.y = 0.56;
    under.castShadow = true;
    chassis.add(under);

    // Sculpted Coral-Red Cruiser Body
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.52, 3.0), coral);
    body.position.set(0, 0.92, -0.02);
    body.castShadow = true;
    chassis.add(body);

    // Cream Side Racing Stripe
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.12, 2.98), cream);
    stripe.position.set(0, 0.92, -0.02);
    chassis.add(stripe);

    // Cabin & Warm Cream Roof Cap
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.58, 1.48), glass);
    cabin.position.set(0, 1.42, -0.2);
    cabin.castShadow = true;
    chassis.add(cabin);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.12, 1.56), cream);
    roof.position.set(0, 1.74, -0.2);
    roof.castShadow = true;
    chassis.add(roof);

    // Wooden Roof Rack Slats (handcrafted adventure cruiser vibe!)
    [-0.48, 0, 0.48].forEach(rx => {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 1.2), wood);
      slat.position.set(rx, 1.83, -0.2);
      chassis.add(slat);
    });

    // Spare Wheel Mounted on Rear Hatch
    const spareTire = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.22, 16), charcoal);
    spareTire.rotation.x = Math.PI / 2;
    spareTire.position.set(0, 1.0, -1.58);
    spareTire.castShadow = true;
    chassis.add(spareTire);
    const spareHub = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.24, 12), cream);
    spareHub.rotation.x = Math.PI / 2;
    spareHub.position.set(0, 1.0, -1.58);
    chassis.add(spareHub);

    // Chrome Front Bumper & Round Retro Headlights (Front = +Z)
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.18, 0.22), chrome);
    bumper.position.set(0, 0.55, 1.6);
    chassis.add(bumper);

    const headMat = new THREE.MeshBasicMaterial({ color: 0xfff8dc });
    [-0.56, 0.56].forEach(hx => {
      const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.1, 14), headMat);
      hl.rotation.x = Math.PI / 2;
      hl.position.set(hx, 0.94, 1.5);
      chassis.add(hl);
    });
    const hlLight = new THREE.PointLight(0xfff3d1, MOODS[moodIdx].duskMode ? 2.4 : 0, 26);
    hlLight.position.set(0, 1.2, 2.8);
    chassis.add(hlLight);
    roverHeadlights.push(hlLight);

    // Rear Tail/Brake Lights
    [-0.64, 0.64].forEach(tx => {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.1), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
      tl.position.set(tx, 0.92, -1.52);
      chassis.add(tl);
      rover.brakeLights.push(tl);
    });

    // Wobbling Brass Antenna with Coral Pennant Ball
    const antenna = new THREE.Group();
    antenna.position.set(-0.62, 1.78, -0.78);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.85, 6), chrome);
    rod.position.y = 0.42;
    antenna.add(rod);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), coral);
    ball.position.y = 0.86;
    antenna.add(ball);
    chassis.add(antenna);
    rover.antenna = antenna;

    // Subtle Warm Exhaust Boost Cones
    const boostMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.88 });
    [-0.45, 0.45].forEach(ex => {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.75, 8), boostMat);
      cone.rotation.x = -Math.PI / 2;
      cone.position.set(ex, 0.5, -1.9);
      cone.visible = false;
      chassis.add(cone);
      rover.boostCones.push(cone);
    });

    // 4 Wide Off-Road Wheels with Cream Alloy Hubcaps
    const tireGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.36, 18);
    tireGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.38, 12);
    hubGeo.rotateZ(Math.PI / 2);

    [
      { x: -0.95, y: 0.45, z: 0.98, front: true },
      { x: 0.95,  y: 0.45, z: 0.98, front: true },
      { x: -0.95, y: 0.45, z: -0.98, front: false },
      { x: 0.95,  y: 0.45, z: -0.98, front: false }
    ].forEach(wc => {
      const pivot = new THREE.Group();
      pivot.position.set(wc.x, wc.y, wc.z);
      const wheel = new THREE.Group();
      const tire = new THREE.Mesh(tireGeo, charcoal);
      tire.castShadow = true;
      wheel.add(tire);
      wheel.add(new THREE.Mesh(hubGeo, cream));
      pivot.add(wheel);
      group.add(pivot);
      rover.wheels.push(wheel);
      if (wc.front) rover.frontPivots.push(pivot);
    });

    group.position.set(rover.x, rover.y, rover.z);
    group.rotation.y = rover.yaw;
    scene.add(group);

    rover.group = group;
    rover.chassis = chassis;
  }

  // ---------------------------------------------------------------------------
  // CLEAN EDITORIAL HUD & JUMP-TO MENU
  // ---------------------------------------------------------------------------
  function buildHUD() {
    const p = window.resumeData?.personal || {};
    const nameStr = (p.name || "Portfolio").trim();

    const nameEl = document.getElementById("g3d-player-name");
    const welcomeTitle = document.getElementById("p3d-welcome-title");
    if (nameEl) nameEl.textContent = nameStr;
    if (welcomeTitle) welcomeTitle.textContent = `${nameStr}'s Portfolio World`;

    const secList = document.getElementById("p3d-menu-sections");
    if (secList) {
      secList.innerHTML = "";
      zones.forEach(z => {
        const btn = document.createElement("button");
        btn.className = "p3d-menu-item";
        btn.dataset.zoneId = z.id;
        btn.innerHTML = `
          <span class="p3d-menu-item-left">
            <i class="fa-solid ${z.icon}"></i>
            <span>${escText(z.name)}</span>
          </span>
          <i class="fa-solid fa-check p3d-visited-check"></i>
        `;
        btn.addEventListener("click", () => {
          closeJumpMenu();
          dismissWelcome();
          teleportToZone(z);
        });
        secList.appendChild(btn);
      });
    }

    const playList = document.getElementById("p3d-menu-playgrounds");
    if (playList) {
      playList.innerHTML = "";
      [
        { label: "Sunlit Soccer Pitch", icon: "fa-futbol", x: 38, z: 54.5, yaw: Math.PI },
        { label: "Timber Bowling Alley", icon: "fa-bowling-ball", x: -38, z: 31, yaw: 0 },
        { label: "Canyon Stunt Jump", icon: "fa-rocket", x: 0, z: 24, yaw: 0 }
      ].forEach(pl => {
        const btn = document.createElement("button");
        btn.className = "p3d-menu-item";
        btn.innerHTML = `
          <span class="p3d-menu-item-left">
            <i class="fa-solid ${pl.icon}"></i>
            <span>${pl.label}</span>
          </span>
        `;
        btn.addEventListener("click", () => {
          closeJumpMenu();
          dismissWelcome();
          teleportRover(pl.x, pl.z, pl.yaw);
          document.getElementById("hud-details")?.classList.remove("active");
        });
        playList.appendChild(btn);
      });
    }

    updateProgressPill();
  }

  function updateProgressPill() {
    const el = document.getElementById("g3d-stat-sections");
    if (el) el.textContent = `${visitedSections.size} / ${zones.length} explored`;
  }

  function dismissWelcome() {
    if (welcomeDismissed) return;
    welcomeDismissed = true;
    document.getElementById("p3d-welcome-card")?.classList.add("hidden");
  }

  function closeJumpMenu() {
    document.getElementById("p3d-jump-menu")?.classList.remove("open");
  }

  function teleportRover(x, z, yaw) {
    ensureAudio();
    rover.x = x;
    rover.y = 0.5;
    rover.z = z;
    rover.vx = rover.vy = rover.vz = rover.speed = 0;
    rover.yaw = yaw;
    rover.isGrounded = false;
    cam.yaw = yaw - Math.PI;
    spawnDust(new THREE.Vector3(x, 0.8, z), 0xfaf5ec, 10);
    sfxJump();
  }

  function teleportToZone(zone) {
    manuallyClosedZoneId = null;
    teleportRover(zone.spawnX, zone.spawnZ, zone.spawnYaw);
    markZoneVisited(zone);
    openSectionDrawer(zone.id);
  }

  function markZoneVisited(zone) {
    if (visitedSections.has(zone.id)) return;
    visitedSections.add(zone.id);
    sfxChime();

    if (zone.padRing && zone.padRing.material) zone.padRing.material.color.setHex(0x2f855a);
    if (zone.padFill && zone.padFill.material) zone.padFill.material.color.setHex(0x2f855a);

    const item = document.querySelector(`.p3d-menu-item[data-zone-id="${zone.id}"]`);
    if (item) item.classList.add("visited");

    updateProgressPill();
    showToast("✓", `Explored ${zone.name}`);
  }

  function openSectionDrawer(secId) {
    const drawer = document.getElementById("hud-details");
    const badgeEl = document.getElementById("g3d-drawer-badge");
    const titleEl = document.getElementById("hud-title");
    const bodyEl = document.getElementById("hud-content");
    const counterEl = document.getElementById("p3d-step-counter");
    if (!drawer || !titleEl || !bodyEl) return;

    const zIdx = zones.findIndex(z => z.id === secId);
    if (counterEl && zIdx !== -1) counterEl.textContent = `${zIdx + 1} / ${zones.length}`;

    document.querySelectorAll(".p3d-menu-item[data-zone-id]").forEach(b => {
      b.classList.toggle("active", b.dataset.zoneId === secId);
    });

    let html = "";
    if (secId === "personal") {
      const p = window.resumeData?.personal || {};
      if (badgeEl) badgeEl.textContent = "CANDIDATE PROFILE";
      titleEl.textContent = p.name || "Profile";

      const rows = [];
      if (p.email) rows.push(`<a class="p3d-contact-row" href="mailto:${escText(p.email)}"><i class="fa-solid fa-envelope"></i> ${escText(p.email)}</a>`);
      if (p.phone) rows.push(`<div class="p3d-contact-row"><i class="fa-solid fa-phone"></i> ${escText(p.phone)}</div>`);
      if (p.location) rows.push(`<div class="p3d-contact-row"><i class="fa-solid fa-location-dot"></i> ${escText(p.location)}</div>`);
      if (p.linkedin && (p.linkedin.username || p.linkedin.url)) {
        const href = p.linkedin.url || `https://${p.linkedin.username}`;
        rows.push(`<a class="p3d-contact-row" href="${escText(href)}" target="_blank" rel="noopener noreferrer"><i class="fa-brands fa-linkedin"></i> ${escText(p.linkedin.username || p.linkedin.url)}</a>`);
      }
      if (p.github && (p.github.username || p.github.url)) {
        const href = p.github.url || `https://${p.github.username}`;
        rows.push(`<a class="p3d-contact-row" href="${escText(href)}" target="_blank" rel="noopener noreferrer"><i class="fa-brands fa-github"></i> ${escText(p.github.username || p.github.url)}</a>`);
      }
      if (p.leetcode && (p.leetcode.username || p.leetcode.url)) {
        const href = p.leetcode.url || `https://${p.leetcode.username}`;
        rows.push(`<a class="p3d-contact-row" href="${escText(href)}" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-code"></i> ${escText(p.leetcode.username || p.leetcode.url)}</a>`);
      }
      if (p.hackerrank && (p.hackerrank.username || p.hackerrank.url)) {
        const href = p.hackerrank.url || `https://${p.hackerrank.username}`;
        rows.push(`<a class="p3d-contact-row" href="${escText(href)}" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-square-poll-vertical"></i> ${escText(p.hackerrank.username || p.hackerrank.url)}</a>`);
      }

      html = `
        <div class="p3d-card">
          <h4>${escText(getRoleTagline())}</h4>
          <div class="p3d-contact-list">${rows.join("")}</div>
          ${p.email ? `<button class="p3d-contact-row" id="btn-p3d-copy-email" style="margin-top:10px;width:100%;justify-content:center;font-weight:600;"><i class="fa-solid fa-copy"></i> Copy Email</button>` : ""}
        </div>
      `;
    } else {
      const sec = (window.resumeData?.sections || []).find(s => s.id === secId);
      if (!sec) return;
      if (badgeEl) badgeEl.textContent = sec.type === "tags" ? "SKILLS & TOOLKIT" : "PORTFOLIO SECTION";
      titleEl.textContent = sec.name;

      if (sec.type === "tags") {
        (sec.categories || []).forEach(cat => {
          const label = cat.label || cat.name || "Skills";
          const tags = cat.tags || [];
          if (!tags.length) return;
          html += `
            <div class="p3d-card">
              <h4>${safeParseMarkdown(label)}</h4>
              <div class="p3d-skill-chips">
                ${tags.map(t => `<span class="p3d-skill-chip">${safeParseMarkdown(t)}</span>`).join("")}
              </div>
            </div>
          `;
        });
      } else {
        const isPara = sec.style?.displayMode === "paragraph";
        (sec.items || []).forEach(item => {
          const hl = (item.highlights || []).filter(h => h && h.trim());
          const hasHdr = item.title || item.duration;
          const hasSub = item.subtitle || item.location;

          let bodyHtml = "";
          if (hl.length > 0) {
            bodyHtml = isPara
              ? hl.map(h => `<p class="p3d-card-para">${safeParseMarkdown(h)}</p>`).join("")
              : `<ul class="p3d-card-bullets">${hl.map(h => `<li>${safeParseMarkdown(h)}</li>`).join("")}</ul>`;
          }

          html += `
            <div class="p3d-card">
              ${hasHdr ? `<div class="p3d-card-top"><h4>${safeParseMarkdown(item.title || "")}</h4>${item.duration ? `<span class="p3d-card-date">${safeParseMarkdown(item.duration)}</span>` : ""}</div>` : ""}
              ${hasSub ? `<div class="p3d-card-sub"><span>${safeParseMarkdown(item.subtitle || "")}</span><span>${safeParseMarkdown(item.location || "")}</span></div>` : ""}
              ${bodyHtml}
            </div>
          `;
        });
      }
    }

    bodyEl.innerHTML = html;
    drawer.classList.add("active");

    const copyBtn = document.getElementById("btn-p3d-copy-email");
    if (copyBtn && window.resumeData?.personal?.email) {
      copyBtn.addEventListener("click", () => {
        navigator.clipboard?.writeText(window.resumeData.personal.email).catch(() => {});
        copyBtn.innerHTML = '<i class="fa-solid fa-check"></i> Copied!';
        setTimeout(() => { copyBtn.innerHTML = '<i class="fa-solid fa-copy"></i> Copy Email'; }, 1600);
      });
    }
  }

  function stepZone(delta) {
    if (zones.length === 0) return;
    const curIdx = zones.findIndex(z => z.id === activeZoneId);
    const nextIdx = curIdx === -1 ? 0 : (curIdx + delta + zones.length) % zones.length;
    teleportToZone(zones[nextIdx]);
  }

  function showToast(emoji, text) {
    const stack = document.getElementById("g3d-toast-stack");
    if (!stack) return;
    const el = document.createElement("div");
    el.className = "p3d-toast";
    el.innerHTML = `<span>${emoji}</span><span>${escText(text)}</span>`;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s ease";
      setTimeout(() => el.remove(), 260);
    }, 2800);
  }

  function showCelebration(text) {
    const el = document.getElementById("strike-overlay");
    if (!el) return;
    el.textContent = text;
    el.classList.add("show");
    setTimeout(() => el.classList.remove("show"), 1800);
  }

  // ---------------------------------------------------------------------------
  // ACTIONS & EFFECTS (Jump, Honk Shockwave, Warm Dust/Confetti)
  // ---------------------------------------------------------------------------
  function triggerJump() {
    ensureAudio();
    dismissWelcome();
    if (!rover.isGrounded) return;
    rover.vy = rover.jumpVel;
    rover.isGrounded = false;
    sfxJump();
    spawnDust(new THREE.Vector3(rover.x, rover.y + 0.2, rover.z), 0xfaf5ec, 7);
  }

  function triggerHonk() {
    ensureAudio();
    dismissWelcome();
    if (rover.hornCooldown > 0) return;
    rover.hornCooldown = 26;
    sfxHorn();
    cameraShake = Math.max(cameraShake, 0.12);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1.3, 32),
      new THREE.MeshBasicMaterial({ color: 0xfaf5ec, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(rover.x, rover.y + 0.3, rover.z);
    scene.add(ring);
    shockwaves.push({ mesh: ring, scale: 1, life: 22, maxLife: 22 });

    // Gentle outward shockwave nudges nearby skill blocks, soccer ball & bowling ball!
    const rad = 8.5;
    skillBlocks.forEach(b => {
      const dx = b.mesh.position.x - rover.x;
      const dz = b.mesh.position.z - rover.z;
      const d = Math.hypot(dx, dz);
      if (d < rad && d > 0.01) {
        const f = (1 - d / rad) * 0.42;
        b.vx += (dx / d) * f;
        b.vz += (dz / d) * f;
        b.vy += 0.22;
        b.rx = (Math.random() - 0.5) * 0.22;
        b.rz = (Math.random() - 0.5) * 0.22;
        b.awake = true;
      }
    });

    if (soccer.ball) {
      const dx = soccer.ball.position.x - rover.x;
      const dz = soccer.ball.position.z - rover.z;
      const d = Math.hypot(dx, dz);
      if (d < rad && d > 0.01) {
        const f = (1 - d / rad) * 0.6;
        soccer.ballVel.x += (dx / d) * f;
        soccer.ballVel.z += (dz / d) * f;
        soccer.ballVel.y += 0.24;
      }
    }

    if (bowling.ball) {
      const dx = bowling.ball.position.x - rover.x;
      const dz = bowling.ball.position.z - rover.z;
      const d = Math.hypot(dx, dz);
      if (d < rad && d > 0.01) {
        const f = (1 - d / rad) * 0.55;
        bowling.ballVel.x += (dx / d) * f;
        bowling.ballVel.z += (dz / d) * f;
      }
    }
  }

  function spawnDust(pos, colors, count = 8) {
    const pal = Array.isArray(colors) ? colors : [colors, 0xf2e6d5];
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: pal[i % pal.length], transparent: true, opacity: 0.9 });
      const m = new THREE.Mesh(sharedParticleGeo, mat);
      m.position.copy(pos);
      scene.add(m);
      particles.push({
        mesh: m,
        vx: (Math.random() - 0.5) * 0.24,
        vy: 0.08 + Math.random() * 0.2,
        vz: (Math.random() - 0.5) * 0.24,
        life: 28 + Math.floor(Math.random() * 18),
        maxLife: 46
      });
    }
  }

  function spawnConfetti(pos, count = 32) {
    spawnDust(pos, [0xd9534f, 0xeab308, 0x4d9454, 0xfaf5ec, 0x3b82f6], count);
  }

  // ---------------------------------------------------------------------------
  // MAIN GAME LOOP
  // ---------------------------------------------------------------------------
  function animate(now) {
    if (!isGameActive) return;
    animationFrameId = requestAnimationFrame(animate);

    const dt = Math.min(2.2, Math.max(0.4, ((now - lastTime) || 16.6) / 16.667));
    lastTime = now;
    const time = now * 0.001;

    updateRover(dt, time);
    updateAtmosphere(time);
    updateSkillBlocks(dt);
    updateBowling(dt);
    updateSoccer(dt);
    updateStunt(time);
    updateZonesAndContext();
    updateParticles(dt);
    updateCamera(dt);
    renderMinimap();

    renderer.render(scene, camera);
  }

  function getStuntRampY(x, z) {
    if (
      Math.abs(x - stunt.x) <= stunt.width / 2 + 0.45 &&
      z >= stunt.z &&
      z <= stunt.z + stunt.length
    ) {
      return ((z - stunt.z) / stunt.length) * stunt.height + 0.18;
    }
    return 0;
  }

  function updateRover(dt, time) {
    if (!rover.group) return;
    if (rover.hornCooldown > 0) rover.hornCooldown -= dt;

    const boosting = keys.shift && (keys.w || Math.abs(rover.speed) > 0.1);
    const maxS = boosting ? rover.boostSpeed : rover.maxSpeed;

    if (keys.w) {
      rover.speed += (boosting ? rover.accel * 1.65 : rover.accel) * dt;
    } else if (keys.s) {
      rover.speed -= rover.accel * 1.25 * dt;
    } else {
      rover.speed *= Math.pow(rover.friction, dt);
      if (Math.abs(rover.speed) < 0.002) rover.speed = 0;
    }

    rover.speed = Math.max(-rover.maxSpeed * 0.65, Math.min(maxS, rover.speed));

    // Boost flame & warm tire dust puffs
    rover.boostCones.forEach(c => {
      c.visible = boosting;
      if (boosting) c.scale.y = 0.75 + Math.random() * 0.55;
    });
    if ((boosting || (Math.abs(rover.steerAngle) > 0.32 && Math.abs(rover.speed) > 0.22)) && rover.isGrounded && Math.random() < 0.38) {
      const bx = rover.x - Math.sin(rover.yaw) * 1.65;
      const bz = rover.z - Math.cos(rover.yaw) * 1.65;
      spawnDust(new THREE.Vector3(bx, rover.y + 0.25, bz), boosting ? [0xf59e0b, 0xfaf5ec] : [0xe7d6c1], 1);
    }

    rover.brakeLights.forEach(b => b.material.color.setHex(keys.s ? 0xff4444 : 0x991b1b));

    // Smooth responsive steering
    const steerIn = (keys.a ? 1 : 0) - (keys.d ? 1 : 0);
    rover.steerAngle += (steerIn * 0.52 - rover.steerAngle) * 0.2 * dt;

    if (Math.abs(rover.speed) > 0.006) {
      const sign = rover.speed >= 0 ? 1 : -1;
      const rate = 0.052 * Math.min(1, Math.abs(rover.speed) / 0.14);
      rover.yaw += steerIn * rate * sign * dt;
    }

    const prevRampY = getStuntRampY(rover.x, rover.z);
    rover.vx = Math.sin(rover.yaw) * rover.speed;
    rover.vz = Math.cos(rover.yaw) * rover.speed;

    let nx = rover.x + rover.vx * dt;
    let nz = rover.z + rover.vz * dt;

    // Gentle outer circular boundary
    const rDist = Math.hypot(nx, nz);
    if (rDist > WORLD_RADIUS) {
      nx = (nx / rDist) * WORLD_RADIUS;
      nz = (nz / rDist) * WORLD_RADIUS;
      rover.speed *= -0.3;
    }

    // Solid architectural colliders
    for (let i = 0; i < staticColliders.length; i++) {
      const c = staticColliders[i];
      const dx = nx - c.x;
      const dz = nz - c.z;
      const d = Math.hypot(dx, dz);
      const minD = c.r + 1.15;
      if (d < minD && d > 0.001) {
        nx = c.x + (dx / d) * minD;
        nz = c.z + (dz / d) * minD;
        rover.speed *= 0.4;
      }
    }

    // Stunt ramp crest launch + distance jump tracker!
    const nextRampY = getStuntRampY(nx, nz);
    if (prevRampY > stunt.height * 0.72 && nextRampY === 0 && rover.isGrounded && rover.speed > 0.18) {
      rover.vy = Math.min(0.46, rover.speed * 0.8);
      rover.isGrounded = false;
      stunt.inJump = true;
      stunt.launchPos = { x: nx, z: nz };
      sfxJump();
      cameraShake = 0.12;
    }

    if (!rover.isGrounded) rover.vy -= 0.013 * dt;
    let ny = rover.y + rover.vy * dt;

    if (ny <= nextRampY) {
      if (!rover.isGrounded && rover.vy < -0.14) {
        spawnDust(new THREE.Vector3(nx, nextRampY + 0.15, nz), 0xf2e6d5, 7);
        rover.pitchTilt = -0.1;

        // Measure Stunt Jump landing distance!
        if (stunt.inJump && stunt.launchPos) {
          const distM = Math.round(Math.hypot(nx - stunt.launchPos.x, nz - stunt.launchPos.z));
          stunt.inJump = false;
          if (distM >= 8) {
            const isRecord = distM > stunt.bestJumpM;
            if (isRecord) stunt.bestJumpM = distM;
            showCelebration(`${distM}m JUMP!`);
            if (isRecord) {
              sfxCelebrate();
              spawnConfetti(new THREE.Vector3(nx, 2.2, nz), 30);
              showToast("🚀", `New Stunt Record: ${distM} meters!`);
            }
          }
        }
      }
      ny = nextRampY;
      rover.vy = 0;
      rover.isGrounded = true;
    } else if (ny > nextRampY + 0.08) {
      rover.isGrounded = false;
    }

    rover.x = nx; rover.y = ny; rover.z = nz;

    const rampSlope = (nextRampY > 0 && rover.isGrounded)
      ? -Math.atan2(stunt.height, stunt.length) * Math.cos(rover.yaw)
      : 0;
    const accelTilt = (keys.w ? -0.045 : (keys.s ? 0.045 : 0)) + (boosting ? -0.035 : 0);
    const airTilt = !rover.isGrounded ? -rover.vy * 0.42 : 0;
    rover.pitchTilt += ((rampSlope + accelTilt + airTilt) - rover.pitchTilt) * 0.18 * dt;

    const targetRoll = -steerIn * Math.min(1, Math.abs(rover.speed) / 0.25) * 0.1;
    rover.rollTilt += (targetRoll - rover.rollTilt) * 0.18 * dt;

    rover.group.position.set(rover.x, rover.y, rover.z);
    rover.group.rotation.y = rover.yaw;
    rover.chassis.rotation.x = rover.pitchTilt;
    rover.chassis.rotation.z = rover.rollTilt;

    rover.wheelSpin += (rover.speed / 0.45) * dt;
    rover.wheels.forEach(w => { w.rotation.x = rover.wheelSpin; });
    rover.frontPivots.forEach(p => { p.rotation.y = rover.steerAngle; });
    if (rover.antenna) {
      rover.antenna.rotation.x = -rover.speed * 1.15 + Math.sin(time * 8) * 0.05;
      rover.antenna.rotation.z = steerIn * 0.24;
    }

    const speedEl = document.getElementById("g3d-speed-val");
    if (speedEl) speedEl.textContent = String(Math.round(Math.abs(rover.speed) * 190));
  }

  function updateAtmosphere(time) {
    animObjects.forEach(o => {
      if (o.spinY) o.mesh.rotation.y += o.spinY;
      if (o.bobAmp) o.mesh.position.y = o.baseY + Math.sin(time * o.bobSpeed) * o.bobAmp;
    });
    clouds.forEach(c => {
      c.mesh.position.x += c.speed;
      if (c.mesh.position.x > 85) c.mesh.position.x = -85;
    });
    flags.forEach((f, idx) => {
      f.rotation.y = Math.sin(time * 4 + idx) * 0.28;
    });
  }

  function updateSkillBlocks(dt) {
    skillBlocks.forEach(b => {
      const dx = b.mesh.position.x - rover.x;
      const dz = b.mesh.position.z - rover.z;
      const dy = Math.abs(b.mesh.position.y - (rover.y + 0.85));
      const d = Math.hypot(dx, dz);
      if (d < 1.9 && dy < 1.4 && Math.abs(rover.speed) > 0.03) {
        const push = Math.max(0.2, Math.abs(rover.speed) * 1.2);
        const nx = d > 0.01 ? dx / d : Math.sin(rover.yaw);
        const nz = d > 0.01 ? dz / d : Math.cos(rover.yaw);
        b.vx = nx * push + rover.vx * 0.35;
        b.vz = nz * push + rover.vz * 0.35;
        b.vy = 0.14 + Math.random() * 0.12;
        b.rx = (Math.random() - 0.5) * 0.2;
        b.rz = (Math.random() - 0.5) * 0.2;
        b.awake = true;
        sfxTap();
      }

      if (b.awake) {
        b.mesh.position.x += b.vx * dt;
        b.mesh.position.y += b.vy * dt;
        b.mesh.position.z += b.vz * dt;
        b.mesh.rotation.x += b.rx * dt;
        b.mesh.rotation.z += b.rz * dt;
        b.vy -= 0.013 * dt;
        if (b.mesh.position.y < 0.72) {
          b.mesh.position.y = 0.72;
          b.vy *= -0.35;
          b.vx *= 0.86;
          b.vz *= 0.86;
          b.rx *= 0.82;
          b.rz *= 0.82;
          if (Math.abs(b.vx) + Math.abs(b.vz) + Math.abs(b.vy) < 0.01) {
            b.vx = b.vy = b.vz = b.rx = b.rz = 0;
            b.awake = false;
          }
        }
      }
    });
  }

  function updateBowling(dt) {
    const ball = bowling.ball;
    if (!ball) return;

    const dx = ball.position.x - rover.x;
    const dz = ball.position.z - rover.z;
    const d = Math.hypot(dx, dz);
    if (d < 1.9 && rover.y < 1.5) {
      const push = Math.max(0.32, Math.abs(rover.speed) * 1.45);
      const nx = d > 0.01 ? dx / d : 0;
      const nz = d > 0.01 ? dz / d : 1;
      bowling.ballVel.x = nx * push * 0.5;
      bowling.ballVel.z = Math.max(0.28, nz * push);
      sfxTap();
    }

    if (Math.hypot(bowling.ballVel.x, bowling.ballVel.z) > 0.005) {
      ball.position.x += bowling.ballVel.x * dt;
      ball.position.z += bowling.ballVel.z * dt;
      ball.rotation.x += (bowling.ballVel.z / bowling.ballRadius) * dt;
      ball.rotation.z -= (bowling.ballVel.x / bowling.ballRadius) * dt;

      const relX = ball.position.x - bowling.x;
      if (Math.abs(relX) > 2.8) {
        ball.position.x = bowling.x + Math.sign(relX) * 2.8;
        bowling.ballVel.x *= -0.5;
      }
      bowling.ballVel.x *= Math.pow(0.985, dt);
      bowling.ballVel.z *= Math.pow(0.992, dt);

      bowling.pins.forEach(pin => {
        if (pin.toppled) return;
        const pdx = pin.pivot.position.x - ball.position.x;
        const pdz = pin.pivot.position.z - ball.position.z;
        if (Math.hypot(pdx, pdz) < bowling.ballRadius + 0.42) {
          topplePin(pin, pdx * 0.35 + bowling.ballVel.x * 0.4, bowling.ballVel.z * 0.55);
        }
      });

      if (ball.position.z > bowling.z + 15.1) {
        bowling.ballVel.x = bowling.ballVel.z = 0;
        ball.position.z = bowling.z + 15.1;
        if (!bowling.resetPending) {
          bowling.resetPending = true;
          setTimeout(() => {
            if (isGameActive && bowling.ball) {
              bowling.ball.position.set(bowling.ballStart.x, bowling.ballStart.y, bowling.ballStart.z);
              bowling.ballVel = { x: 0, z: 0 };
              bowling.resetPending = false;
            }
          }, 1500);
        }
      }
    }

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
        if (Math.hypot(dx2, dz2) < 0.75) {
          topplePin(b, dx2 * 0.3 + a.vx * 0.5, dz2 * 0.3 + a.vz * 0.5);
        }
      }
    }
  }

  function topplePin(pin, vx, vz) {
    pin.toppled = true;
    pin.vx = vx; pin.vz = vz;
    pin.vrx = 0.14; pin.vrz = (Math.random() - 0.5) * 0.1;
    bowling.pinsDown++;
    sfxPin();

    if (bowling.pinsDown === bowling.pins.length) {
      bowling.strikes++;
      showCelebration("STRIKE!");
      sfxCelebrate();
      spawnConfetti(new THREE.Vector3(bowling.x, 2.5, bowling.z + 10), 36);
      showToast("🎳", `Strike! (${bowling.strikes} total)`);
    }
  }

  function updateSoccer(dt) {
    const ball = soccer.ball;
    if (!ball) return;
    if (soccer.goalCooldown > 0) soccer.goalCooldown -= dt;

    const dx = ball.position.x - rover.x;
    const dz = ball.position.z - rover.z;
    const d = Math.hypot(dx, dz);
    if (d < soccer.ballRadius + 1.25 && rover.y < 1.8) {
      const kick = Math.max(0.24, Math.abs(rover.speed) * 1.6);
      const nx = d > 0.01 ? dx / d : Math.sin(rover.yaw);
      const nz = d > 0.01 ? dz / d : Math.cos(rover.yaw);
      soccer.ballVel.x = nx * kick + rover.vx * 0.35;
      soccer.ballVel.z = nz * kick + rover.vz * 0.35;
      soccer.ballVel.y = Math.min(0.32, kick * 0.42);
      sfxTap();
    }

    ball.position.x += soccer.ballVel.x * dt;
    ball.position.y += soccer.ballVel.y * dt;
    ball.position.z += soccer.ballVel.z * dt;
    soccer.ballVel.y -= 0.012 * dt;

    if (ball.position.y < soccer.ballRadius + 0.08) {
      ball.position.y = soccer.ballRadius + 0.08;
      if (Math.abs(soccer.ballVel.y) > 0.04) soccer.ballVel.y *= -0.58;
      else soccer.ballVel.y = 0;
      soccer.ballVel.x *= Math.pow(0.975, dt);
      soccer.ballVel.z *= Math.pow(0.975, dt);
    }

    ball.rotation.x += (soccer.ballVel.z / soccer.ballRadius) * dt;
    ball.rotation.z -= (soccer.ballVel.x / soccer.ballRadius) * dt;

    const inX = Math.abs(ball.position.x - soccer.x) < 3.3;
    const inZ = Math.abs(ball.position.z - soccer.z) > soccer.halfL - 0.6;
    if (inX && inZ && soccer.goalCooldown <= 0) {
      soccer.goals++;
      soccer.goalCooldown = 90;
      showCelebration("GOOOAL!");
      sfxCelebrate();
      cameraShake = 0.2;
      spawnConfetti(ball.position.clone().add(new THREE.Vector3(0, 2, 0)), 40);
      showToast("⚽", `Goal scored! (${soccer.goals} total)`);
      setTimeout(() => { if (isGameActive) resetSoccer(); }, 1500);
    }

    const minX = soccer.x - soccer.halfW - 2.5, maxX = soccer.x + soccer.halfW + 2.5;
    const minZ = soccer.z - soccer.halfL - 2.5, maxZ = soccer.z + soccer.halfL + 2.5;
    if (ball.position.x < minX) { ball.position.x = minX; soccer.ballVel.x *= -0.7; }
    if (ball.position.x > maxX) { ball.position.x = maxX; soccer.ballVel.x *= -0.7; }
    if (ball.position.z < minZ) { ball.position.z = minZ; soccer.ballVel.z *= -0.7; }
    if (ball.position.z > maxZ) { ball.position.z = maxZ; soccer.ballVel.z *= -0.7; }
  }

  function updateStunt(time) {
    if (stunt.hoopCooldown > 0) stunt.hoopCooldown--;
    stunt.hoops.forEach((hp, i) => {
      hp.mesh.rotation.z = time * (1.2 + i * 0.3);
      const d = Math.hypot(rover.x - hp.x, (rover.y + 0.9) - hp.y, rover.z - hp.z);
      if (d < 3.8 && stunt.hoopCooldown <= 0) {
        stunt.hoopCooldown = 50;
        sfxChime();
        spawnConfetti(new THREE.Vector3(hp.x, hp.y, hp.z), 20);
      }
    });
  }

  function updateZonesAndContext() {
    // 1. Check Resume Pavilion Pads
    let foundZone = null;
    let bestD = Infinity;
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      const d = Math.hypot(z.x - rover.x, z.z - rover.z);
      if (d < z.radius && d < bestD) {
        bestD = d;
        foundZone = z;
      }
    }

    if (foundZone) {
      if (foundZone.id !== activeZoneId) {
        activeZoneId = foundZone.id;
        markZoneVisited(foundZone);
        if (manuallyClosedZoneId !== foundZone.id) {
          openSectionDrawer(foundZone.id);
        }
      }
    } else if (activeZoneId !== null) {
      activeZoneId = null;
      manuallyClosedZoneId = null;
      document.getElementById("hud-details")?.classList.remove("active");
      document.querySelectorAll(".p3d-menu-item[data-zone-id]").forEach(b => b.classList.remove("active"));
    }

    // 2. Contextual Bottom Bar Hint (clean, helpful, zero clutter!)
    const hintEl = document.getElementById("ticker-text");
    const resetBtn = document.getElementById("btn-minigame-reset");
    if (!hintEl || !resetBtn) return;

    const nearBowling = Math.abs(rover.x - bowling.x) < 12 && rover.z > 26 && rover.z < 66;
    const nearSoccer = Math.abs(rover.x - soccer.x) < 16 && Math.abs(rover.z - soccer.z) < 19;
    const nearStunt = Math.abs(rover.x - stunt.x) < 12 && rover.z > 24 && rover.z < 72;
    const nearSkills = foundZone && foundZone.isSkills;

    if (nearBowling) {
      activeContext = "bowling";
      hintEl.innerHTML = `<b>Timber Bowling</b> · Pins knocked: <b>${bowling.pinsDown}/10</b> · Ram the ball or press <b>H</b>`;
      resetBtn.style.display = "inline-flex";
      resetBtn.innerHTML = '<i class="fa-solid fa-rotate-right"></i> Re-rack';
    } else if (nearSoccer) {
      activeContext = "soccer";
      hintEl.innerHTML = `<b>Soccer Pitch</b> · Goals: <b>${soccer.goals}</b> · Kick the ball into either goal`;
      resetBtn.style.display = "inline-flex";
      resetBtn.innerHTML = '<i class="fa-solid fa-rotate-right"></i> Reset Ball';
    } else if (nearStunt) {
      activeContext = "stunt";
      hintEl.innerHTML = `<b>Stunt Jump</b> · Best: <b>${stunt.bestJumpM}m</b> · Hold <b>Shift</b> up the ramp!`;
      resetBtn.style.display = "inline-flex";
      resetBtn.innerHTML = '<i class="fa-solid fa-rocket"></i> Line Up';
    } else if (nearSkills && skillBlocks.length > 0) {
      activeContext = "skills";
      hintEl.innerHTML = `<b>Skill Blocks</b> · Drive through the blocks to scatter them!`;
      resetBtn.style.display = "inline-flex";
      resetBtn.innerHTML = '<i class="fa-solid fa-rotate-right"></i> Restack';
    } else {
      activeContext = null;
      hintEl.innerHTML = `Drive with <b>WASD</b> · <b>Shift</b> Boost · <b>Space</b> Jump · <b>H</b> Honk · <b>Drag</b> Camera`;
      resetBtn.style.display = "none";
    }
  }

  function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.vy -= 0.009 * dt;
      p.life -= dt;
      p.mesh.material.opacity = Math.max(0, p.life / p.maxLife);
      p.mesh.rotation.x += 0.08;
      if (p.life <= 0) {
        scene.remove(p.mesh);
        p.mesh.material.dispose();
        particles.splice(i, 1);
      }
    }

    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const s = shockwaves[i];
      s.scale += 0.42 * dt;
      s.life -= dt;
      s.mesh.scale.set(s.scale, s.scale, 1);
      s.mesh.material.opacity = Math.max(0, s.life / s.maxLife);
      if (s.life <= 0) {
        scene.remove(s.mesh);
        s.mesh.geometry.dispose();
        s.mesh.material.dispose();
        shockwaves.splice(i, 1);
      }
    }
  }

  function updateCamera(dt) {
    if (!camera) return;

    if (!isDragging && Math.abs(rover.speed) > 0.04) {
      const desired = rover.yaw - Math.PI;
      let diff = desired - cam.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      cam.yaw += diff * 0.045 * dt;
    }

    const targetFov = (keys.shift && rover.speed > 0.36) ? 56 : 48;
    if (Math.abs(camera.fov - targetFov) > 0.1) {
      camera.fov += (targetFov - camera.fov) * 0.1;
      camera.updateProjectionMatrix();
    }

    cam.distance += (cam.targetDistance - cam.distance) * 0.12;
    const hDist = Math.cos(cam.pitch) * cam.distance;
    const vDist = Math.sin(cam.pitch) * cam.distance;

    const desiredPos = new THREE.Vector3(
      rover.x + Math.sin(cam.yaw) * hDist,
      Math.max(1.8, rover.y + 1.5 + vDist),
      rover.z + Math.cos(cam.yaw) * hDist
    );

    if (cameraShake > 0.005) {
      desiredPos.x += (Math.random() - 0.5) * cameraShake;
      desiredPos.y += (Math.random() - 0.5) * cameraShake;
      cameraShake *= 0.84;
    }

    camera.position.lerp(desiredPos, Math.min(1, 0.13 * dt));
    camera.lookAt(rover.x, rover.y + 1.25, rover.z);
  }

  // ---------------------------------------------------------------------------
  // CLEAN ARCHITECTURAL MINIMAP (Warm paper style, clickable to jump!)
  // ---------------------------------------------------------------------------
  function renderMinimap() {
    if (!minimapCtx || !minimapCanvas) return;
    const w = minimapCanvas.width;
    const h = minimapCanvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const scale = w / 150; // Covers [-75, +75] cleanly

    // Warm sand paper background
    minimapCtx.fillStyle = "#f2e7d7";
    minimapCtx.fillRect(0, 0, w, h);

    // Loop road & cross avenues
    minimapCtx.strokeStyle = "#d9cbb8";
    minimapCtx.lineWidth = 4;
    minimapCtx.beginPath();
    minimapCtx.arc(cx, cy, 32.5 * scale, 0, Math.PI * 2);
    minimapCtx.stroke();

    minimapCtx.beginPath();
    minimapCtx.moveTo(cx, cy - 35 * scale);
    minimapCtx.lineTo(cx, cy + 35 * scale);
    minimapCtx.moveTo(cx - 35 * scale, cy);
    minimapCtx.lineTo(cx + 35 * scale, cy);
    minimapCtx.stroke();

    // Playgrounds (South)
    minimapCtx.fillStyle = "#4d9454"; // Soccer
    minimapCtx.fillRect(cx + (soccer.x - soccer.halfW) * scale, cy + (soccer.z - soccer.halfL) * scale, soccer.halfW * 2 * scale, soccer.halfL * 2 * scale);

    minimapCtx.fillStyle = "#c79a6b"; // Bowling
    minimapCtx.fillRect(cx + (bowling.x - 4) * scale, cy + (bowling.z - 12) * scale, 8 * scale, 28 * scale);

    minimapCtx.fillStyle = "#eab308"; // Stunt Ramp
    minimapCtx.fillRect(cx + (stunt.x - 3.5) * scale, cy + stunt.z * scale, 7 * scale, 11 * scale);

    // Resume Zones
    zones.forEach(z => {
      minimapCtx.fillStyle = visitedSections.has(z.id) ? "#2f855a" : "#d9534f";
      minimapCtx.beginPath();
      minimapCtx.arc(cx + z.x * scale, cy + z.z * scale, 4, 0, Math.PI * 2);
      minimapCtx.fill();
    });

    // Rover Pointer
    const rx = cx + rover.x * scale;
    const rz = cy + rover.z * scale;
    minimapCtx.save();
    minimapCtx.translate(rx, rz);
    minimapCtx.rotate(-rover.yaw + Math.PI);
    minimapCtx.fillStyle = "#1c1917";
    minimapCtx.beginPath();
    minimapCtx.moveTo(0, -6.5);
    minimapCtx.lineTo(-4.2, 4.5);
    minimapCtx.lineTo(4.2, 4.5);
    minimapCtx.closePath();
    minimapCtx.fill();
    minimapCtx.restore();
  }

  // ---------------------------------------------------------------------------
  // EVENT LISTENERS & CLEAN TEARDOWN
  // ---------------------------------------------------------------------------
  function onKeyDown(e) {
    if (!isGameActive) return;
    ensureAudio();

    const k = e.key.toLowerCase();
    if (k === "w" || e.key === "ArrowUp")    { keys.w = true; dismissWelcome(); e.preventDefault(); }
    if (k === "s" || e.key === "ArrowDown")  { keys.s = true; dismissWelcome(); e.preventDefault(); }
    if (k === "a" || e.key === "ArrowLeft")  { keys.a = true; dismissWelcome(); e.preventDefault(); }
    if (k === "d" || e.key === "ArrowRight") { keys.d = true; dismissWelcome(); e.preventDefault(); }
    if (e.key === "Shift")                   { keys.shift = true; }
    if (e.key === " ")                       { keys.space = true; e.preventDefault(); triggerJump(); }
    if (k === "h")                           { triggerHonk(); }
    if (k === "r") {
      if (activeContext === "bowling") resetBowling();
      else if (activeContext === "soccer") { resetSoccer(); showToast("⚽", "Soccer ball reset!"); }
      else if (activeContext === "skills") restackSkillBlocks();
      else teleportRover(0, 5.5, Math.PI);
    }
    if (e.key === "Escape") {
      const menu = document.getElementById("p3d-jump-menu");
      if (menu && menu.classList.contains("open")) closeJumpMenu();
      else close3DResumeGame();
    }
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
    isDragging = true;
    prevPointer = { x: e.clientX, y: e.clientY };
    closeJumpMenu();
  }

  function onMouseMove(e) {
    if (!isDragging || !isGameActive) return;
    const dx = e.clientX - prevPointer.x;
    const dy = e.clientY - prevPointer.y;
    cam.yaw -= dx * 0.0055;
    cam.pitch = Math.max(0.16, Math.min(1.15, cam.pitch + dy * 0.0045));
    prevPointer = { x: e.clientX, y: e.clientY };
  }

  function onMouseUp() { isDragging = false; }

  function onWheel(e) {
    if (!isGameActive) return;
    if (e.target && e.target.id === "game3d-canvas") {
      e.preventDefault();
      cam.targetDistance = Math.max(7.5, Math.min(28, cam.targetDistance + e.deltaY * 0.012));
    }
  }

  function onMinimapClick(e) {
    if (!minimapCanvas || !isGameActive) return;
    ensureAudio();
    dismissWelcome();
    const rect = minimapCanvas.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    const wx = Math.max(-72, Math.min(72, (nx - 0.5) * 150));
    const wz = Math.max(-72, Math.min(72, (ny - 0.5) * 150));
    teleportRover(wx, wz, rover.yaw);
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

  function onToggleMap() { document.getElementById("p3d-jump-menu")?.classList.toggle("open"); }
  function onCycleMood() { ensureAudio(); applyMood(moodIdx + 1); }
  function onStartDriving() { ensureAudio(); dismissWelcome(); }
  function onGuidedTour() {
    ensureAudio();
    dismissWelcome();
    const firstResume = zones.find(z => z.id !== "personal") || zones[0];
    if (firstResume) teleportToZone(firstResume);
  }
  function onIdentityClick() {
    dismissWelcome();
    const pZone = zones.find(z => z.id === "personal");
    if (pZone) teleportToZone(pZone);
  }
  function onCloseDrawer() {
    manuallyClosedZoneId = activeZoneId;
    document.getElementById("hud-details")?.classList.remove("active");
  }
  function onDrawerPrev() { stepZone(-1); }
  function onDrawerNext() { stepZone(1); }
  function onCenterClick() { dismissWelcome(); teleportRover(0, 5.5, Math.PI); }
  function onContextReset() {
    if (activeContext === "bowling") resetBowling();
    else if (activeContext === "soccer") { resetSoccer(); showToast("⚽", "Ball reset to kickoff"); }
    else if (activeContext === "stunt") teleportRover(0, 24, 0);
    else if (activeContext === "skills") restackSkillBlocks();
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
    if (minimapCanvas) minimapCanvas.addEventListener("click", onMinimapClick);

    document.getElementById("btn-toggle-map")?.addEventListener("click", onToggleMap);
    document.getElementById("btn-cycle-theme")?.addEventListener("click", onCycleMood);
    document.getElementById("btn-start-driving")?.addEventListener("click", onStartDriving);
    document.getElementById("btn-guided-tour")?.addEventListener("click", onGuidedTour);
    document.getElementById("g3d-identity-pill")?.addEventListener("click", onIdentityClick);
    document.getElementById("btn-close-drawer")?.addEventListener("click", onCloseDrawer);
    document.getElementById("btn-drawer-prev")?.addEventListener("click", onDrawerPrev);
    document.getElementById("btn-drawer-next")?.addEventListener("click", onDrawerNext);
    document.getElementById("btn-action-reset")?.addEventListener("click", onCenterClick);
    document.getElementById("btn-minigame-reset")?.addEventListener("click", onContextReset);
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
    if (minimapCanvas) minimapCanvas.removeEventListener("click", onMinimapClick);

    document.getElementById("btn-toggle-map")?.removeEventListener("click", onToggleMap);
    document.getElementById("btn-cycle-theme")?.removeEventListener("click", onCycleMood);
    document.getElementById("btn-start-driving")?.removeEventListener("click", onStartDriving);
    document.getElementById("btn-guided-tour")?.removeEventListener("click", onGuidedTour);
    document.getElementById("g3d-identity-pill")?.removeEventListener("click", onIdentityClick);
    document.getElementById("btn-close-drawer")?.removeEventListener("click", onCloseDrawer);
    document.getElementById("btn-drawer-prev")?.removeEventListener("click", onDrawerPrev);
    document.getElementById("btn-drawer-next")?.removeEventListener("click", onDrawerNext);
    document.getElementById("btn-action-reset")?.removeEventListener("click", onCenterClick);
    document.getElementById("btn-minigame-reset")?.removeEventListener("click", onContextReset);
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
    if (sharedParticleGeo) { sharedParticleGeo.dispose(); sharedParticleGeo = null; }
    if (renderer) renderer.dispose();
    scene = null; camera = null; renderer = null;
    rover.group = null; rover.chassis = null;
    zones = []; skillBlocks = []; particles = []; shockwaves = []; staticColliders = []; animObjects = [];
  }

  function disposeMat(mat) {
    if (!mat) return;
    if (mat.map) mat.map.dispose();
    mat.dispose();
  }

  document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("btnPlay3D")?.addEventListener("click", window.start3DResumeGame);
    document.getElementById("btnPlay3DToolbar")?.addEventListener("click", window.start3DResumeGame);
  });
})();
