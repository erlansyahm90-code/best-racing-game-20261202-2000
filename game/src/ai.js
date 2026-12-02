// 7 pembalap AI: mengikuti racing line, mengerem sebelum tikungan sesuai skill,
// plus rubber-banding halus supaya lapangan tetap rapat sepanjang balapan.
import { HALF_WIDTH } from './track.js';

// Kecepatan aman menikung dari kurvatur: v = sqrt(a_lat / |kurvatur|).
const MAX_LAT_G = 15.5;

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// Titik target di depan mobil, menyusuri racing line (offset ke dalam tikungan).
function racingLinePoint(track, car, lookAheadMeters) {
  const p = track.pointAt(car.s + lookAheadMeters);
  const curv = p.curv;
  // Offset ke dalam tikungan: kurvatur positif = belok kiri -> offset negatif (kanan dalam?).
  // Normal kiri = (-tan.z, tan.x); offset negatif menggeser ke kanan.
  const offset = Math.max(-3.2, Math.min(3.2, -curv * 2600));
  return {
    x: p.pos.x + p.nor.x * offset,
    z: p.pos.z + p.nor.z * offset,
    curv,
  };
}

export function aiInput(car, track, player, dt) {
  const skill = car.spec.skill;
  // Kecepatan target: lihat kurvatur 60 m ke depan.
  const ahead = track.pointAt(car.s + 60);
  const curvAhead = Math.max(Math.abs(ahead.curv), 0.0004);
  let targetSpeed = Math.sqrt(MAX_LAT_G / curvAhead) * (0.92 + skill * 0.08);
  // Rubber-band: tertinggal jauh dari pemain -> sedikit lebih cepat; jauh di depan -> pelan.
  if (player && !player.finished) {
    const gapSeconds = (player.totalProgress - car.totalProgress) / Math.max(30, car.speed);
    if (gapSeconds > 6) targetSpeed *= 1.05;
    else if (gapSeconds < -8) targetSpeed *= 0.965;
  }
  const topSpeed = 68 * skill;
  targetSpeed = Math.min(targetSpeed, topSpeed);

  // Belok menuju titik racing line 18 m + kecepatan*0.55 ke depan.
  const look = 16 + car.speed * 0.55;
  const tp = racingLinePoint(track, car, look);
  const desiredHeading = Math.atan2(tp.x - car.pos.x, tp.z - car.pos.z);
  const steer = Math.max(-1, Math.min(1, angleDiff(desiredHeading, car.heading) * 2.4));

  // Gas / rem.
  let throttle = 1;
  let brake = 0;
  if (car.speed > targetSpeed * 1.02) {
    throttle = 0;
    brake = Math.min(1, (car.speed - targetSpeed) / 8 + 0.35);
  }
  // Rem tangan hanya di tikungan sangat tajam saat terlalu cepat.
  const handbrake = Math.abs(ahead.curv) > 0.006 && car.speed > targetSpeed * 1.35;

  // Sedikit variasi manusiawi per pembalap (deterministik dari indeks).
  const wobble = Math.sin(car.raceTime * 0.7 + car.index * 2.1) * 0.04;
  return { throttle, brake, steer: Math.max(-1, Math.min(1, steer + wobble)), handbrake };
}

// Autopilot untuk pemain saat mode staged (?shot=...) — memakai logika AI yang sama.
export function autopilotInput(car, track, player) {
  return aiInput(car, track, player, 1 / 60);
}
