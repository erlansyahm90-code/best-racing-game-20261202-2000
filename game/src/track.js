// Sirkuit Senja Teluk: satu sirkuit pantai saat matahari terbenam, 12 tikungan bernama.
// Jalur didefinisikan sebagai spline tertutup Catmull-Rom; semua geometri (aspal, kerb,
// chevron zona pengereman, garis finis, landmark) dibangun prosedural dari spline itu.
import * as THREE from '../vendor/three.module.min.js';

export const TRACK_WIDTH = 12;
export const HALF_WIDTH = TRACK_WIDTH / 2;
export const SAMPLES = 1000;

// Titik kontrol sirkuit (meter, bidang x/z). Bentuk: loop pantai dengan hairpin,
// chicane, dan S-bend; sisi barat berbatasan dengan laut.
const CONTROL_POINTS = [
  [0, -330], [190, -310], [340, -230], [390, -70], [310, 70], [350, 250],
  [210, 340], [30, 310], [-130, 350], [-270, 270], [-340, 120], [-310, -40],
  [-390, -170], [-270, -270], [-130, -310],
];

// 12 tikungan bernama, diurutkan mengikuti arah balapan (berdasarkan posisi s).
export const CORNER_NAMES = [
  'Tikungan Mercusuar', 'S Dermaga', 'Jembatan Senja', 'Tikungan Tangki',
  'Blind Crest Bukit Pasir', 'Hairpin Teluk', 'Chicane Nelayan', 'Tikungan Ombak',
  'Decreasing Radius Karang', 'Tikungan Senja', 'S-Bend Pelabuhan', 'Tikungan Pesisir',
];

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createTrack() {
  const pts = CONTROL_POINTS.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.55);

  // Sampel padat di sepanjang spline: posisi, tangen, normal, kurvatur, jarak kumulatif.
  const samples = [];
  let length = 0;
  let prev = curve.getPointAt(0);
  for (let i = 0; i < SAMPLES; i += 1) {
    const u = i / SAMPLES;
    const p = curve.getPointAt(u);
    const t = curve.getTangentAt(u);
    t.y = 0; t.normalize();
    const n = new THREE.Vector3(-t.z, 0, t.x); // normal kiri
    if (i > 0) length += p.distanceTo(prev);
    samples.push({ pos: p.clone(), tan: t, nor: n, s: length, curv: 0 });
    prev = p;
  }
  // Tutup loop: jarak dari sampel terakhir kembali ke awal.
  length += samples[0].pos.distanceTo(prev);
  for (const sm of samples) sm.s = (sm.s / length) * length;
  // Kurvatur dari perubahan arah tangen antar sampel tetangga.
  for (let i = 0; i < SAMPLES; i += 1) {
    const a = samples[(i - 2 + SAMPLES) % SAMPLES].tan;
    const b = samples[(i + 2) % SAMPLES].tan;
    const ds = (4 * length) / SAMPLES;
    const cross = a.x * b.z - a.z * b.x;
    samples[i].curv = cross / ds;
  }
  // Haluskan kurvatur (rata-rata bergerak) supaya target kecepatan AI tidak berisik.
  const raw = samples.map((s) => s.curv);
  for (let i = 0; i < SAMPLES; i += 1) {
    let sum = 0;
    for (let k = -6; k <= 6; k += 1) sum += raw[(i + k + SAMPLES) % SAMPLES];
    samples[i].curv = sum / 13;
  }

  // Cari 12 puncak kurvatur sebagai tikungan: puncak lokal di atas ambang, berjauhan.
  const peaks = [];
  for (let i = 0; i < SAMPLES; i += 1) {
    const c = Math.abs(samples[i].curv);
    if (c > 0.0016
      && c >= Math.abs(samples[(i - 1 + SAMPLES) % SAMPLES].curv)
      && c >= Math.abs(samples[(i + 1) % SAMPLES].curv)) {
      peaks.push({ i, c });
    }
  }
  peaks.sort((a, b) => b.c - a.c);
  const picked = [];
  for (const p of peaks) {
    if (picked.length >= 12) break;
    const tooClose = picked.some((q) => {
      const d = Math.abs(p.i - q.i);
      return Math.min(d, SAMPLES - d) < 45;
    });
    if (!tooClose) picked.push(p);
  }
  // Bila puncak kurang dari 12, isi dengan titik-titik berjarak merata.
  let fill = 0;
  while (picked.length < 12) {
    const i = Math.floor((fill * SAMPLES) / 12);
    fill += 1;
    if (!picked.some((q) => Math.abs(q.i - i) < 30)) picked.push({ i, c: 0 });
  }
  picked.sort((a, b) => a.i - b.i);
  const corners = picked.map((p, idx) => {
    const sm = samples[p.i];
    return {
      index: idx,
      name: CORNER_NAMES[idx],
      s: sm.s,
      sampleIndex: p.i,
      curv: sm.curv,
      dir: sm.curv > 0 ? 'kiri' : 'kanan',
      // Zona pengereman mulai 90 m sebelum apeks.
      brakeS: (sm.s - 90 + length) % length,
    };
  });

  function pointAt(s) {
    const w = ((s % length) + length) % length;
    const fi = (w / length) * SAMPLES;
    const i0 = Math.floor(fi) % SAMPLES;
    const i1 = (i0 + 1) % SAMPLES;
    const f = fi - Math.floor(fi);
    const a = samples[i0];
    const b = samples[i1];
    const pos = a.pos.clone().lerp(b.pos, f);
    const tan = a.tan.clone().lerp(b.tan, f).normalize();
    const nor = new THREE.Vector3(-tan.z, 0, tan.x);
    const curv = a.curv + (b.curv - a.curv) * f;
    return { pos, tan, nor, curv, s: w, index: i0 };
  }

  // Cari sampel terdekat dari posisi (x,z), mulai dari tebakan indeks sebelumnya.
  function nearestS(x, z, hint) {
    let best = hint | 0;
    let bestD = Infinity;
    const span = 60;
    for (let k = -span; k <= span; k += 1) {
      const i = (((hint + k) % SAMPLES) + SAMPLES) % SAMPLES;
      const dx = samples[i].pos.x - x;
      const dz = samples[i].pos.z - z;
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
    // Perbaiki dengan pencarian lokal di sekitar pemenang.
    for (let k = -3; k <= 3; k += 1) {
      const i = (((best + k) % SAMPLES) + SAMPLES) % SAMPLES;
      const dx = samples[i].pos.x - x;
      const dz = samples[i].pos.z - z;
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
    const sm = samples[best];
    const dx = x - sm.pos.x;
    const dz = z - sm.pos.z;
    const lat = dx * sm.nor.x + dz * sm.nor.z;
    return { s: sm.s, index: best, lat, dist: Math.sqrt(bestD) };
  }

  return { curve, samples, length, corners, pointAt, nearestS };
}

// ---------- Pembangunan geometri ----------

function ribbonGeometry(track, offsetA, offsetB, y) {
  const { samples } = track;
  const n = samples.length;
  const positions = new Float32Array((n + 1) * 2 * 3);
  const uvs = new Float32Array((n + 1) * 2 * 2);
  const indices = [];
  for (let i = 0; i <= n; i += 1) {
    const sm = samples[i % n];
    const ax = sm.pos.x + sm.nor.x * offsetA;
    const az = sm.pos.z + sm.nor.z * offsetA;
    const bx = sm.pos.x + sm.nor.x * offsetB;
    const bz = sm.pos.z + sm.nor.z * offsetB;
    positions.set([ax, y, az, bx, y, bz], i * 6);
    uvs.set([0, i / 8, 1, i / 8], i * 4);
    if (i < n) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function checkerTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 32;
  const g = c.getContext('2d');
  const cell = 16;
  for (let y = 0; y < 2; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      g.fillStyle = (x + y) % 2 === 0 ? '#f5f5f5' : '#111111';
      g.fillRect(x * cell, y * cell, cell, cell);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildTrackScene(scene, track) {
  const rng = mulberry32(20261202);
  const group = new THREE.Group();
  group.name = 'SirkuitSenjaTeluk';

  // Tanah dasar: pasir gelap; laut di sisi barat (x < -410); langit senja via fog + background.
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(1400, 1400),
    new THREE.MeshLambertMaterial({ color: 0x8a6f4d }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.15;
  group.add(ground);
  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(520, 1400),
    new THREE.MeshLambertMaterial({ color: 0x1d4e6b, transparent: true, opacity: 0.96 }),
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(-670, 0.05, 0);
  group.add(sea);
  // Garis pantai berpasir.
  const beach = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 1400),
    new THREE.MeshLambertMaterial({ color: 0xc9a06a }),
  );
  beach.rotation.x = -Math.PI / 2;
  beach.position.set(-395, -0.05, 0);
  group.add(beach);

  // Aspal: satu warna gelap, pita tunggal.
  const road = new THREE.Mesh(
    ribbonGeometry(track, -HALF_WIDTH, HALF_WIDTH, 0.02),
    new THREE.MeshLambertMaterial({ color: 0x2b2e35 }),
  );
  group.add(road);
  // Bahu jalan.
  const shoulder = new THREE.Mesh(
    ribbonGeometry(track, -HALF_WIDTH - 2.2, HALF_WIDTH + 2.2, 0.0),
    new THREE.MeshLambertMaterial({ color: 0x3a3f47 }),
  );
  group.add(shoulder);
  // Garis tepi putih.
  for (const side of [-1, 1]) {
    const line = new THREE.Mesh(
      ribbonGeometry(track, side * (HALF_WIDTH - 0.35), side * (HALF_WIDTH - 0.05), 0.05),
      new THREE.MeshBasicMaterial({ color: 0xe8e8e8 }),
    );
    group.add(line);
  }
  // Garis tengah putus-putus kuning. Geometri WAJIB diputar rata dulu —
  // bidang XY bawaan berdiri vertikal dan terbaca sebagai tiang kuning
  // di tengah jalan pada tangkapan kamera rendah.
  {
    const dashGeo = new THREE.PlaneGeometry(0.35, 4);
    dashGeo.rotateX(-Math.PI / 2);
    const dashMat = new THREE.MeshBasicMaterial({ color: 0xd8b13a });
    const dashes = new THREE.InstancedMesh(dashGeo, dashMat, 320);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    let di = 0;
    for (let i = 0; i < track.samples.length && di < 320; i += 1) {
      if (i % 3 !== 0) continue;
      const sm = track.samples[i];
      const ang = Math.atan2(sm.tan.x, sm.tan.z);
      q.setFromAxisAngle(up, ang);
      m.compose(new THREE.Vector3(sm.pos.x, 0.06, sm.pos.z), q, new THREE.Vector3(1, 1, 1));
      dashes.setMatrixAt(di, m);
      di += 1;
    }
    dashes.count = di;
    group.add(dashes);
  }

  // Kerb merah-putih tebal di kedua sisi tiap tikungan.
  {
    const kerbGeo = new THREE.BoxGeometry(1.1, 0.12, 2.4);
    const redMat = new THREE.MeshLambertMaterial({ color: 0xc22e2e });
    const whiteMat = new THREE.MeshLambertMaterial({ color: 0xf2f2f2 });
    const perCorner = 16;
    const total = track.corners.length * 2 * perCorner;
    const red = new THREE.InstancedMesh(kerbGeo, redMat, Math.ceil(total / 2));
    const white = new THREE.InstancedMesh(kerbGeo, whiteMat, Math.ceil(total / 2));
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    let ri = 0; let wi = 0;
    for (const corner of track.corners) {
      for (const side of [-1, 1]) {
        for (let k = 0; k < perCorner; k += 1) {
          const s = corner.s - 18 + (k * 36) / perCorner;
          const p = track.pointAt(s);
          const off = side * (HALF_WIDTH + 0.55);
          const ang = Math.atan2(p.tan.x, p.tan.z);
          q.setFromAxisAngle(up, ang);
          m.compose(
            new THREE.Vector3(p.pos.x + p.nor.x * off, 0.08, p.pos.z + p.nor.z * off),
            q, new THREE.Vector3(1, 1, 1),
          );
          if ((k + (side > 0 ? 1 : 0)) % 2 === 0) red.setMatrixAt(ri, m), ri += 1;
          else white.setMatrixAt(wi, m), wi += 1;
        }
      }
    }
    red.count = ri; white.count = wi;
    group.add(red); group.add(white);
  }

  // Chevron putih di zona pengereman sebelum tiap tikungan (tanda titik rem).
  {
    const shape = new THREE.Shape();
    shape.moveTo(-0.7, 0); shape.lineTo(0.7, 0); shape.lineTo(0, 1.7); shape.closePath();
    const chevGeo = new THREE.ShapeGeometry(shape);
    const chevMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    for (const corner of track.corners) {
      for (let k = 0; k < 5; k += 1) {
        const s = corner.s - 84 + k * 14;
        const p = track.pointAt(s);
        const mesh = new THREE.Mesh(chevGeo, chevMat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.rotation.z = Math.atan2(p.tan.x, p.tan.z) + Math.PI;
        mesh.position.set(p.pos.x, 0.07, p.pos.z);
        group.add(mesh);
      }
    }
  }

  // Garis finis kotak-kotak + gantry start/finis.
  {
    const p0 = track.pointAt(0);
    const fin = new THREE.Mesh(
      new THREE.PlaneGeometry(TRACK_WIDTH, 4),
      new THREE.MeshBasicMaterial({ map: checkerTexture() }),
    );
    fin.rotation.x = -Math.PI / 2;
    fin.rotation.z = Math.atan2(p0.tan.x, p0.tan.z);
    fin.position.set(p0.pos.x, 0.08, p0.pos.z);
    group.add(fin);
    // Gantry: dua tiang + papan nama sirkuit.
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x222831 });
    for (const side of [-1, 1]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 7, 8), poleMat);
      pole.position.set(
        p0.pos.x + p0.nor.x * side * (HALF_WIDTH + 1.2), 3.5,
        p0.pos.z + p0.nor.z * side * (HALF_WIDTH + 1.2),
      );
      group.add(pole);
    }
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(TRACK_WIDTH + 4, 1.6, 0.4),
      new THREE.MeshLambertMaterial({ color: 0xff6a1a }),
    );
    board.position.set(p0.pos.x, 6.6, p0.pos.z);
    board.rotation.y = Math.atan2(p0.tan.x, p0.tan.z);
    group.add(board);
  }

  // ---- Landmark ----
  const stone = new THREE.MeshLambertMaterial({ color: 0x9a938a });
  const whitePaint = new THREE.MeshLambertMaterial({ color: 0xf5efe6 });
  const redPaint = new THREE.MeshLambertMaterial({ color: 0xc22e2e });

  // Mercusuar di dekat Tikungan Mercusuar (tikungan pertama).
  {
    const c0 = track.corners[0];
    const p = track.pointAt(c0.s);
    const base = new THREE.Vector3(p.pos.x + p.nor.x * -26, 0, p.pos.z + p.nor.z * -26);
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3.2, 22, 12), whitePaint);
    tower.position.set(base.x, 11, base.z);
    group.add(tower);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(2.45, 2.45, 2.4, 12), redPaint);
    band.position.set(base.x, 15, base.z);
    group.add(band);
    const lamp = new THREE.Mesh(
      new THREE.SphereGeometry(1.6, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xffe9a8 }),
    );
    lamp.position.set(base.x, 23, base.z);
    lamp.name = 'lighthouseLamp';
    group.add(lamp);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.6, 2.4, 12), redPaint);
    roof.position.set(base.x, 25, base.z);
    group.add(roof);
  }

  // Jembatan kabel di atas tikungan ke-3: dua menara + kabel + dek.
  {
    const c2 = track.corners[2];
    const p = track.pointAt(c2.s);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(TRACK_WIDTH + 10, 0.8, 6), stone);
    deck.position.set(p.pos.x, 8.5, p.pos.z);
    deck.rotation.y = Math.atan2(p.tan.x, p.tan.z);
    group.add(deck);
    for (const side of [-1, 1]) {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(1.2, 12, 1.2), redPaint);
      tower.position.set(
        p.pos.x + p.nor.x * side * (HALF_WIDTH + 4), 6,
        p.pos.z + p.nor.z * side * (HALF_WIDTH + 4),
      );
      group.add(tower);
    }
  }

  // Dermaga kayu menjorok ke laut (barat).
  {
    const pier = new THREE.Group();
    const wood = new THREE.MeshLambertMaterial({ color: 0x7a5a38 });
    for (let i = 0; i < 10; i += 1) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(6, 0.4, 3), wood);
      plank.position.set(-430 - i * 6, 1.2, 120);
      pier.add(plank);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 3, 6), wood);
      post.position.set(-430 - i * 6, 0, 118.4);
      pier.add(post);
    }
    group.add(pier);
  }

  // Tangki minyak di dekat Tikungan Tangki.
  {
    const c3 = track.corners[3];
    const p = track.pointAt(c3.s);
    const tankMat = new THREE.MeshLambertMaterial({ color: 0xd8d3c8 });
    const rustMat = new THREE.MeshLambertMaterial({ color: 0xb0703a });
    [[-30, 8, 0], [-22, 6, 10], [-34, 5, -12]].forEach(([dx, r, dz], i) => {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 9, 16), i === 1 ? rustMat : tankMat);
      t.position.set(p.pos.x + p.nor.x * dx, 4.5, p.pos.z + p.nor.z * dz);
      group.add(t);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2), i === 1 ? rustMat : tankMat);
      cap.position.set(p.pos.x + p.nor.x * dx, 9, p.pos.z + p.nor.z * dz);
      group.add(cap);
    });
  }

  // Tribun penonton di dekat garis finis + lampu sorot. Barisan kursi diberi
  // kerumunan warna-warni + atap oranye + dinding belakang terang supaya
  // terbaca sebagai tribun hidup, bukan dinding gelap polos di cover.
  // PERBAIKAN R4: sumbu panjang kotak harus di arah tan (sejajar trek) —
  // rotasi standAngle memetakan sumbu X lokal ke arah nor, jadi geometri
  // lama (40 di X) membuat tribun tampil sebagai dinding tegak lurus
  // selebar 40 m yang menutupi separuh frame cover; kini panjang 40 di Z.
  {
    const p0 = track.pointAt(0);
    const standMat = new THREE.MeshLambertMaterial({ color: 0x5a6c8f });
    const standAngle = Math.atan2(p0.tan.x, p0.tan.z);
    for (let r = 0; r < 3; r += 1) {
      const row = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.2, 40), standMat);
      row.position.set(
        p0.pos.x + p0.nor.x * (HALF_WIDTH + 16 + r * 2.4), 0.6 + r * 1.2,
        p0.pos.z + p0.nor.z * (HALF_WIDTH + 16 + r * 2.4),
      );
      row.rotation.y = standAngle;
      group.add(row);
    }
    // Dinding belakang + atap oranye (senada gantry finis).
    const backWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 4.6, 40),
      new THREE.MeshLambertMaterial({ color: 0xd8cfc0 }),
    );
    backWall.position.set(
      p0.pos.x + p0.nor.x * (HALF_WIDTH + 23.6), 2.3,
      p0.pos.z + p0.nor.z * (HALF_WIDTH + 23.6),
    );
    backWall.rotation.y = standAngle;
    group.add(backWall);
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(9, 0.5, 42),
      new THREE.MeshLambertMaterial({ color: 0xff6a1a }),
    );
    roof.position.set(
      p0.pos.x + p0.nor.x * (HALF_WIDTH + 19.8), 5.4,
      p0.pos.z + p0.nor.z * (HALF_WIDTH + 19.8),
    );
    roof.rotation.y = standAngle;
    group.add(roof);
    // Kerumunan: titik-titik warna di atas tiap baris kursi.
    {
      const crowdGeo = new THREE.BoxGeometry(0.55, 0.8, 0.55);
      const crowdMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
      const crowd = new THREE.InstancedMesh(crowdGeo, crowdMat, 150);
      const palette = [0xff3b30, 0xffd23f, 0x37d67a, 0x2f6fd0, 0xffffff, 0xff6a1a, 0xff7fd0]
        .map((h) => new THREE.Color(h));
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), standAngle);
      const one = new THREE.Vector3(1, 1, 1);
      let ci = 0;
      for (let r = 0; r < 3 && ci < 150; r += 1) {
        for (let k = 0; k < 50 && ci < 150; k += 1) {
          const along = -19 + k * 0.78 + (rng() - 0.5) * 0.3;
          const off = HALF_WIDTH + 16 + r * 2.4;
          const px = p0.pos.x + p0.nor.x * off + p0.tan.x * along;
          const pz = p0.pos.z + p0.nor.z * off + p0.tan.z * along;
          m.compose(new THREE.Vector3(px, 1.55 + r * 1.2, pz), q, one);
          crowd.setMatrixAt(ci, m);
          crowd.setColorAt(ci, palette[Math.floor(rng() * palette.length)]);
          ci += 1;
        }
      }
      crowd.count = ci;
      group.add(crowd);
    }
    for (let i = 0; i < 6; i += 1) {
      const s = (i / 6) * track.length;
      const p = track.pointAt(s);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 11, 6), stone);
      pole.position.set(p.pos.x + p.nor.x * (HALF_WIDTH + 9), 5.5, p.pos.z + p.nor.z * (HALF_WIDTH + 9));
      group.add(pole);
      const head = new THREE.Mesh(
        new THREE.BoxGeometry(2.2, 0.8, 0.6),
        new THREE.MeshBasicMaterial({ color: 0xfff2c0 }),
      );
      head.position.set(p.pos.x + p.nor.x * (HALF_WIDTH + 9), 11, p.pos.z + p.nor.z * (HALF_WIDTH + 9));
      group.add(head);
    }
  }

  // Pohon palem tersebar di luar tikungan (batang + tajuk).
  {
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x6b4a2a });
    const leafMat = new THREE.MeshLambertMaterial({ color: 0x2e7d32 });
    for (let i = 0; i < 46; i += 1) {
      const s = rng() * track.length;
      const p = track.pointAt(s);
      const side = rng() > 0.5 ? 1 : -1;
      const off = HALF_WIDTH + 10 + rng() * 26;
      const x = p.pos.x + p.nor.x * side * off;
      const z = p.pos.z + p.nor.z * side * off;
      if (x < -400) continue; // jangan tumbuh di laut
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.35, 5 + rng() * 2, 6), trunkMat);
      trunk.position.set(x, 2.5, z);
      trunk.rotation.z = (rng() - 0.5) * 0.2;
      group.add(trunk);
      const crown = new THREE.Mesh(new THREE.SphereGeometry(1.8 + rng(), 8, 6), leafMat);
      crown.scale.y = 0.55;
      crown.position.set(x, 5.6, z);
      group.add(crown);
    }
  }

  // Semak belukar di infield supaya tanah tidak kosong.
  {
    const bushMat = new THREE.MeshLambertMaterial({ color: 0x4a6b2f });
    const bushMat2 = new THREE.MeshLambertMaterial({ color: 0x5d7a35 });
    for (let i = 0; i < 70; i += 1) {
      const x = -390 + rng() * 780;
      const z = -340 + rng() * 690;
      // Jarak global ke trek (brute force per 5 sampel — hanya saat load).
      let minD2 = Infinity;
      for (let s = 0; s < track.samples.length; s += 5) {
        const dx = track.samples[s].pos.x - x;
        const dz = track.samples[s].pos.z - z;
        const d2 = dx * dx + dz * dz;
        if (d2 < minD2) minD2 = d2;
      }
      if (minD2 < 16 * 16) continue;
      const bush = new THREE.Mesh(
        new THREE.SphereGeometry(1.5 + rng() * 2.5, 7, 5),
        rng() > 0.5 ? bushMat : bushMat2,
      );
      bush.scale.y = 0.5;
      bush.position.set(x, 0.4, z);
      group.add(bush);
    }
  }

  // Matahari terbenam di barat + awan tipis.
  const sun = new THREE.Mesh(
    new THREE.CircleGeometry(60, 32),
    new THREE.MeshBasicMaterial({ color: 0xffb347, fog: false }),
  );
  sun.position.set(-640, 90, -80);
  sun.lookAt(0, 40, 0);
  group.add(sun);
  const sunGlow = new THREE.Mesh(
    new THREE.CircleGeometry(110, 32),
    new THREE.MeshBasicMaterial({ color: 0xff7e3d, transparent: true, opacity: 0.35, fog: false }),
  );
  sunGlow.position.set(-645, 90, -80);
  sunGlow.lookAt(0, 40, 0);
  group.add(sunGlow);
  for (let i = 0; i < 8; i += 1) {
    const cloud = new THREE.Mesh(
      new THREE.SphereGeometry(26 + rng() * 22, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffd9c0, transparent: true, opacity: 0.7, fog: false }),
    );
    cloud.scale.y = 0.28;
    cloud.position.set(-500 + rng() * 900, 120 + rng() * 60, -420 + rng() * 700);
    group.add(cloud);
  }

  scene.add(group);
  return group;
}
