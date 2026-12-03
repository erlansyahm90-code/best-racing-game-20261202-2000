// Fisika arcade: gas/rem/belok, drift (rem tangan), keausan ban per roda, bahan bakar,
// slipstream, damage ringan, dan nitro dari Perfect Brake. Semua mobil memakai model
// yang sama; AI hanya memberi input berbeda.
import * as THREE from '../vendor/three.module.min.js';
import { HALF_WIDTH } from './track.js';

// Pengaturan balapan yang diatur seri (series.js via main.js): putaran
// "Ban Tipis" menaikkan keausan ban ×1,6 tanpa mengubah model fisika lain.
export const RACE_SETTINGS = { wearScale: 1 };

const DT_MAX = 1 / 30;
const ENGINE_ACCEL = 11.0;   // m/s^2 pada throttle penuh
const BRAKE_DECEL = 24.0;    // m/s^2
const DRAG_BASE = 0.25;
const DRAG_COEF = 0.0022;    // -> top speed ~70 m/s (252 km/jam)
const STEER_RATE = 2.3;      // rad/s pada kecepatan rendah

export function makeCarState(spec, index) {
  return {
    spec, index,
    pos: new THREE.Vector3(0, 0, 0),
    heading: 0,
    vel: new THREE.Vector3(0, 0, 0),
    speed: 0,
    s: 0, sampleIndex: 0, lat: 0,
    lap: 1, totalProgress: 0, prevS: 0,
    sliding: false,
    sectorIdx: 0, sectorStart: 0, lastSectorDur: 0, lastSectorIdx: -1,
    bestSector: [0, 0, 0], curLapSectors: [0, 0, 0], bestLapSectors: [0, 0, 0],
    lapSectorDelta: 0, lapDeltaValid: false, bestLapNumber: 0,
    tyre: [100, 100, 100, 100], // FL FR RL RR dalam %
    fuel: 100,
    damage: 0,
    nitro: 0,
    drifting: false,
    offTrack: false,
    slipstream: false,
    finished: false,
    finishTime: 0,
    lapStart: 0,
    lastLapTime: 0,
    bestLap: 0,
    lapTimes: [],
    raceTime: 0,
    brakeHeld: false,
    topSpeedRun: 0,
  };
}

export function placeOnGrid(car, track, slot, totalCars) {
  // Grid 2 kolom: slot genap di kiri, ganjil di kanan; jarak antar baris 8 m.
  const row = Math.floor(slot / 2);
  const col = slot % 2 === 0 ? -1 : 1;
  const s = (track.length - 10 - row * 8 + track.length) % track.length;
  const p = track.pointAt(s);
  car.pos.set(p.pos.x + p.nor.x * col * 2.6, 0, p.pos.z + p.nor.z * col * 2.6);
  car.heading = Math.atan2(p.tan.x, p.tan.z);
  car.vel.set(0, 0, 0);
  car.speed = 0;
  car.s = s;
  car.sampleIndex = p.index;
  car.lat = col * 2.6;
  car.prevS = s;
  car.totalProgress = s - track.length - slot * 0.1; // urutan grid terjaga (tanpa tie)
  car.lap = 1;
  // Flag per-langkah harus nol saat start (kalau tidak, langkah pertama pass
  // berikutnya memakai nilai basi dari balapan sebelumnya).
  car.drifting = false; car.offTrack = false; car.slipstream = false; car.brakeHeld = false;
  car.sliding = false;
  car.sectorIdx = Math.floor((car.s / track.length) * 3) % 3;
  car.sectorStart = 0; car.lastSectorDur = 0; car.lastSectorIdx = -1;
  car.bestSector = [0, 0, 0]; car.curLapSectors = [0, 0, 0];
  car.bestLapSectors = [0, 0, 0]; car.lapSectorDelta = 0;
  car.lapDeltaValid = false; car.bestLapNumber = 0;
}

// Satu langkah fisika. input: {throttle 0..1, brake 0..1, steer -1..1, handbrake bool}
export function stepCar(car, dt, input, track, raceTime) {
  dt = Math.min(dt, DT_MAX);
  car.raceTime = raceTime;
  const avgTyre = (car.tyre[0] + car.tyre[1] + car.tyre[2] + car.tyre[3]) / 4;
  const gripFactor = 0.72 + 0.28 * (avgTyre / 100);
  const powerFactor = (car.fuel <= 0 ? 0.45 : 1) * (1 - car.damage * 0.004) * car.spec.power;

  // Akselerasi / pengereman.
  let accel = input.throttle * ENGINE_ACCEL * powerFactor;
  if (car.nitro > 0) { accel += 8; car.nitro -= dt; }
  if (car.slipstream) accel += 1.6;
  const braking = input.brake * BRAKE_DECEL;
  const drag = DRAG_BASE + DRAG_COEF * car.speed * car.speed * (car.slipstream ? 0.55 : 1);
  car.speed += (accel - braking - drag) * dt;
  if (car.offTrack) car.speed -= 5.5 * dt;
  if (car.speed < 0) car.speed = 0;
  car.topSpeedRun = Math.max(car.topSpeedRun, car.speed);

  // Belok: laju putar mengecil saat cepat; drift (rem tangan) memutar lebih tajam.
  const steerAuthority = STEER_RATE / (1 + car.speed * 0.045);
  const driftBoost = input.handbrake && car.speed > 12 ? 1.5 : 1;
  car.heading += input.steer * steerAuthority * driftBoost * dt * (car.speed > 0.2 ? 1 : 0);

  // Kecepatan sebagai vektor: arah maju mengikuti heading, komponen lateral
  // meluruh oleh grip ban (drift = grip rendah -> mobil meluncur/slide).
  const fx = Math.sin(car.heading);
  const fz = Math.cos(car.heading);
  const targetVx = fx * car.speed;
  const targetVz = fz * car.speed;
  const gripRate = (input.handbrake && car.speed > 12 ? 1.4 : 6.5) * gripFactor;
  const k = Math.min(1, gripRate * dt);
  car.vel.x += (targetVx - car.vel.x) * k;
  car.vel.z += (targetVz - car.vel.z) * k;
  car.pos.x += car.vel.x * dt;
  car.pos.z += car.vel.z * dt;
  const latSpeed = Math.abs(car.vel.x * fz - car.vel.z * fx);
  car.drifting = input.handbrake && car.speed > 12 && latSpeed > 3;
  // Meluncur (slide) juga terjadi tanpa rem tangan: menikung keras sampai ban
  // kehilangan grip lateral. Inilah yang meninggalkan jejak ban di aspal.
  car.sliding = car.speed > 15 && latSpeed > 2.5;

  // Posisi di trek: sampel terdekat + offset lateral.
  const near = track.nearestS(car.pos.x, car.pos.z, car.sampleIndex);
  car.sampleIndex = near.index;
  car.prevS = car.s;
  car.s = near.s;
  car.lat = near.lat;
  car.offTrack = Math.abs(car.lat) > HALF_WIDTH + 0.6;
  // Kemajuan balapan (untuk posisi): lap * panjang + s, dengan koreksi wrap.
  let dS = car.s - car.prevS;
  if (dS > track.length / 2) dS -= track.length;
  if (dS < -track.length / 2) dS += track.length;
  car.totalProgress += dS;

  // Timing sektor (3 sektor per lap) — berjalan SEBELUM deteksi garis finis
  // supaya sektor 3 lap yang baru selesai tercatat lebih dulu. Dua guna:
  // (a) lap 1: delta sektor terakhir vs sektor terbaik lapangan;
  // (b) lap 2+: Δ LAP akumulasi per sektor vs sektor-sektor lap terbaik
  //     sendiri (tidak pernah absurd seperti selisih lap penuh di awal lap).
  // Sektor parsial dari grid (start di sektor 3, hanya puluhan meter) dibuang
  // lewat syarat durasi masuk akal 15–90 dtk.
  const secIdx = Math.floor((car.s / track.length) * 3) % 3;
  if (secIdx !== car.sectorIdx) {
    const dur = raceTime - car.sectorStart;
    if (dur > 15 && dur < 90) {
      car.lastSectorDur = dur;
      car.lastSectorIdx = car.sectorIdx;
      car.curLapSectors[car.sectorIdx] = dur;
      if (car.bestSector[car.sectorIdx] === 0 || dur < car.bestSector[car.sectorIdx]) {
        car.bestSector[car.sectorIdx] = dur;
      }
      if (car.bestLapSectors[car.sectorIdx] > 0) {
        // Sektor 0 lap 1 terkontaminasi start berdiri (akselerasi dari grid)
        // — jangan bandingkan sektor 0 lap berikutnya dengannya.
        const startContaminated = car.sectorIdx === 0 && car.bestLapNumber === 1;
        if (!startContaminated) {
          car.lapSectorDelta += dur - car.bestLapSectors[car.sectorIdx];
          car.lapDeltaValid = true;
        }
      }
    }
    car.sectorIdx = secIdx;
    car.sectorStart = raceTime;
  }

  // Deteksi melewati garis finis (s membungkus dari akhir ke awal).
  if (car.prevS > track.length - 60 && car.s < 60 && raceTime > 5) {
    car.lap += 1;
    const lapTime = raceTime - car.lapStart;
    car.lapStart = raceTime;
    car.lastLapTime = lapTime;
    car.lapTimes.push(lapTime);
    if (lapTime > 0 && (car.bestLap === 0 || lapTime < car.bestLap)) {
      car.bestLap = lapTime;
      car.bestLapSectors = [...car.curLapSectors];
      car.bestLapNumber = car.lap - 1; // nomor lap yang baru saja selesai
    }
    car.curLapSectors = [0, 0, 0];
    car.lapSectorDelta = 0;
    car.lapDeltaValid = false;
  }

  // Keausan ban: dasar + menikung keras + drift + off-track.
  const cornerLoad = Math.abs(input.steer) * (car.speed / 70);
  const wearBase = 0.016 + cornerLoad * 0.05 + (car.drifting ? 0.85 : 0) + (car.offTrack ? 0.5 : 0);
  const wear = wearBase * dt * RACE_SETTINGS.wearScale;
  // Roda luar tikungan aus lebih cepat.
  const leftBias = input.steer > 0 ? 1.35 : 0.75;
  car.tyre[0] = Math.max(0, car.tyre[0] - wear * leftBias);
  car.tyre[1] = Math.max(0, car.tyre[1] - wear * (2 - leftBias));
  car.tyre[2] = Math.max(0, car.tyre[2] - wear * leftBias * 0.9);
  car.tyre[3] = Math.max(0, car.tyre[3] - wear * (2 - leftBias) * 0.9);

  // Bahan bakar: habis ~6 menit gas penuh.
  car.fuel = Math.max(0, car.fuel - input.throttle * 0.28 * dt);

  car.brakeHeld = input.brake > 0.4;
}

// Tabrakan antar mobil: lingkaran sederhana, dorong menjauh + damage ringan.
export function resolveCollisions(cars) {
  for (let i = 0; i < cars.length; i += 1) {
    for (let j = i + 1; j < cars.length; j += 1) {
      const a = cars[i]; const b = cars[j];
      const dx = b.pos.x - a.pos.x;
      const dz = b.pos.z - a.pos.z;
      const d2 = dx * dx + dz * dz;
      const minD = 3.4;
      if (d2 < minD * minD && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        const nx = dx / d; const nz = dz / d;
        const push = (minD - d) / 2;
        a.pos.x -= nx * push; a.pos.z -= nz * push;
        b.pos.x += nx * push; b.pos.z += nz * push;
        // Pertukaran kecepatan sepanjang normal (tumbukan lenting sebagian).
        const avn = a.vel.x * nx + a.vel.z * nz;
        const bvn = b.vel.x * nx + b.vel.z * nz;
        const rel = bvn - avn;
        if (rel < 0) {
          const impulse = -rel * 0.45;
          a.vel.x -= nx * impulse; a.vel.z -= nz * impulse;
          b.vel.x += nx * impulse; b.vel.z += nz * impulse;
          a.speed = Math.max(0, a.speed - Math.abs(rel) * 0.25);
          b.speed = Math.max(0, b.speed - Math.abs(rel) * 0.25);
          if (Math.abs(rel) > 6) {
            a.damage = Math.min(30, a.damage + 0.8);
            b.damage = Math.min(30, b.damage + 0.8);
          }
        }
      }
    }
  }
}

// Slipstream: mobil di belakang mobil lain dalam 30 m dan satu jalur mendapat bonus.
export function updateSlipstream(cars) {
  for (const car of cars) car.slipstream = false;
  const sorted = [...cars].sort((a, b) => b.totalProgress - a.totalProgress);
  for (let i = 1; i < sorted.length; i += 1) {
    const behind = sorted[i];
    const ahead = sorted[i - 1];
    const gap = ahead.totalProgress - behind.totalProgress;
    if (gap > 0 && gap < 28 && Math.abs(behind.lat - ahead.lat) < 5) behind.slipstream = true;
  }
}
