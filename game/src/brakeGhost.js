// BRAKE GHOST: titik pengereman terbaik pemain per tikungan direkam dan tampil
// sebagai bola api kecil di aspal pada lap berikutnya. Mengerem tepat di bola itu
// memberi "PERFECT BRAKE" + nitro 0,5 detik. Bola hilang bila ban rata-rata < 40%.
import * as THREE from '../vendor/three.module.min.js';

export function createBrakeGhost(track, scene) {
  const bestBrake = new Map(); // cornerIndex -> s (posisi mulai mengerem, paling dekat tikungan)
  const orbs = new Map(); // cornerIndex -> THREE.Mesh
  const orbGeo = new THREE.SphereGeometry(0.9, 12, 8);
  const orbMat = new THREE.MeshBasicMaterial({ color: 0xff3b1f });
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xff7a2a, transparent: true, opacity: 0.35,
  });
  const haloGeo = new THREE.SphereGeometry(1.9, 12, 8);

  function placeOrb(cornerIndex, s) {
    const p = track.pointAt(s);
    let orb = orbs.get(cornerIndex);
    if (!orb) {
      orb = new THREE.Group();
      const core = new THREE.Mesh(orbGeo, orbMat);
      const halo = new THREE.Mesh(haloGeo, haloMat);
      halo.name = 'halo';
      orb.add(core); orb.add(halo);
      orb.position.set(p.pos.x, 0.7, p.pos.z);
      scene.add(orb);
      orbs.set(cornerIndex, orb);
    } else {
      orb.position.set(p.pos.x, 0.7, p.pos.z);
    }
    orb.visible = true;
  }

  // Dipanggil tiap frame saat pemain mengerem: rekam bila ini pengereman paling
  // akhir (paling dekat tikungan) yang pernah dilakukan di tikungan itu.
  function recordBraking(car, trackLength) {
    if (!car.brakeHeld || car.speed < 22) return;
    for (const corner of track.corners) {
      // Jarak sepanjang trek dari mobil ke apeks tikungan (maju).
      let dist = corner.s - car.s;
      if (dist < 0) dist += trackLength;
      if (dist > 0 && dist < 110) {
        const prev = bestBrake.get(corner.index);
        // "Terbaik" = mulai mengerem paling dekat dengan tikungan.
        if (prev === undefined || dist < prev.dist) {
          bestBrake.set(corner.index, { s: car.s, dist });
          placeOrb(corner.index, car.s);
        }
      }
    }
  }

  // Cek apakah pemain MULAI mengerem tepat di bola ghost (dalam 12 m).
  // Dipanggil saat transisi rem off -> on.
  function checkPerfectStart(car, trackLength) {
    for (const corner of track.corners) {
      const best = bestBrake.get(corner.index);
      if (!best) continue;
      let d = Math.abs(car.s - best.s);
      d = Math.min(d, trackLength - d);
      if (d < 12) {
        return { corner, perfect: true };
      }
    }
    return { corner: null, perfect: false };
  }

  function update(time, avgTyre) {
    const show = avgTyre >= 40;
    for (const orb of orbs.values()) {
      orb.visible = show;
      if (show) {
        const pulse = 1 + Math.sin(time * 6) * 0.18;
        orb.scale.set(pulse, pulse, pulse);
        const halo = orb.getObjectByName('halo');
        if (halo) halo.material.opacity = 0.25 + Math.sin(time * 6) * 0.12;
      }
    }
  }

  // Untuk mode staged: tanam ghost dari "lap sebelumnya" supaya cover menunjukkan orbs.
  function seedForShot(cornerIndices, trackLength) {
    for (const idx of cornerIndices) {
      const corner = track.corners[idx];
      if (!corner || bestBrake.has(idx)) continue;
      const s = (corner.s - 34 + trackLength) % trackLength;
      bestBrake.set(idx, { s, dist: 34 });
      placeOrb(idx, s);
    }
  }

  function nextCorner(car) {
    let best = null; let bestDist = Infinity;
    for (const corner of track.corners) {
      let dist = corner.s - car.s;
      if (dist < 0) dist += track.length;
      if (dist < bestDist) { bestDist = dist; best = corner; }
    }
    return { corner: best, dist: bestDist };
  }

  return { bestBrake, recordBraking, checkPerfectStart, update, seedForShot, nextCorner };
}
