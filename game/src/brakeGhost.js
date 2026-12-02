// BRAKE GHOST: titik pengereman terbaik pemain per tikungan direkam dan tampil
// sebagai bola cyan kecil di aspal pada lap berikutnya. Mengerem tepat di bola itu
// memberi "PERFECT BRAKE" + nitro 0,5 detik. Bola hilang bila ban rata-rata < 40%.
import * as THREE from '../vendor/three.module.min.js';

export function createBrakeGhost(track, scene) {
  const bestBrake = new Map(); // cornerIndex -> s (posisi mulai mengerem, paling dekat tikungan)
  const orbs = new Map(); // cornerIndex -> THREE.Mesh
  const orbGeo = new THREE.SphereGeometry(1.2, 20, 14);
  const orbMat = new THREE.MeshBasicMaterial({ color: 0x35d0ff });
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0x35d0ff, transparent: true, opacity: 0.30,
  });
  const haloGeo = new THREE.SphereGeometry(2.5, 20, 14);
  // Cincin penanda di aspal supaya orb terbaca sebagai titik rem, bukan titik jauh.
  const ringGeo = new THREE.RingGeometry(2.4, 3.1, 24);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xffb020, transparent: true, opacity: 0.85, side: THREE.DoubleSide,
  });

  function placeOrb(cornerIndex, s) {
    const p = track.pointAt(s);
    let orb = orbs.get(cornerIndex);
    if (!orb) {
      orb = new THREE.Group();
      const core = new THREE.Mesh(orbGeo, orbMat);
      const halo = new THREE.Mesh(haloGeo, haloMat);
      halo.name = 'halo';
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -0.62;
      ring.name = 'ring';
      orb.add(core); orb.add(halo); orb.add(ring);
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
        if (halo) halo.material.opacity = 0.28 + Math.sin(time * 6) * 0.10;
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

  // Paksa orb ke titik ideal (34 m sebelum apeks) untuk staging cover: titik rem
  // terbaik "lap sebelumnya" yang deterministik, supaya orb selalu di depan mobil.
  function forceSeedForShot(cornerIndex, trackLength) {
    const corner = track.corners[cornerIndex];
    if (!corner) return;
    const s = (corner.s - 34 + trackLength) % trackLength;
    bestBrake.set(cornerIndex, { s, dist: 34 });
    placeOrb(cornerIndex, s);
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

  // Reset ghost (balapan baru): titik rem terbaik lap sebelumnya tidak berlaku.
  function reset() {
    bestBrake.clear();
    for (const orb of orbs.values()) orb.visible = false;
  }

  // Posisi orb sebuah tikungan (untuk label layar di HUD); null bila belum ada orb.
  function orbPosition(cornerIndex) {
    const orb = orbs.get(cornerIndex);
    return orb && orb.visible ? orb.position.clone() : null;
  }

  return { bestBrake, recordBraking, checkPerfectStart, update, seedForShot, forceSeedForShot, nextCorner, orbPosition, reset };
}
