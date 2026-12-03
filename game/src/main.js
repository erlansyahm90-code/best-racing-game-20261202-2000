// SENJA GP — loop utama + state balapan: menu, countdown 3-2-1-GO, balapan,
// finis + tabel hasil + klasemen seri. Mode SERI (Seri Piala Senja, 5 putaran
// bernama dari series.js) atau BALAPAN CEPAT (3 lap lepas). Satu tugas per
// file; detail trek/mobil/fisika/AI/seri ada di modulnya.
import * as THREE from '../vendor/three.module.min.js';
import { createTrack, buildTrackScene, HALF_WIDTH } from './track.js';
import { DRIVERS, buildCarMesh } from './cars.js';
import { makeCarState, placeOnGrid, stepCar, resolveCollisions, updateSlipstream, RACE_SETTINGS } from './physics.js';
import { aiInput, autopilotInput } from './ai.js';
import { createBrakeGhost } from './brakeGhost.js';
import { createHud } from './hud.js';
import { createTelemetry } from './telemetry.js';
import { createAudio } from './audio.js';
import { createSeries, ROUNDS, TOTAL_ROUNDS } from './series.js';
import { stageShot } from './shots.js';

const QUICK_LAPS = 3;
const STEP = 1 / 60;
const GRID_ORDER = [5, 1, 3, 2, 4, 6, 7, 0]; // Raka (pemain) start paling belakang

// State progresi: seri berjalan atau balapan cepat lepas.
let mode = 'series'; // 'series' | 'quick'
let series = createSeries(DRIVERS.length);
let roundIndex = 0; // putaran aktif (0-based) dalam mode seri
let lapsThisRace = ROUNDS[0].laps;
let currentGridOrder = GRID_ORDER;
let simSilent = false; // true saat shots.js mensimulasikan balapan tanpa UI
let lastPlayerPosIdx = 7; // untuk menghitung menyalip (prestasi)
let posSampleT = 0;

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

// Jejak selip + debu drift (P5): jejak ban gelap yang menetap di aspal + awan debu
// supaya drift dan kecepatan terbaca di frame tanpa suara.
const SKID_MAX = 420;
const skidPool = [];
{
  const geo = new THREE.PlaneGeometry(0.8, 1.9);
  const mat = new THREE.MeshBasicMaterial({ color: 0x050506, transparent: true, opacity: 0.8 });
  for (let i = 0; i < SKID_MAX; i += 1) {
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = -10;
    m.visible = false;
    scene.add(m);
    skidPool.push(m);
  }
}
let skidIdx = 0;
let skidTick = 0;
const DUST_MAX = 120;
const dustGeo = new THREE.BufferGeometry();
const dustPos = new Float32Array(DUST_MAX * 3);
const dustLife = new Float32Array(DUST_MAX);
for (let i = 0; i < DUST_MAX; i += 1) dustPos[i * 3 + 1] = -10;
dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
// Tekstur sprite radial lembut untuk debu: tanpa ini PointsMaterial tampil
// sebagai KOTAK kaku raksasa bila partikel dekat kamera (pernah menutupi
// separuh frame shot drift).
const dustTexture = (() => {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,0.85)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
  color: 0xd8c49a, size: 2.6, transparent: true, opacity: 0.5,
  map: dustTexture, depthWrite: false,
}));
scene.add(dust);
let dustIdx = 0;

function leaveSkidAndDust(car, puffs = 2) {
  // Dua jejak roda belakang + partikel debu per langkah saat drift/slide.
  const fx = Math.sin(car.heading); const fz = Math.cos(car.heading);
  const rx = Math.cos(car.heading); const rz = -Math.sin(car.heading);
  for (const side of [-0.95, 0.95]) {
    const m = skidPool[skidIdx % SKID_MAX]; skidIdx += 1;
    m.position.set(car.pos.x - fx * 1.45 + rx * side, 0.09, car.pos.z - fz * 1.45 + rz * side);
    m.rotation.z = car.heading;
    m.visible = true;
  }
  for (let k = 0; k < puffs; k += 1) {
    const i = dustIdx % DUST_MAX; dustIdx += 1;
    dustPos[i * 3] = car.pos.x - fx * 1.6 + (Math.random() - 0.5) * 1.5;
    dustPos[i * 3 + 1] = 0.4 + Math.random() * 0.5;
    dustPos[i * 3 + 2] = car.pos.z - fz * 1.6 + (Math.random() - 0.5) * 1.5;
    dustLife[i] = 1.2;
  }
  dustGeo.attributes.position.needsUpdate = true;
}

function updateDust(dt) {
  let any = false;
  for (let i = 0; i < DUST_MAX; i += 1) {
    if (dustLife[i] > 0) {
      dustLife[i] -= dt;
      dustPos[i * 3 + 1] += dt * 1.5;
      if (dustLife[i] <= 0) dustPos[i * 3 + 1] = -10;
      any = true;
    }
  }
  if (any) dustGeo.attributes.position.needsUpdate = true;
}

function clearSkids() {
  for (const m of skidPool) { m.visible = false; m.position.y = -10; }
  for (let i = 0; i < DUST_MAX; i += 1) { dustLife[i] = 0; dustPos[i * 3 + 1] = -10; }
  dustGeo.attributes.position.needsUpdate = true;
}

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
  if ((e.key === ' ' || e.key === 'Enter') && phase === 'title') startSeries();
  else if ((e.key === ' ' || e.key === 'Enter') && phase === 'finished') {
    if (mode === 'series' && series.roundsDone < TOTAL_ROUNDS) beginNextRound();
    else if (mode === 'series') backToMenu();
    else startQuickRace();
  }
});
window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
document.getElementById('btn-start').addEventListener('click', () => { startSeries(); });
document.getElementById('btn-quick').addEventListener('click', () => { startQuickRace(); });
document.getElementById('btn-telemetry').addEventListener('click', () => telemetry.toggle());
document.getElementById('btn-mute').addEventListener('click', () => audio.toggleMute());
document.getElementById('btn-restart').addEventListener('click', () => resetRace());
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Senja makin dalam per putaran seri: langit, kabut, dan matahari digelapkan
// bertahap dari warna dasar (putaran 1) ke matahari terbenam (putaran 5).
const SKY_DAY = new THREE.Color(0xff9e66);
const SKY_DUSK = new THREE.Color(0x8a4468);
const FOG_DAY = new THREE.Color(0xff9a5c);
const FOG_DUSK = new THREE.Color(0x6e3a58);
const SUN_DAY = new THREE.Color(0xffb070);
const SUN_DUSK = new THREE.Color(0xff7a40);
function applyDusk(dusk, fogScale) {
  scene.background = SKY_DAY.clone().lerp(SKY_DUSK, dusk);
  scene.fog.color.copy(FOG_DAY).lerp(FOG_DUSK, dusk);
  scene.fog.near = 220 * fogScale;
  scene.fog.far = 950 * fogScale * (1 - 0.22 * dusk);
  sun.intensity = 1.6 - 0.75 * dusk;
  sun.color.copy(SUN_DAY).lerp(SUN_DUSK, dusk);
  hemi.intensity = 1.0 - 0.25 * dusk;
}

function resetRace() {
  cars.forEach((car, i) => {
    const slot = currentGridOrder.indexOf(i);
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
  lastPlayerPosIdx = positions().indexOf(player);
  posSampleT = 0;
  clearSkids();
  ghost.reset();
  hud.hideResults();
  confetti.visible = false;
  document.getElementById('menu').style.display = 'none';
  phase = 'countdown';
  cameraMode = 'dolly';
}

// Terapkan konteks putaran seri: lap, keausan ban, senja, kabut, grid.
function applyRound(idx) {
  roundIndex = idx;
  const def = ROUNDS[idx];
  lapsThisRace = def.laps;
  RACE_SETTINGS.wearScale = def.wear;
  applyDusk(def.dusk, def.fog);
  currentGridOrder = idx === 0 ? GRID_ORDER : series.reversedGridOrder();
}

function startSeries() {
  audio.resume();
  audio.startMusic();
  mode = 'series';
  series = createSeries(DRIVERS.length);
  applyRound(0);
  resetRace();
}

function beginNextRound() {
  applyRound(roundIndex + 1);
  resetRace();
}

function startQuickRace() {
  audio.resume();
  audio.startMusic();
  mode = 'quick';
  lapsThisRace = QUICK_LAPS;
  RACE_SETTINGS.wearScale = 1;
  applyDusk(0.15, 1);
  currentGridOrder = GRID_ORDER;
  resetRace();
}

// Nama lama untuk jalur autoplay/video: mulai balapan cepat.
function startCountdown() {
  startQuickRace();
}

function backToMenu() {
  phase = 'title';
  cameraMode = 'orbit';
  hud.hideResults();
  hud.renderMenu(series);
  document.getElementById('menu').style.display = 'block';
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

function whySlowing(car, brakeDelta) {
  // Mengembalikan {text, slowing}: slowing=true bila ada faktor yang menahan mobil.
  // Bila tidak ada faktor pelambat, teksnya menjelaskan kenapa mobil SECEPAT ini
  // (judul panel ikut berubah) — tidak pernah lagi "mengapa melambat: tidak ada".
  const avg = (car.tyre[0] + car.tyre[1] + car.tyre[2] + car.tyre[3]) / 4;
  if (car.offTrack) return { text: 'Keluar trek: drag +5,5 m/s², ban terkikis 0,5%/dtk.', slowing: true };
  if (car.drifting) return { text: 'Drift aktif: ban terkikis 0,85%/dtk, grip lateral rendah.', slowing: true };
  if (car.sliding) return { text: 'Menikung keras: mobil meluncur — grip lateral jenuh, jejak ban tertinggal di aspal.', slowing: true };
  if (avg < 55) return { text: `Ban aus (${avg.toFixed(0)}%): grip −${((100 - avg) * 0.28).toFixed(1)}%, rem lebih awal.`, slowing: true };
  if (car.fuel < 20) return { text: 'Bahan bakar menipis: hemat gas, power turun bila habis.', slowing: true };
  if (car.damage > 10) return { text: `Damage ${car.damage.toFixed(0)}%: power −${(car.damage * 0.4).toFixed(1)}%.`, slowing: true };
  if (brakeDelta !== null && brakeDelta > 0.5) {
    return {
      text: `Rem terlalu awal +${brakeDelta.toFixed(2)} m dari titik ideal — kehilangan waktu di tikungan; rem lebih dekat ke bola ghost.`,
      slowing: true,
    };
  }
  if (car.slipstream) return { text: 'Slipstream: drag −45% di belakang lawan — itu yang membuatmu secepat ini.', slowing: false };
  return {
    text: `Akselerasi penuh: rem di titik ideal, ban masih ${avg.toFixed(0)}%, tidak ada yang menahan mobil.`,
    slowing: false,
  };
}

function computeResults() {
  const sorted = positions();
  const out = sorted.map((car) => ({
    car,
    time: car.finished ? car.finishTime : raceTime + (player.totalProgress - car.totalProgress) / Math.max(20, car.speed),
  }));
  out.sort((a, b) => a.time - b.time);
  return out;
}

// Konteks pemain untuk prestasi finis (series.js): damage, ban, best lap
// lapangan, dan berapa sektor yang best-sector-nya dipegang pemain.
function playerRaceCtx() {
  const avgTyre = (player.tyre[0] + player.tyre[1] + player.tyre[2] + player.tyre[3]) / 4;
  let fieldBestLap = Infinity;
  for (const c of cars) if (c.bestLap > 0 && c.bestLap < fieldBestLap) fieldBestLap = c.bestLap;
  let sectorsOwned = 0;
  for (let i = 0; i < 3; i += 1) {
    if (player.bestSector[i] <= 0) continue;
    let fb = Infinity;
    for (const c of cars) if (c.bestSector[i] > 0 && c.bestSector[i] < fb) fb = c.bestSector[i];
    if (player.bestSector[i] <= fb) sectorsOwned += 1;
  }
  return { damage: player.damage, avgTyre, playerBestLap: player.bestLap, fieldBestLap, sectorsOwned };
}

function finishRace() {
  phase = 'finished';
  finishAt = raceTime;
  results = computeResults();
  let extra = null;
  if (mode === 'series' && !simSilent) {
    const rec = series.recordRace(results, player.index, playerRaceCtx());
    extra = {
      series: {
        roundNumber: series.roundsDone,
        standings: series.standingsOrder(),
        points: series.points, wins: series.wins,
        newFeats: rec.newFeats, featsDone: series.featsDone(),
        isFinal: rec.isFinal, champion: rec.champion,
      },
    };
  }
  hud.showResults(results, player, extra);
  confetti.visible = true;
  const p0 = track.pointAt(player.s);
  confetti.position.set(p0.pos.x, 0, p0.pos.z);
  audio.goBeep();
}

function stepRace(dt) {
  raceTime += dt;
  // Acuan rubber-band = pemimpin balapan saat ini (supaya LAPANGAN yang rapat,
  // bukan hanya jarak ke pemain).
  const leader = positions()[0];
  // Input pemain (atau autopilot saat staged shot).
  const input = game.autopilot ? autopilotInput(player, track, leader, player) : playerInput();
  // Perfect Brake: transisi rem off -> on tepat di bola ghost.
  if (input.brake > 0.4 && !prevBrake) {
    const chk = ghost.checkPerfectStart(player, track.length);
    if (chk.perfect) {
      player.nitro = 0.5;
      series.notePerfectBrake(chk.corner.index);
      setMessage(`PERFECT BRAKE! +NITRO — ${chk.corner.name}`, '#ffb020', 2);
      audio.perfectBeep();
    }
  }
  prevBrake = input.brake > 0.4;
  ghost.recordBraking(player, track.length);

  for (const car of cars) {
    const inp = car === player ? input : aiInput(car, track, leader, dt, player);
    stepCar(car, dt, inp, track, raceTime);
    if (!car.finished && car.lap > lapsThisRace) {
      car.finished = true;
      car.finishTime = raceTime;
    }
  }
  // Prestasi berjalan: drift/slide pemain + menyalip (disampel 2×/detik
  // supaya pergantian posisi sesaat karena tabrakan tidak terhitung).
  if (player.drifting || player.sliding) series.noteDrift(dt);
  posSampleT += dt;
  if (posSampleT >= 0.5) {
    posSampleT = 0;
    const idx = positions().indexOf(player);
    if (idx < lastPlayerPosIdx) series.noteOvertakes(lastPlayerPosIdx - idx);
    lastPlayerPosIdx = idx;
  }
  resolveCollisions(cars);
  updateSlipstream(cars);
  ghost.update(raceTime, (player.tyre[0] + player.tyre[1] + player.tyre[2] + player.tyre[3]) / 4);

  // Jejak selip + debu saat ada mobil yang drift ATAU meluncur menikung
  // keras (P5): jejak ban harus terbaca di frame diam, bukan hanya di video.
  skidTick += 1;
  if (skidTick % 2 === 0) {
    for (const car of cars) {
      if (car.drifting) leaveSkidAndDust(car, 3);
      else if (car.sliding) leaveSkidAndDust(car, 2);
    }
  }
  updateDust(dt);

  // Suara.
  audio.setEngine(player.speed * 3.6, input.throttle, phase === 'race');
  if (player.drifting && Math.random() < 0.3) audio.brakeScreech();

  if (player.lap > lapsThisRace && phase === 'race' && !simSilent) finishRace();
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
  if (cameraMode === 'cover-front') {
    // Kamera garis finis: TETAP 40 m melewati garis finis, 7 m ke sisi
    // berlawanan tribun, 7,5 m tinggi. Tribun finis (40 m di sisi nor
    // positif, ujungnya di s=+20) menutupi separuh frame pada posisi lama
    // (s=+20..26, rendah) karena kamera sejajar ujung tribun; dari s=+40
    // garis pandang ke rombongan (s≈−12) melewati SAMPING ujung tribun —
    // tribun jadi latar di seberang, garis finis kotak-kotak terbaca penuh
    // selebar jalan, dan FOV 52 membuat rombongan 45–70 m tetap besar.
    const camPoint = track.pointAt(30);
    camera.position.set(
      camPoint.pos.x - camPoint.nor.x * 6.0, 6.5,
      camPoint.pos.z - camPoint.nor.z * 6.0,
    );
    camera.lookAt(
      player.pos.x + Math.sin(player.heading) * 5, 1.2,
      player.pos.z + Math.cos(player.heading) * 5,
    );
    camera.fov += (50 - camera.fov) * Math.min(1, dt * 2);
    camera.updateProjectionMatrix();
    return;
  }
  if (cameraMode === 'drift-front') {
    // Kamera depan 3/4 RENDAH di depan-kanan mobil: mobil mendekat menyamping
    // (drift), jejak ban + debu membentang ke belakang lewat tikungan —
    // gerak terbaca penuh dalam satu frame diam.
    const fx = Math.sin(player.heading);
    const fz = Math.cos(player.heading);
    const rx = Math.cos(player.heading);
    const rz = -Math.sin(player.heading);
    camera.position.set(
      player.pos.x + fx * 13 + rx * 5.5, 2.8,
      player.pos.z + fz * 13 + rz * 5.5,
    );
    camera.lookAt(player.pos.x, 1.1, player.pos.z);
    camera.fov += (64 - camera.fov) * Math.min(1, dt * 2);
    camera.updateProjectionMatrix();
    return;
  }
  const fx = Math.sin(player.heading);
  const fz = Math.cos(player.heading);
  // Mode cover: kamera 3/4 dari belakang-kanan, RENDAH & DEKAT supaya mobil pemain
  // dominan dan jalan memenuhi frame (bukan tanah kosong).
  const rx = Math.cos(player.heading);
  const rz = -Math.sin(player.heading);
  const side = cameraMode === 'cover' ? 4.0 : 0;
  const dist = cameraMode === 'cover' ? 8 : 9.5;
  const height = cameraMode === 'cover' ? 3.0 : 3.4;
  const lookDist = cameraMode === 'cover' ? 28 : 10;
  const tx = player.pos.x - fx * dist + rx * side;
  const tz = player.pos.z - fz * dist + rz * side;
  const k = cameraMode === 'dolly' ? Math.min(1, dt * 1.2) : Math.min(1, dt * 5);
  camera.position.x += (tx - camera.position.x) * k;
  camera.position.y += (height - camera.position.y) * k;
  camera.position.z += (tz - camera.position.z) * k;
  camera.lookAt(player.pos.x + fx * lookDist, 1.2, player.pos.z + fz * lookDist);
  if (cameraMode === 'dolly' && phase === 'race') cameraMode = 'chase';
  if (cameraMode === 'cover') {
    // Sudut cover: sedikit lebih lebar agar 3+ mobil masuk frame.
    camera.fov += (70 - camera.fov) * Math.min(1, dt * 2);
    camera.updateProjectionMatrix();
  }
}

// Label DOM yang mengikuti objek 3D: nama pembalap di atas mobil pemain (P6)
// dan label jarak di atas orb Brake Ghost tikungan berikutnya (P5).
function projectLabels(nextCorner) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const place = (el, vec, yOff, text) => {
    const v = vec.clone();
    v.y += yOff;
    // Arah pandang kamera = -Z dunia dari matrixWorld (sudah diperbarui oleh
    // renderer.render sebelum projectLabels; getWorldDirection/quaternion
    // sempat memberi arah terbalik).
    const e = camera.matrixWorld.elements;
    const fwd = new THREE.Vector3(-e[8], -e[9], -e[10]).normalize();
    const dot = v.clone().sub(camera.position).dot(fwd);
    el.dataset.dot = dot.toFixed(1);
    el.dataset.cam = `${camera.position.x.toFixed(0)},${camera.position.y.toFixed(0)},${camera.position.z.toFixed(0)}`;
    el.dataset.orb = `${vec.x.toFixed(0)},${vec.y.toFixed(0)},${vec.z.toFixed(0)}`;
    el.dataset.fwd = `${fwd.x.toFixed(2)},${fwd.y.toFixed(2)},${fwd.z.toFixed(2)}`;
    if (dot <= 0) { el.style.display = 'none'; el.dataset.hide = 'behind'; return; }
    v.project(camera);
    el.dataset.ndc = `${v.x.toFixed(2)},${v.y.toFixed(2)},${v.z.toFixed(2)}`;
    if (Math.abs(v.x) > 1 || Math.abs(v.y) > 1) { el.style.display = 'none'; el.dataset.hide = 'offscreen'; return; }
    el.dataset.hide = 'ok';
    el.style.display = 'block';
    el.style.left = `${(v.x * 0.5 + 0.5) * w}px`;
    el.style.top = `${(-v.y * 0.5 + 0.5) * h}px`;
    if (text !== undefined) el.textContent = text;
  };
  place(document.getElementById('driver-label'),
    player.pos, 2.4, `${player.spec.name} — ${player.spec.car}`);
  const ghostEl = document.getElementById('ghost-label');
  if (nextCorner.corner) {
    // Orb TERDEKAT dari pemain (ke dua arah sepanjang trek): ke depan 5–130 m,
    // atau ke belakang ≤100 m (terlihat dari kamera garis finis yang menatap
    // balik ke rombongan — orb tikungan yang baru dilewati ada di balik mobil).
    let bestCand = null;
    for (let idx = 0; idx < track.corners.length; idx += 1) {
      const best = ghost.bestBrake.get(idx);
      if (!best) continue;
      const orbPos = ghost.orbPosition(idx);
      if (!orbPos) continue;
      const dFwd = (((best.s - player.s) % track.length) + track.length) % track.length;
      const dBack = track.length - dFwd;
      const d = (dFwd >= 5 && dFwd <= 130) ? dFwd : (dBack <= 100 ? dBack : null);
      if (d !== null && (!bestCand || d < bestCand.d)) bestCand = { d, orbPos };
    }
    if (bestCand) {
      place(ghostEl, bestCand.orbPos, 2.6, `● BRAKE GHOST • ${Math.round(bestCand.d)} m`);
    } else { ghostEl.style.display = 'none'; ghostEl.dataset.hide = 'noorb'; }
  } else ghostEl.style.display = 'none';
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
    totalLaps: lapsThisRace,
    seriesView: mode === 'series'
      ? {
        roundLabel: `PUTARAN ${roundIndex + 1}/${TOTAL_ROUNDS} — ${ROUNDS[roundIndex].name.toUpperCase()}`,
        pointsLabel: `POIN SERI ${series.points[player.index]} • PRESTASI ${series.featsDone()}/12`,
      }
      : { roundLabel: 'BALAPAN CEPAT — 3 LAP', pointsLabel: `PRESTASI ${series.featsDone()}/12` },
  });
  const idealBrake = nextCorner.corner ? 34 : null;
  const actualBrake = (() => {
    const best = nextCorner.corner ? ghost.bestBrake.get(nextCorner.corner.index) : undefined;
    return best ? best.dist : null;
  })();
  const brakeDelta = (idealBrake !== null && actualBrake !== null)
    ? actualBrake - idealBrake : null;
  // Delta sektor (dipakai lap 1, dan lap 2+ sebelum akumulasi Δ LAP valid):
  // sektor terakhir pemain vs sektor terbaik lapangan di sektor yang sama.
  let sectorDelta = null;
  if (player.lastSectorDur > 0 && player.lastSectorIdx >= 0) {
    let fieldBest = Infinity;
    for (const c of cars) {
      const b = c.bestSector[player.lastSectorIdx];
      if (b > 0 && b < fieldBest) fieldBest = b;
    }
    if (Number.isFinite(fieldBest)) {
      sectorDelta = { delta: player.lastSectorDur - fieldBest, sector: player.lastSectorIdx };
    }
  }
  telemetry.update({
    nextCorner,
    idealBrake,
    actualBrake,
    tyre: player.tyre,
    gapAhead, gapBehind,
    slipstream: player.slipstream,
    bestLap: player.bestLap,
    lapDelta: player.lapSectorDelta,
    lapDeltaValid: player.lapDeltaValid,
    sectorDelta,
    lapElapsed: raceTime - player.lapStart,
    fuel: player.fuel,
    speed: player.speed,
    topSpeed: player.topSpeedRun,
    damage: player.damage,
    why: whySlowing(player, brakeDelta),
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
  projectLabels(nextCorner);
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
  clearMessage() { message = null; },
  ageDust(dt) { updateDust(dt); },
  openTelemetry() { telemetry.toggle(true); },
  renderOnce() { updateCamera(0.5); renderFrame(); },
  finishNow() { if (phase === 'race') finishRace(); },
  // --- API seri untuk shots.js (staging dalam konteks Seri Piala Senja) ---
  get series() { return series; },
  get mode() { return mode; },
  get roundIndex() { return roundIndex; },
  totalLaps() { return lapsThisRace; },
  startSeriesForShot() {
    mode = 'series';
    series = createSeries(DRIVERS.length);
    applyRound(0);
    resetRace();
    phase = 'race'; raceTime = 0; countdownT = 0;
  },
  beginRoundForShot(idx) {
    applyRound(idx);
    resetRace();
    phase = 'race'; raceTime = 0; countdownT = 0;
  },
  // Simulasikan balapan aktif sampai pemain finis, TANPA UI (untuk memainkan
  // putaran-putaran awal seri saat staging shot putaran berikutnya/final).
  simRaceToEnd() {
    simSilent = true;
    const limit = lapsThisRace * 140 + 60;
    let t = 0;
    while (player.lap <= lapsThisRace && t < limit) { stepRace(STEP); t += STEP; }
    simSilent = false;
  },
  recordRoundSilent() {
    return series.recordRace(computeResults(), player.index, playerRaceCtx());
  },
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
hud.renderMenu(series);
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
