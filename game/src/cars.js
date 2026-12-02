// 8 pembalap + 8 mobil bernama dengan siluet low-poly BERBEDA.
// Setiap mobil dibangun dari kotak-kotak prosedural (tanpa aset eksternal) dengan
// proporsi, sayap, dan roda yang khas per jenis, plus outline putih tipis.
import * as THREE from '../vendor/three.module.min.js';

// Urutan grid: pemain (Raka) start paling belakang (posisi 8), sesuai balapan nyata.
export const DRIVERS = [
  {
    name: 'Raka Senja', car: 'Komet Senja', kind: 'coupe', color: 0xff6a1a,
    skill: 1.0, power: 1.0, isPlayer: true,
    blurb: 'Pembalap tuan rumah Sirkuit Senja Teluk.',
  },
  {
    name: 'Dara Ombak', car: 'Lumba-Lumba', kind: 'hatch', color: 0x1fb6a6,
    skill: 0.985, power: 0.99,
    blurb: 'Ratu hatchback, rajin menyalip di chicane.',
  },
  {
    name: 'Bimo Karang', car: 'Badak Besi', kind: 'pickup', color: 0xa63a2e,
    skill: 0.965, power: 1.02,
    blurb: 'Pikap berat, kuat di trek lurus.',
  },
  {
    name: 'Sinta Pelangi', car: 'Kunang-Kunang', kind: 'ev', color: 0x8a5cf6,
    skill: 0.975, power: 1.04,
    blurb: 'EV senyap dengan torsi instan.',
  },
  {
    name: 'Agus Dermaga', car: 'Kapal Layar', kind: 'sedan', color: 0x2f6fd0,
    skill: 0.955, power: 0.98,
    blurb: 'Sedan seimbang, veteran dermaga.',
  },
  {
    name: 'Nadia Mercusuar', car: 'Cahaya Utara', kind: 'formula', color: 0xf2c200,
    skill: 0.995, power: 1.03,
    blurb: 'Formula terbuka tercepat di kualifikasi.',
  },
  {
    name: 'Tono Pasir', car: 'Gurun Cepat', kind: 'buggy', color: 0x4caf50,
    skill: 0.945, power: 0.97,
    blurb: 'Buggy lincah, raja jalan berpasir.',
  },
  {
    name: 'Laras Jembatan', car: 'Gajah Putih', kind: 'van', color: 0xe8e8e8,
    skill: 0.935, power: 0.96,
    blurb: 'Van besar yang tak pernah menyerah.',
  },
];

function box(w, h, d, color, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
  m.position.set(x, y, z);
  return m;
}

function addWhiteOutline(group, mesh) {
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(mesh.geometry),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 }),
  );
  edges.position.copy(mesh.position);
  edges.rotation.copy(mesh.rotation);
  edges.scale.copy(mesh.scale);
  group.add(edges);
}

function makeWheel(radius, width) {
  const w = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, width, 12),
    new THREE.MeshLambertMaterial({ color: 0x16181c }),
  );
  w.rotation.z = Math.PI / 2;
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.45, radius * 0.45, width + 0.02, 8),
    new THREE.MeshLambertMaterial({ color: 0xcfd3d8 }),
  );
  hub.rotation.z = Math.PI / 2;
  const g = new THREE.Group();
  g.add(w); g.add(hub);
  return g;
}

function addWheels(group, halfLen, halfW, radius, width) {
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const wheel = makeWheel(radius, width);
      wheel.position.set(sx * halfW, radius, sz * halfLen);
      group.add(wheel);
    }
  }
}

// Membangun mesh mobil dari spesifikasinya. Sumbu: +z = depan mobil.
export function buildCarMesh(spec) {
  const g = new THREE.Group();
  g.name = `Mobil-${spec.car}`;
  const c = spec.color;
  const dark = new THREE.Color(c).multiplyScalar(0.55).getHex();

  if (spec.kind === 'coupe') {
    const body = box(1.9, 0.55, 4.4, c, 0, 0.55, 0); g.add(body); addWhiteOutline(g, body);
    const nose = box(1.7, 0.32, 0.9, dark, 0, 0.42, 1.9); g.add(nose);
    const cabin = box(1.5, 0.5, 1.9, 0x1c2733, 0, 1.05, -0.35); g.add(cabin);
    const wing = box(1.9, 0.08, 0.5, dark, 0, 1.05, -2.05); g.add(wing);
    for (const sx of [-1, 1]) g.add(box(0.08, 0.35, 0.08, dark, sx * 0.8, 0.85, -2.05));
    addWheels(g, 1.45, 0.95, 0.36, 0.3);
  } else if (spec.kind === 'hatch') {
    const body = box(1.85, 0.62, 3.8, c, 0, 0.58, 0); g.add(body); addWhiteOutline(g, body);
    const cabin = box(1.6, 0.62, 2.2, 0x1c2733, 0, 1.18, -0.2); g.add(cabin);
    const roof = box(1.6, 0.08, 2.2, c, 0, 1.52, -0.2); g.add(roof);
    const spoiler = box(1.7, 0.07, 0.4, dark, 0, 1.35, -1.85); g.add(spoiler);
    addWheels(g, 1.25, 0.92, 0.34, 0.28);
  } else if (spec.kind === 'pickup') {
    const body = box(2.0, 0.6, 5.0, c, 0, 0.62, 0); g.add(body); addWhiteOutline(g, body);
    const cab = box(1.85, 0.75, 1.7, 0x1c2733, 0, 1.25, 0.6); g.add(cab);
    const bedWall = box(1.9, 0.35, 1.9, dark, 0, 1.05, -1.45); g.add(bedWall);
    const bumper = box(2.05, 0.25, 0.3, 0x888888, 0, 0.45, 2.5); g.add(bumper);
    addWheels(g, 1.6, 1.0, 0.42, 0.34);
  } else if (spec.kind === 'ev') {
    const body = box(1.95, 0.42, 4.6, c, 0, 0.48, 0); g.add(body); addWhiteOutline(g, body);
    const glass = box(1.7, 0.32, 2.4, 0x10161f, 0, 0.82, -0.2); g.add(glass);
    const lightBar = box(1.9, 0.1, 0.08, 0xffffff, 0, 0.62, 2.31);
    lightBar.material = new THREE.MeshBasicMaterial({ color: 0xbfefff });
    g.add(lightBar);
    const skirt = box(2.0, 0.12, 4.0, dark, 0, 0.28, 0); g.add(skirt);
    addWheels(g, 1.55, 0.95, 0.35, 0.3);
  } else if (spec.kind === 'sedan') {
    const body = box(1.9, 0.58, 4.7, c, 0, 0.57, 0); g.add(body); addWhiteOutline(g, body);
    const cabin = box(1.65, 0.55, 2.3, 0x1c2733, 0, 1.12, -0.25); g.add(cabin);
    const trunk = box(1.8, 0.2, 0.7, dark, 0, 0.9, -2.1); g.add(trunk);
    const grill = box(1.5, 0.18, 0.08, 0x222222, 0, 0.5, 2.36); g.add(grill);
    addWheels(g, 1.55, 0.95, 0.36, 0.3);
  } else if (spec.kind === 'formula') {
    const nose = box(0.7, 0.3, 3.4, c, 0, 0.42, 0.9); g.add(nose);
    const body = box(1.1, 0.5, 2.2, c, 0, 0.55, -0.6); g.add(body); addWhiteOutline(g, body);
    const cockpit = box(0.8, 0.35, 1.0, 0x1c2733, 0, 0.95, -0.5); g.add(cockpit);
    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.26, 10, 8),
      new THREE.MeshLambertMaterial({ color: 0xffffff }),
    );
    helmet.position.set(0, 1.15, -0.5);
    g.add(helmet);
    const wingF = box(1.9, 0.08, 0.5, dark, 0, 0.45, 2.5); g.add(wingF);
    const wingR = box(2.0, 0.1, 0.45, dark, 0, 1.0, -2.2); g.add(wingR);
    for (const sx of [-1, 1]) {
      g.add(box(0.08, 0.55, 0.08, dark, sx * 0.9, 0.75, -2.2));
      g.add(box(0.08, 0.4, 0.08, dark, sx * 0.85, 0.35, 2.5));
    }
    addWheels(g, 1.6, 1.05, 0.38, 0.34);
  } else if (spec.kind === 'buggy') {
    const body = box(1.8, 0.45, 3.9, c, 0, 0.6, 0); g.add(body); addWhiteOutline(g, body);
    const cageMat = new THREE.MeshLambertMaterial({ color: 0x333333 });
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.9, 6), cageMat);
        bar.position.set(sx * 0.7, 1.1, sz * 0.9);
        g.add(bar);
      }
    }
    const cageTop = box(1.5, 0.08, 2.0, 0x333333, 0, 1.55, 0); g.add(cageTop);
    const seat = box(0.9, 0.5, 0.8, 0x222222, 0, 1.0, -0.2); g.add(seat);
    const spare = new THREE.Mesh(
      new THREE.CylinderGeometry(0.4, 0.4, 0.25, 10),
      new THREE.MeshLambertMaterial({ color: 0x16181c }),
    );
    spare.rotation.x = Math.PI / 2;
    spare.position.set(0, 0.95, -1.7);
    g.add(spare);
    addWheels(g, 1.3, 0.95, 0.46, 0.38);
  } else if (spec.kind === 'van') {
    const body = box(2.0, 1.5, 5.0, c, 0, 1.05, 0); g.add(body); addWhiteOutline(g, body);
    const windshield = box(1.8, 0.6, 0.1, 0x1c2733, 0, 1.5, 2.45); g.add(windshield);
    const stripe = box(2.02, 0.25, 4.6, 0xff6a1a, 0, 1.0, 0); g.add(stripe);
    const roofRack = box(1.4, 0.1, 2.6, 0x666666, 0, 1.85, -0.6); g.add(roofRack);
    addWheels(g, 1.6, 1.0, 0.4, 0.32);
  }

  // Lampu depan (emissive kecil) supaya mobil terbaca saat senja.
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff6c0 });
  for (const sx of [-1, 1]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.06), headMat);
    const len = spec.kind === 'formula' ? 2.7 : spec.kind === 'pickup' ? 2.52 : spec.kind === 'van' ? 2.52 : 2.2;
    lamp.position.set(sx * 0.62, 0.6, len);
    g.add(lamp);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  return g;
}
