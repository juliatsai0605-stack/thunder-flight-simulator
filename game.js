/* =========================================================
   雷雨飛行模擬器 — game.js（Three.js r128）
   單一檔案自包含；飛機 nose 朝 local -Z，group rotation order 'YXZ'
   ========================================================= */
(function () {
  'use strict';

  // ---------- 狀態 ----------
  var state = {
    mode: 'start',        // start | playing | paused | crashed
    speed: 0,             // m/s
    targetSpeed: 55,
    baseSpeed: 55,
    boostSpeed: 105,
    pitchRateMax: 1.05,   // rad/s
    maxBank: 1.15,        // rad (~66°)
    turnFactor: 0.95,     // banked-turn gain
    stallPitch: 0.9,      // nose-up beyond this at low speed → auto drop
    time: 0,              // flight seconds
    maxAlt: 0,
    distance: 0,          // meters traveled (for stats)
    lastPos: null,
    nextStrikeIn: rand(2.5, 6),   // lightning timer (s)
    strikeFlashT: 0,      // screen flash decay
    audioCtx: null,
    engineNodes: null,
    muted: false,
    keys: {}
  };

  function rand(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  // ---------- DOM ----------
  var hudSpeed = document.getElementById('speed');
  var hudAlt = document.getElementById('alt');
  var hudHdg = document.getElementById('hdg');
  var hudBoost = document.getElementById('boost');
  var flashEl = document.getElementById('flash');
  var startOverlay = document.getElementById('startOverlay');
  var crashOverlay = document.getElementById('crashOverlay');
  var pauseOverlay = document.getElementById('pauseOverlay');
  var errEl = document.getElementById('err');
  var statTime = document.getElementById('statTime');
  var statAlt = document.getElementById('statAlt');

  // ---------- Three.js 基本設定 ----------
  var scene, camera, renderer, clock;
  try {
    if (typeof THREE === 'undefined') throw new Error('Three.js 未載入（vendor/three.min.js 缺失？）');
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x11151f);
    scene.fog = new THREE.Fog(0x11151f, 120, 950);

    camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.5, 3000);
    camera.position.set(0, 8, 14);

    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    document.body.appendChild(renderer.domElement);

    clock = new THREE.Clock();
  } catch (e) {
    errEl.style.display = 'block';
    errEl.textContent = '無法啟動 3D 場景：' + e.message;
    return; // 停止執行其餘程式碼
  }

  // ---------- 燈光（陰沉雷雨天） ----------
  var ambient = new THREE.AmbientLight(0x8fa3c4, 0.55);
  scene.add(ambient);
  var sun = new THREE.DirectionalLight(0xbfd0e8, 0.85);
  sun.position.set(-120, 180, -60);
  scene.add(sun);
  // 閃電用的點光源（平時關閉）
  var flashLight = new THREE.PointLight(0xfff2cc, 0, 900);
  flashLight.position.set(0, 200, 0);
  scene.add(flashLight);

  // ---------- 地面與網格 ----------
  var ground = new THREE.Mesh(
    new THREE.PlaneGeometry(2600, 2600),
    new THREE.MeshLambertMaterial({ color: 0x1c241f })
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  var grid = new THREE.GridHelper(2600, 52, 0x3a4a42, 0x27332c);
  grid.position.y = 0.15;
  scene.add(grid);

  // ---------- 遠處低山（視覺參考） ----------
  var hillsGroup = new THREE.Group();
  for (var i = 0; i < 26; i++) {
    var ang = rand(0, Math.PI * 2);
    var dist = rand(320, 1150);
    var h = rand(18, 70);
    var r = rand(40, 110);
    var hill = new THREE.Mesh(
      new THREE.ConeGeometry(r, h, 7),
      new THREE.MeshLambertMaterial({ color: 0x232b26 })
    );
    hill.position.set(Math.cos(ang) * dist, h / 2 - 1, Math.sin(ang) * dist);
    hillsGroup.add(hill);
  }
  scene.add(hillsGroup);

  // ---------- 雲層（緩慢漂移） ----------
  var clouds = [];
  var cloudMat = new THREE.MeshLambertMaterial({ color: 0x262c38, transparent: true, opacity: 0.92 });
  for (var ci = 0; ci < 34; ci++) {
    var cGeo = new THREE.SphereGeometry(rand(28, 60), 10, 8);
    var cloud = new THREE.Mesh(cGeo, cloudMat);
    cloud.scale.y = rand(0.32, 0.45);
    cloud.position.set(rand(-950, 950), rand(175, 265), rand(-950, 950));
    clouds.push(cloud);
    scene.add(cloud);
  }

  
  // ---------- 飛機模型（nose 朝 local -Z） ----------
  var planeGroup = new THREE.Group();
  planeGroup.rotation.order = 'YXZ';   // yaw(Y) → pitch(X) → roll(Z)

  var matFuselage = new THREE.MeshLambertMaterial({ color: 0xe8e4da });
  var matWing = new THREE.MeshLambertMaterial({ color: 0xc0392b });
  var matDark = new THREE.MeshLambertMaterial({ color: 0x2a2f38 });
  var matCanopy = new THREE.MeshPhongMaterial({ color: 0x9fd8ff, emissive: 0x1c3a4d, shininess: 90, transparent: true, opacity: 0.85 });

  // 機身：圓柱沿 Z 軸（nose -Z）
  var fuselage = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.42, 4.6, 12), matFuselage);
  fuselage.rotation.x = Math.PI / 2;   // cylinder axis Y → Z
  planeGroup.add(fuselage);

  // 機鼻錐（朝 -Z）
  var nose = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.4, 12), matFuselage);
  nose.rotation.x = -Math.PI / 2;      // cone tip → -Z
  nose.position.z = -3.0;
  planeGroup.add(nose);

  // 主翼（橫向 X）
  var wing = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.18, 1.5), matWing);
  wing.position.set(0, -0.05, 0.35);
  planeGroup.add(wing);

  // 垂直尾翼（上）
  var tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.15, 1.05), matWing);
  tailFin.position.set(0, 0.62, 2.25);
  planeGroup.add(tailFin);

  // 水平尾翼（橫向）
  var hStab = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.14, 0.85), matWing);
  hStab.position.set(0, 0.18, 2.35);
  planeGroup.add(hStab);

  // 座艙（玻璃）
  var canopy = new THREE.Mesh(new THREE.SphereGeometry(0.62, 12, 10), matCanopy);
  canopy.scale.set(1.0, 0.72, 1.55);
  canopy.position.set(0, 0.5, -0.7);
  planeGroup.add(canopy);

  // 螺旋槳（機鼻前端，繞 Z 軸自轉）
  var propGroup = new THREE.Group();
  propGroup.position.set(0, 0, -3.75);
  var bladeMat = matDark;
  var blade1 = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.16, 0.08), bladeMat);
  var blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.5, 0.08), bladeMat);
  propGroup.add(blade1);
  propGroup.add(blade2);
  var hub = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), matDark);
  propGroup.add(hub);
  planeGroup.add(propGroup);

  scene.add(planeGroup);

  // 初始位置與朝向（北 = -Z）
  var startPos = new THREE.Vector3(0, 60, 0);
  planeGroup.position.copy(startPos);
  planeGroup.rotation.set(0, 0, 0);

  // ---------- 追蹤鏡頭（heading-only，避免 pitch/roll 抖動） ----------
  var camOffset = new THREE.Vector3();
  function updateCamera(dt) {
    var heading = planeGroup.rotation.y;   // yaw only (heading-only chase cam)
    // world forward of nose: rotate local (0,0,-1) by yaw about Y
    var f = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), heading);
    // camera sits behind the plane (tail side) and slightly above
    camOffset.copy(f).multiplyScalar(-13.5);   // opposite of forward = tail side
    camOffset.y = 4.2;
    var targetPos = new THREE.Vector3().copy(planeGroup.position).add(camOffset);
    // damped follow
    var k = 1 - Math.exp(-dt * 4.5);
    camera.position.lerp(targetPos, k);
    // look ahead along heading (not full pitch/roll) for stability
    var lookAt = new THREE.Vector3().copy(planeGroup.position).addScaledVector(f, 12);
    camera.lookAt(lookAt);
  }

  
  // ---------- 輸入處理 ----------
  var KEY_MAP = {
    KeyW: 'pitchUp', ArrowUp: 'pitchUp',
    KeyS: 'pitchDown', ArrowDown: 'pitchDown',
    KeyA: 'bankLeft', ArrowLeft: 'bankLeft',
    KeyD: 'bankRight', ArrowRight: 'bankRight'
  };

  window.addEventListener('keydown', function (e) {
    if (e.code === 'Escape') { togglePause(); e.preventDefault(); return; }
    if (e.code === 'KeyR') { restart(); e.preventDefault(); return; }
    if (e.code === 'KeyM') { toggleMute(); e.preventDefault(); return; }
    var action = KEY_MAP[e.code];
    if (action) { state.keys[action] = true; e.preventDefault(); }
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') { state.keys.boost = true; e.preventDefault(); }
  });
  window.addEventListener('keyup', function (e) {
    var action = KEY_MAP[e.code];
    if (action) { state.keys[action] = false; e.preventDefault(); }
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') { state.keys.boost = false; e.preventDefault(); }
  });
  window.addEventListener('blur', function () { state.keys = {}; });

  // ---------- 物理更新（每幀） ----------
  var _fwd = new THREE.Vector3();
  function updatePhysics(dt) {
    if (state.mode !== 'playing') return;

    state.time += dt;

    // --- pitch（抬頭/俯衝）---
    var pitchInput = 0;
    if (state.keys.pitchUp) pitchInput += 1;
    if (state.keys.pitchDown) pitchInput -= 1;
    planeGroup.rotation.x += pitchInput * state.pitchRateMax * dt;
    planeGroup.rotation.x = clamp(planeGroup.rotation.x, -1.35, 1.35);

    // --- roll（滾轉，自動回正）---
    var bankInput = 0;
    if (state.keys.bankLeft) bankInput += 1;   // rotation.z > 0 → 左翼下沉（向左滾）
    if (state.keys.bankRight) bankInput -= 1;  // rotation.z < 0 → 右翼下沉（向右滾）
    var targetRoll = bankInput * state.maxBank;
    var kRoll = 1 - Math.exp(-dt * 3.2);
    planeGroup.rotation.z += (targetRoll - planeGroup.rotation.z) * kRoll;

    // --- banked turn（帶轉彎）---
    planeGroup.rotation.y += Math.sin(planeGroup.rotation.z) * state.turnFactor * dt;

    // --- stall：抬頭過大且速度不足 → 自動低頭 ---
    if (planeGroup.rotation.x > state.stallPitch && state.speed < state.baseSpeed * 1.08) {
      planeGroup.rotation.x = Math.max(0, planeGroup.rotation.x - dt * 1.2);
    }

    // --- speed（加速/巡航）---
    state.targetSpeed = state.keys.boost ? state.boostSpeed : state.baseSpeed;
    var kSpeed = 1 - Math.exp(-dt * 0.8);
    state.speed += (state.targetSpeed - state.speed) * kSpeed;

    // --- position（沿 nose 方向前進）---
    _fwd.set(0, 0, -1).applyQuaternion(planeGroup.quaternion);
    planeGroup.position.addScaledVector(_fwd, state.speed * dt);

    // --- ceiling / ground crash ---
    if (planeGroup.position.y > 480) { planeGroup.position.y = 480; }
    if (planeGroup.position.y < 2.2) {
      planeGroup.position.y = 2.2;
      crash();
      return;
    }

    // --- stats ---
    var alt = Math.max(0, planeGroup.position.y - 2);
    if (alt > state.maxAlt) state.maxAlt = alt;
    if (state.lastPos) {
      state.distance += planeGroup.position.distanceTo(state.lastPos);
    }
    state.lastPos = planeGroup.position.clone();

    // --- propeller spin（隨速度）---
    propGroup.rotation.z += dt * (6 + state.speed * 0.55);
  }

  // ---------- crash / restart / pause ----------
  function crash() {
    if (state.mode !== 'playing') return;
    state.mode = 'crashed';
    statTime.textContent = Math.round(state.time) + 's';
    statAlt.textContent = Math.round(state.maxAlt) + 'm';
    crashOverlay.classList.remove('hidden');
  }

  function restart() {
    state.mode = 'playing';
    state.time = 0;
    state.maxAlt = 0;
    state.distance = 0;
    state.lastPos = null;
    state.speed = state.baseSpeed * 0.6;   // 起飛加速
    state.targetSpeed = state.baseSpeed;
    planeGroup.position.copy(startPos);
    planeGroup.rotation.set(0, 0, 0);
    // camera behind the nose (tail side = opposite of forward) at heading 0: f=(0,0,-1) → camPos z+13.5
    camera.position.set(planeGroup.position.x, planeGroup.position.y + 4.2, planeGroup.position.z + 13.5);
    // reset lightning bolts (part 4)
    clearBolts();
    state.nextStrikeIn = rand(2.5, 6);
    startOverlay.classList.add('hidden');
    crashOverlay.classList.add('hidden');
    pauseOverlay.classList.add('hidden');
    state.keys = {};
  }

  function togglePause() {
    if (state.mode === 'playing') {
      state.mode = 'paused';
      pauseOverlay.classList.remove('hidden');
    } else if (state.mode === 'paused') {
      state.mode = 'playing';
      pauseOverlay.classList.add('hidden');
    }
  }

  function toggleMute() {
    state.muted = !state.muted;
    if (state.engineNodes && state.engineNodes.masterGain) {
      state.engineNodes.masterGain.gain.value = state.muted ? 0 : 0.16;
    }
  }

  // ---------- overlay buttons ----------
  document.getElementById('startBtn').addEventListener('click', function () {
    initAudio();                       // part 4：使用者手勢後才建立 AudioContext
    state.mode = 'playing';
    startOverlay.classList.add('hidden');
    restart();                         // 重置狀態（含 overlays），但 mode 已是 playing
    state.mode = 'playing';
  });
  document.getElementById('restartBtn').addEventListener('click', function () { restart(); });

  
  // ---------- 閃電系統 ----------
  var bolts = [];   // { line, life }

  function clearBolts() {
    for (var i = 0; i < bolts.length; i++) {
      scene.remove(bolts[i].line);
      bolts[i].line.geometry.dispose();
      bolts[i].line.material.dispose();
    }
    bolts.length = 0;
  }

  function spawnLightning() {
    var targetX = planeGroup.position.x + rand(-350, 350);
    var targetZ = planeGroup.position.z + rand(-350, 350);
    var topY = rand(180, 240);
    var startPt = new THREE.Vector3(targetX + rand(-60, 60), topY, targetZ + rand(-60, 60));
    var endPt = new THREE.Vector3(targetX, 0, targetZ);
    var segs = Math.floor(rand(8, 13));
    var pts = [];
    for (var i = 0; i <= segs; i++) {
      var t = i / segs;
      var p = new THREE.Vector3().lerpVectors(startPt, endPt, t);
      if (i > 0 && i < segs) {
        var spread = (1 - t) * 25 + 5;   // 頂部偏移大、地面附近小
        p.x += rand(-spread, spread);
        p.z += rand(-spread, spread);
      }
      pts.push(p);
    }
    var geo = new THREE.BufferGeometry().setFromPoints(pts);
    var mat = new THREE.LineBasicMaterial({ color: 0xfff2cc, transparent: true, opacity: 1 });
    var line = new THREE.Line(geo, mat);
    scene.add(line);
    bolts.push({ line: line, life: rand(0.12, 0.22) });

    // 螢幕閃光（CSS transition 淡出）
    flashEl.style.transition = 'none';
    flashEl.style.opacity = '0.85';
    void flashEl.offsetWidth;   // force reflow，讓 transition 從 .85 → 0 生效
    flashEl.style.transition = '';
    flashEl.style.opacity = '0';

    // 點光源尖峰（閃電中段）
    var mid = new THREE.Vector3().lerpVectors(startPt, endPt, 0.5);
    flashLight.position.copy(mid);
    flashLight.intensity = 4.5;

    // 雷聲（依距離延遲）
    var dist = planeGroup.position.distanceTo(endPt);
    playThunder(dist);
  }

  function playThunder(dist) {
    if (!state.audioCtx || state.muted) return;
    try {
      var ctx = state.audioCtx;
      var delaySec = clamp(dist / 340 * 1000, 150, 1800) / 1000;
      var dur = rand(1.2, 2.4);
      var bufferSize = Math.floor(ctx.sampleRate * dur);
      var buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      var data = buffer.getChannelData(0);
      for (var i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufferSize, 2.2);
      }
      var src = ctx.createBufferSource(); src.buffer = buffer;
      var filter = ctx.createBiquadFilter(); filter.type = 'lowpass';
      filter.frequency.value = rand(120, 260); filter.Q.value = 0.8;
      var gain = ctx.createGain();
      var t0 = ctx.currentTime + delaySec;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.55, t0 + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      src.connect(filter); filter.connect(gain); gain.connect(ctx.destination);
      src.start(t0); src.stop(t0 + dur + 0.1);
    } catch (e) { /* audio unavailable */ }
  }

  // ---------- 引擎聲音（使用者手勢後才建立） ----------
  function initAudio() {
    if (state.audioCtx) return;   // already created
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      state.audioCtx = new AC();
      var ctx = state.audioCtx;
      var masterGain = ctx.createGain();
      masterGain.gain.value = state.muted ? 0 : 0.16;
      masterGain.connect(ctx.destination);

      // engine hum：sawtooth + lowpass
      var osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 62;
      var oscFilter = ctx.createBiquadFilter(); oscFilter.type = 'lowpass'; oscFilter.frequency.value = 420;
      var oscGain = ctx.createGain(); oscGain.gain.value = 0.5;
      osc.connect(oscFilter); oscFilter.connect(oscGain); oscGain.connect(masterGain);
      osc.start();

      // airflow noise：bandpass loop
      var nBufSize = ctx.sampleRate * 2;
      var nBuf = ctx.createBuffer(1, nBufSize, ctx.sampleRate);
      var nd = nBuf.getChannelData(0);
      for (var i = 0; i < nBufSize; i++) { nd[i] = Math.random() * 2 - 1; }
      var noiseSrc = ctx.createBufferSource(); noiseSrc.buffer = nBuf; noiseSrc.loop = true;
      var noiseFilter = ctx.createBiquadFilter(); noiseFilter.type = 'bandpass';
      noiseFilter.frequency.value = 320; noiseFilter.Q.value = 0.6;
      var noiseGain = ctx.createGain(); noiseGain.gain.value = 0.35;
      noiseSrc.connect(noiseFilter); noiseFilter.connect(noiseGain); noiseGain.connect(masterGain);
      noiseSrc.start();

      state.engineNodes = { masterGain: masterGain, osc: osc, noiseGain: noiseGain };
    } catch (e) { /* audio unavailable — game still works */ }
  }

  // ---------- HUD 更新 ----------
  function updateHUD() {
    hudSpeed.textContent = Math.round(state.speed * 3.6) + ' km/h';
    hudAlt.textContent = Math.max(0, Math.round(planeGroup.position.y - 2)) + ' m';
    var hdg = ((-planeGroup.rotation.y * 180 / Math.PI) % 360 + 360) % 360;
    hudHdg.textContent = String(Math.round(hdg)).padStart(3, '0') + '°';
    hudBoost.textContent = state.keys.boost ? '噴射 BOOST' : '巡航 CRUISE';
  }

  // ---------- resize ----------
  window.addEventListener('resize', function () {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // ---------- main loop ----------
  function animate() {
    requestAnimationFrame(animate);
    var dt = Math.min(clock.getDelta(), 0.05);

    if (state.mode === 'playing') {
      updatePhysics(dt);
      state.nextStrikeIn -= dt;
      if (state.nextStrikeIn <= 0) {
        spawnLightning();
        state.nextStrikeIn = rand(2.5, 7);
      }
    }

    // cloud drift（背景永遠動）
    for (var i = 0; i < clouds.length; i++) {
      clouds[i].position.x += dt * 3;
      if (clouds[i].position.x > 1000) clouds[i].position.x = -1000;
    }

    // bolts life decay
    for (var j = bolts.length - 1; j >= 0; j--) {
      var b = bolts[j];
      b.life -= dt;
      if (b.life <= 0) {
        scene.remove(b.line);
        b.line.geometry.dispose();
        b.line.material.dispose();
        bolts.splice(j, 1);
      }
    }

    // flash light decay
    if (flashLight.intensity > 0) {
      flashLight.intensity = Math.max(0, flashLight.intensity - dt * 14);
    }

    updateCamera(dt);
    updateHUD();

    // engine hum tied to speed
    if (state.engineNodes && state.audioCtx) {
      var t = state.audioCtx.currentTime;
      state.engineNodes.osc.frequency.setTargetAtTime(55 + state.speed * 0.38, t, 0.1);
      state.engineNodes.noiseGain.gain.setTargetAtTime(state.mode === 'playing' ? (0.25 + state.speed / 400) : 0.12, t, 0.2);
    }

    renderer.render(scene, camera);
  }
  animate();
})();
