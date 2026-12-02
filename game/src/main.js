// SENJA GP — loop utama + state balapan: menu, countdown 3-2-1-GO, balapan 3 lap,
// finis + tabel hasil. Satu tugas per file; detail trek/mobil/fisika/AI ada di modulnya.
import * as THREE from '../vendor/three.module.min.js';
import { createTrack, buildTrackScene, HALF_WIDTH } from './track.js';
import { DRIVERS, buildCarMesh } from './cars.js';
import { makeCarState, placeOnGrid, stepCar, resolveCollisions, updateSlipstream } from './physics.js';
import { aiInput, autopilotInput } from './ai.js';
import { createBrakeGhost } from './brakeGhost.js';
import { createHud } from './hud.js';
import { createTelemetry } from './telemetry.js';
import { createAudio } from './audio.js';
import { stageShot } from './shots.js';

const TOTAL_LAPS = 3;
const STEP = 1 / 60;
const GRID_ORDER = [5, 1, 3, 2, 4, 6, 7, 0]; // Raka (pemain) start paling belakang

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const autoplay = params.get('autoplay') === '1'; // demo/video: autopilot + start otomatis
window.__shotReady = false;
window.__gameErrors = [];
window.addEventListener('error', (e) => window.__gameErrors.push(String(e.message)));

const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xff9e66);
scene.fog = new THREE.Fog(0xff9a5c, 220, 950);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 2000);

const hemi = new THREE.HemisphereLight(0xffd9b0, 0x3a2f2a, 1.0);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffb070, 1.6);
sun.position.set(-400, 220, -120);
scene.add(sun);

const track = createTrack();
buildTrackScene(scene, track);
const ghost = createBrakeGhost(track, scene);
const hud = createHud(track);
const telemetry = createTelemetry();
const audio = createAudio();

// Mobil: state fisika + mesh.
const cars = DRIVERS.map((spec, i) => makeCarState(spec, i));
const meshes = cars.map((car) => {
  const m = buildCarMesh(car.spec);
  scene.add(m);
  return m;
});
const player = cars[0];

// Confetti finis.
const confetti = (() => {
  const count = 400;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const palette = [0xff6a1a, 0xffd23f, 0x37d67a, 0x2f6fd0, 0xff3b30, 0xffffff];
  for (let i = 0; i < count; i += 1) {
    pos[i * 3] = (Math.random() - 0.5) * 40;
    pos[i * 3 + 1] = 20 + Math.random() * 25;
    pos[i * 3 + 2] = (Math.random() - 0.5) * 40;
    const c = new THREE.Color(palette[i % palette.length]);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 1.5, vertexColors: true }));
  pts.visible = false;
  scene.add(pts);
  return pts;
})();

let phase = 'title'; // title | countdown | race | finished | paused
let raceTime = 0;
let countdownT = 0;
let countdownShown = 4;
let pausedFrom = null;
let message = null;
let messageUntil = 0;
let prevBrake = false;
let finishAt = 0;
let results = null;
let cameraMode = 'orbit';
let orbitAngle = 0;

const keys = {};
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  keys[e.key.toLowerCase()] = true;
  if (e.key === 't' || e.key === 'T') telemetry.toggle();
  if (e.key === 'm' || e.key === 'M') audio.toggleMute();
  if (e.key === 'r' || e.key === 'R') resetRace();
  if ((e.key === 'p' || e.key === 'P' || e.key === 'Escape') && (phase === 'race' || phase === 'paused')) {
    if (phase === 'race') { pausedFrom = 'race'; phase = 'paused'; }
    else phase = pausedFrom || 'race';
  }
  if ((e.key === ' ' || e.key === 'Enter') && (phase === 'title' || phase === 'finished')) startCountdown();
});
window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
document.getElementById('btn-start').addEventListener('click', () => { audio.resume(); startCountdown(); });
document.getElementById('btn-telemetry').addEventListener('click', () => telemetry.toggle());
document.getElementById('btn-mute').addEventListener('click', () => audio.toggleMute());
document.getElementById('btn-restart').addEventListener('click', () => resetRace());
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

function resetRace() {
  cars.forEach((car, i) => {
    const slot = GRID_ORDER.indexOf(i);
    placeOnGrid(car, track, slot, cars.length);
    car.tyre = [100, 100, 100, 100];
    car.fuel = 100; car.damage = 0; car.nitro = 0;
    car.lap = 1; car.lapStart = 0; car.lastLapTime = 0; car.bestLap = 0;
    car.lapTimes = []; car.finished = false; car.finishTime = 0; car.raceTime = 0;
    car.topSpeedRun = 0;
  });
  raceTime = 0;
  countdownT = 0;
  countdownShown = 4;
  message = null;
  results = null;
  prevBrake = false;
  hud.hideResults();
  confetti.visible = false;
  document.getElementById('menu').style.display = 'none';
  phase = 'countdown';
  cameraMode = 'dolly';
}

function startCountdown() {
  audio.resume();
  audio.startMusic();
  resetRace();
}

function positions() {
  return [...cars].sort((a, b) => b.totalProgress - a.totalProgress);
}

function playerInput() {
  const throttle = (keys['arrowup'] || keys['w']) ? 1 : 0;
  const brake = (keys['arrowdown'] || keys['s']) ? 1 : 0;
  let steer = 0;
  if (keys['arrowleft'] || keys['a']) steer -= 1;
  if (keys['arrowright'] || keys['d']) steer += 1;
  return { throttle, brake, steer, handbrake: !!keys[' '] };
}

function setMessage(text, color = '#ffffff', seconds = 2) {
  message = { text, color };
  messageUntil = raceTime + seconds;
}

function whySlowing(car) {
  if (car.offTrack) return 'Keluar trek: drag +5,5 m/s², ban terkikis 0,5%/dtk.';
  if (car.drifting) return 'Drift aktif: ban terkikis 0,85%/dtk, grip lateral rendah.';
  const avg = (car.tyre[0] + car.tyre[1] + car.tyre[2] + car.tyre[3]) / 4;
  if (avg < 55) return `Ban aus (${avg.toFixed(0)}%): grip −${((100 - avg) * 0.28).toFixed(1)}%, rem lebih awal.`;
  if (car.fuel < 20) return 'Bahan bakar menipis: hemat gas, power turun bila habis.';
  if (car.slipstream) return 'Slipstream: drag −45% di belakang lawan.';
  if (car.damage > 10) return `Damage ${car.damage.toFixed(0)}%: power −${(car.damage * 0.4).toFixed(1)}%.`;
  return 'Akselerasi penuh — tidak ada yang memperlambat mobil.';
}

function finishRace() {
  phase = 'finished';
  finishAt = raceTime;
  const sorted = positions();
  results = sorted.map((car) => ({
    car,
    time: car.finished ? car.finishTime : raceTime + (player.totalProgress - car.totalProgress) / Math.max(20, car.speed),
  }));
  results.sort((a, b) => a.time - b.time);
  hud.showResults(results, player);
  confetti.visible = true;
  const p0 = track.pointAt(player.s);
  confetti.position.set(p0.pos.x, 0, p0.pos.z);
  audio.goBeep();
}

function stepRace(dt) {
  raceTime += dt;
  // Input pemain (atau autopilot saat staged shot).
  const input = game.autopilot ? autopilotInput(player, track, player) : playerInput();
  // Perfect Brake: transisi rem off -> on tepat di bola ghost.
  if (input.brake > 0.4 && !prevBrake) {
    const chk = ghost.checkPerfectStart(player, track.length);
    if (chk.perfect) {
      player.nitro = 0.5;
      setMessage(`PERFECT BRAKE! +NITRO — ${chk.corner.name}`, '#ffb020', 2);
      audio.perfectBeep();
    }
  }
  prevBrake = input.brake > 0.4;
  ghost.recordBraking(player, track.length);

  for (const car of cars) {
    const inp = car === player ? input : aiInput(car, track, player, dt);
    stepCar(car, dt, inp, track, raceTime);
    if (!car.finished && car.lap > TOTAL_LAPS) {
      car.finished = true;
      car.finishTime = raceTime;
    }
  }
  resolveCollisions(cars);
  updateSlipstream(cars);
  ghost.update(raceTime, (player.tyre[0] + player.tyre[1] + player.tyre[2] + player.tyre[3]) / 4);

  // Suara.
  audio.setEngine(player.speed * 3.6, input.throttle, phase === 'race');
  if (player.drifting && Math.random() < 0.3) audio.brakeScreech();

  if (player.lap > TOTAL_LAPS && phase === 'race') finishRace();
}

function syncMeshes() {
  for (let i = 0; i < cars.length; i += 1) {
    const car = cars[i];
    const m = meshes[i];
    m.position.set(car.pos.x, 0, car.pos.z);
    // Sudut slip saat drift: badan mobil sedikit menyamping dari arah gerak.
    let slipAngle = 0;
    if (car.speed > 5) {
      const vx = car.vel.x; const vz = car.vel.z;
      const fwd = Math.sin(car.heading) * vx + Math.cos(car.heading) * vz;
      const lat = Math.cos(car.heading) * vx - Math.sin(car.heading) * vz;
      slipAngle = Math.atan2(lat, Math.abs(fwd) + 1) * 0.35;
    }
    m.rotation.y = car.heading + slipAngle;
  }
}

function updateCamera(dt) {
  const p = track.pointAt(player.s);
  if (cameraMode === 'orbit') {
    orbitAngle += dt * 0.06;
    const cx = Math.cos(orbitAngle) * 420;
    const cz = Math.sin(orbitAngle) * 420;
    camera.position.set(cx, 190, cz);
    camera.lookAt(0, 0, 0);
    return;
  }
  const fx = Math.sin(player.heading);
  const fz = Math.cos(player.heading);
  // Mode cover: kamera 3/4 dari belakang-kanan supaya mobil pemain dominan
  // dan mobil yang membuntuti tidak menutupi frame.
  const rx = Math.cos(player.heading);
  const rz = -Math.sin(player.heading);
  const side = cameraMode === 'cover' ? 4.5 : 0;
  const dist = cameraMode === 'cover' ? 11 : 9.5;
  const height = cameraMode === 'cover' ? 5.0 : 3.4;
  const tx = player.pos.x - fx * dist + rx * side;
  const tz = player.pos.z - fz * dist + rz * side;
  const k = cameraMode === 'dolly' ? Math.min(1, dt * 1.2) : Math.min(1, dt * 5);
  camera.position.x += (tx - camera.position.x) * k;
  camera.position.y += (height - camera.position.y) * k;
  camera.position.z += (tz - camera.position.z) * k;
  camera.lookAt(player.pos.x + fx * 10, 1.2, player.pos.z + fz * 10);
  if (cameraMode === 'dolly' && phase === 'race') cameraMode = 'chase';
  if (cameraMode === 'cover') {
    // Sudut cover: sedikit lebih lebar agar 3+ mobil masuk frame.
    camera.fov += (70 - camera.fov) * Math.min(1, dt * 2);
    camera.updateProjectionMatrix();
  }
}

function renderFrame() {
  syncMeshes();
  const pos = positions();
  const nextCorner = ghost.nextCorner(player);
  const avgTyre = (player.tyre[0] + player.tyre[1] + player.tyre[2] + player.tyre[3]) / 4;
  const gapAhead = pos[0] === player ? null
    : (pos[pos.indexOf(player) - 1].totalProgress - player.totalProgress) / Math.max(20, player.speed);
  const gapBehind = pos[pos.length - 1] === player ? null
    : (player.totalProgress - pos[pos.indexOf(player) + 1].totalProgress) / Math.max(20, player.speed);
  let countdown = -1;
  if (phase === 'countdown') countdown = Math.max(1, 3 - Math.floor(countdownT));
  hud.update({
    cars, player, raceTime,
    countdown, message: message && raceTime < messageUntil ? message : null,
    positions: pos, nextCorner,
  });
  telemetry.update({
    nextCorner,
    idealBrake: nextCorner.corner ? 34 : null,
    actualBrake: (() => {
      const best = nextCorner.corner ? ghost.bestBrake.get(nextCorner.corner.index) : undefined;
      return best ? best.dist : null;
    })(),
    tyre: player.tyre,
    gapAhead, gapBehind,
    slipstream: player.slipstream,
    bestLap: player.bestLap,
    lapElapsed: raceTime - player.lapStart,
    fuel: player.fuel,
    speed: player.speed,
    topSpeed: player.topSpeedRun,
    damage: player.damage,
    why: whySlowing(player),
  });
  // Confetti jatuh.
  if (confetti.visible) {
    const arr = confetti.geometry.attributes.position.array;
    for (let i = 0; i < arr.length; i += 3) {
      arr[i + 1] -= 0.12;
      if (arr[i + 1] < 0) arr[i + 1] = 22 + Math.random() * 10;
    }
    confetti.geometry.attributes.position.needsUpdate = true;
  }
  // Lampu mercusuar berdenyut.
  const lamp = scene.getObjectByName('lighthouseLamp');
  if (lamp) lamp.material.color.setHex(Math.sin(raceTime * 2) > 0 ? 0xffe9a8 : 0xcc9933);
  renderer.render(scene, camera);
}

// API untuk shots.js (mode staged) dan pengujian.
const game = {
  track, cars, player, ghost, hud, telemetry, audio, scene, camera, renderer,
  autopilot: false,
  get phase() { return phase; },
  get raceTime() { return raceTime; },
  get positions() { return positions(); },
  resetToGrid() {
    resetRace();
    phase = 'race';
    raceTime = 0;
    countdownT = 0;
  },
  // Bekukan di fase countdown (lampu merah menyala) untuk shot start.
  setCountdownFreeze() {
    phase = 'countdown';
    countdownT = 0.4;
    countdownShown = 3;
  },
  runSim(seconds) {
    // Jalankan fisika maju tanpa render (dipakai mode staged & finis).
    const steps = Math.round(seconds / STEP);
    for (let i = 0; i < steps; i += 1) stepRace(STEP);
  },
  setCameraMode(mode) { cameraMode = mode; },
  openTelemetry() { telemetry.toggle(true); },
  renderOnce() { updateCamera(0.5); renderFrame(); },
  finishNow() { if (phase === 'race') finishRace(); },
};

// ---------- Loop utama ----------
let last = performance.now();
let accumulator = 0;
function frame(now) {
  requestAnimationFrame(frame);
  // 0,5 dtk supaya di renderer software (SwiftShader) yang lambat, waktu balapan
  // tetap mengikuti waktu dinding — fisika tetap melangkah 1/60 dtk, hanya lebih
  // banyak langkah per frame.
  const dt = Math.min((now - last) / 1000, 0.5);
  last = now;
  if (phase === 'countdown') {
    countdownT += dt;
    const shown = Math.max(0, 3 - Math.floor(countdownT));
    if (shown !== countdownShown) {
      countdownShown = shown;
      if (shown > 0) audio.countdownBeep();
      else audio.goBeep();
    }
    if (countdownT >= 3) {
      phase = 'race';
      raceTime = 0;
      cars.forEach((c) => { c.lapStart = 0; });
      setMessage('GO!', '#37d67a', 1);
    }
  } else if (phase === 'race') {
    accumulator += dt;
    while (accumulator >= STEP) {
      stepRace(STEP);
      accumulator -= STEP;
      if (phase !== 'race') break;
    }
  } else if (phase === 'title') {
    updateCamera(dt);
    renderFrame();
    return;
  }
  if (phase !== 'title') {
    updateCamera(dt);
    renderFrame();
  }
}

// Grid awal untuk menu utama.
cars.forEach((car, i) => {
  const slot = GRID_ORDER.indexOf(i);
  placeOnGrid(car, track, slot, cars.length);
});
document.getElementById('menu').style.display = 'block';

if (shotName) {
  game.autopilot = true;
  stageShot(shotName, game);
  // Render beberapa frame lalu tandai siap untuk screenshot.
  let painted = 0;
  (function paint() {
    game.renderOnce();
    painted += 1;
    if (painted < 4) requestAnimationFrame(paint);
    else window.__shotReady = true;
  })();
} else {
  if (autoplay) {
    game.autopilot = true;
    window.setTimeout(() => startCountdown(), 600);
  }
  requestAnimationFrame(frame);
}
