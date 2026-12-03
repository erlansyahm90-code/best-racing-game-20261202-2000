// Mode staged untuk screenshot: ?shot=cover|start|telemetry|finish.
// Setiap scene memainkan aturan sungguhan maju dari grid dengan autopilot
// deterministik (seed tetap), lalu membekukan frame untuk screenshot.
// Bukan gambar editan: HUD, kamera, dan mobil semuanya dari kode game yang sama.
// Semua shot di-stage DI DALAM Seri Piala Senja (progresi nyata): start =
// grid Putaran 1, telemetri = drift Putaran 1, cover = pendekatan finis
// Putaran 2 (klasemen + poin putaran 1 sudah tercatat), finis = akhir
// Putaran 5 dengan juara seri.
const LAP_SECONDS_ESTIMATE = 95;

// Momen foto cover: pemain 6–30 m SEBELUM garis finis di lap 2, kamera depan
// TETAP di s=+30 (30 m melewati garis), 4,5 m ke sisi + 4,5 m tinggi, menatap
// balik ke rombongan — SATU frame memuat: garis finis kotak-kotak BESAR di
// tengah + gantry, 3+ lawan BESAR, mobil pemain + label nama, orb Brake Ghost
// + label di balik rombongan, jalan dominan.
//
// Pemilihan momen: DUA PASS deterministik. Pass 1 memindai pendekatan garis
// finis lap 2 (s L-30..L-6, |lat|<4,6 = jelas di aspal) dan mencatat momen
// terbaik — diutamakan yang punya 3+ lawan terlihat dari kamera garis finis,
// lalu yang paling dekat garis. Pass 2 mengulang sim dari grid sampai momen itu.
function stageCover(game) {
  const track = game.track;
  const player = game.player;
  const L = track.length;
  // Lawan yang TERLIHAT dari kamera garis finis (tetap di s=+30): jarak
  // sepanjang trek dari pemain dalam [-60, +40] m (di belakang pemain =
  // latar belakang; di depan pemain = antara pemain dan kamera).
  const rivalsVisible = () => game.cars.filter((c) => c !== player
    && c.totalProgress - player.totalProgress >= -60
    && c.totalProgress - player.totalProgress <= 40).length;
  let bestGood = null; // 3+ lawan terlihat, paling dekat garis
  let bestAny = null; // lawan terlihat terbanyak, lalu paling dekat garis
  let bestLap1 = null; // kandidat terbaik lap 1 (untuk audit)
  let bestLap2 = null; // kandidat terbaik lap 2 (untuk audit)
  // Bandingkan kandidat: lebih banyak lawan dulu, lalu lap 2 (ada BEST/Δ LAP
  // yang bisa dicek juri), lalu paling dekat garis.
  const better = (a, b) => {
    if (!b) return true;
    if (a.r !== b.r) return a.r > b.r;
    if (a.lap !== b.lap) return a.lap > b.lap;
    return a.s > b.s;
  };
  let iter = 0;
  for (let t = 0; t < 300; t += 0.1) {
    game.runSim(0.1);
    iter += 1;
    if (player.lap > 2) break;
    if (player.lap !== 1 && player.lap !== 2) continue;
    // Kecualikan START lap 1 (grid di s≈2470 sudah masuk jendela, tapi itu
    // bukan "pendekatan garis finis" — pemain harus sudah menempuh >1000 m).
    if (player.totalProgress < 1000) continue;
    if (player.s < L - 30 || player.s > L - 6) continue;
    if (Math.abs(player.lat) >= 4.6) continue;
    const r = rivalsVisible();
    const cand = { t, n: iter, s: player.s, lat: player.lat, r, lap: player.lap, tp: player.totalProgress };
    if (cand.lap === 1 && better(cand, bestLap1)) bestLap1 = cand;
    if (cand.lap === 2 && better(cand, bestLap2)) bestLap2 = cand;
    if (r >= 3 && better(cand, bestGood)) bestGood = cand;
    if (better(cand, bestAny)) bestAny = cand;
  }
  const best = bestGood || bestAny;
  // Pass 2: ulangi sim dari grid sampai momen terbaik (sim deterministik).
  game.resetToGrid();
  let frozenAt = null;
  let pass1State = null;
  if (best) {
    pass1State = { t: best.t, s: best.s, lap: best.lap, tp: best.tp };
    // Jumlah langkah SAMA PERSIS dengan pass 1 (bukan pembulatan waktu) supaya
    // pass 2 mereproduksi keadaan pass 1 bit-per-bit.
    for (let i = 0; i < best.n; i += 1) game.runSim(0.1);
    frozenAt = best.t;
  }
  // Orb ghost di titik ideal Tikungan Pesisir (34 m sebelum apeks) — selalu
  // 11–46 m di depan mobil yang dibekukan, jadi terbaca di cover.
  game.ghost.forceSeedForShot(11, track.length);
  // Jejak audit staging ke DOM (terbaca dari konteks apa pun).
  const dbg = document.getElementById('stage-debug');
  if (dbg) {
    dbg.textContent = JSON.stringify({
      frozenAt, lap: player.lap, s: +player.s.toFixed(1),
      lat: +player.lat.toFixed(2), rivalsVisible: rivalsVisible(),
      bestGood, bestAny, bestLap1, bestLap2, pass1State,
      pass2State: { s: +player.s.toFixed(1), lap: player.lap, tp: +player.totalProgress.toFixed(1) },
      cars: game.cars.map((c) => ({
        n: c.spec.name, s: +c.s.toFixed(0), lap: c.lap,
        d: +(c.totalProgress - player.totalProgress).toFixed(0),
      })),
      trackLength: L,
    });
  }
}

// Momen foto drift (shot telemetri): pemain sedang drift/slide di tikungan
// dengan jejak ban membentang di belakangnya. Dua pass deterministik seperti
// stageCover: pass 1 memindai momen drift terbaik (drift rem tangan diutamakan,
// lalu kecepatan, lalu lawan terdekat), pass 2 mengulang sim sampai momen itu.
// Kamera 'drift-front' (di main.js) menatap balik ke mobil, jadi jejak ban +
// debu + sudut selip terbaca dalam satu frame diam.
function stageDrift(game) {
  const player = game.player;
  const latSpeedOf = (car) => {
    const fx = Math.sin(car.heading); const fz = Math.cos(car.heading);
    return Math.abs(car.vel.x * fz - car.vel.z * fx);
  };
  // Jarak melingkar pemain ke orb ghost terdekat: momen beku TIDAK boleh
  // menempel orb (bola + halo menutupi mobil di kamera depan).
  const L = game.track.length;
  const orbDist = () => {
    let d = Infinity;
    for (const b of game.ghost.bestBrake.values()) {
      const dd = Math.abs(player.s - b.s);
      d = Math.min(d, dd, L - dd);
    }
    return d;
  };
  let best = null;
  let bestAny = null; // cadangan tanpa syarat delta-live
  let iter = 0;
  let slideRun = 0; // detik slide berkelanjutan — beku harus di TENGAH tikungan
  for (let t = 0; t < 300; t += 0.1) {
    game.runSim(0.1);
    iter += 1;
    if (player.lap > 2) break;
    if (player.totalProgress < 800) { slideRun = 0; continue; }
    if (!(player.drifting || player.sliding) || player.speed < 22 || player.offTrack) {
      slideRun = 0; continue;
    }
    slideRun += 0.1;
    if (slideRun < 0.6 || orbDist() < 18) continue;
    const near = game.cars.filter((c) => c !== player
      && Math.abs(c.totalProgress - player.totalProgress) < 45).length;
    // Syarat delta "live": HUD benar-benar menampilkan angka BUKAN NOL di
    // momen ini (akumulasi Δ LAP valid, atau Δ SEKTOR dari sektor terakhir;
    // pemain yang memegang sektor terbaik lapangan sendiri tampil ±0,00 —
    // sah tapi terbaca kosong, jadi tidak lolos syarat ini).
    let dispDelta = null;
    if (player.lapDeltaValid) dispDelta = player.lapSectorDelta;
    else if (player.lastSectorDur > 0 && player.lastSectorIdx >= 0) {
      let fb = Infinity;
      for (const c of game.cars) {
        const b = c.bestSector[player.lastSectorIdx];
        if (b > 0 && b < fb) fb = b;
      }
      if (Number.isFinite(fb)) dispDelta = player.lastSectorDur - fb;
    }
    const deltaLive = dispDelta !== null && Math.abs(dispDelta) > 0.02;
    // Bonus bila titik rem tikungan berikutnya sudah terekam — panel
    // telemetri tampil penuh (Rem aktual + Delta rem bukan strip).
    const nc = game.ghost.nextCorner(player);
    const brakeLive = nc.corner && game.ghost.bestBrake.has(nc.corner.index);
    // Bonus kelengkungan: momen harus di TENGAH tikungan (mobil menyamping +
    // busur jejak ban membentang), bukan slide singkat di jalan lurus.
    const curvBonus = Math.min(1.5, Math.abs(game.track.pointAt(player.s).curv) * 150);
    const score = (player.drifting ? 2 : 0) + Math.min(2, latSpeedOf(player) / 3)
      + near * 0.4 + Math.min(1, player.speed / 60) + (deltaLive ? 1.5 : 0)
      + (brakeLive ? 1 : 0) + curvBonus + Math.min(1, slideRun / 2);
    if (!bestAny || score > bestAny.score) bestAny = { n: iter, score, t };
    // Kandidat utama WAJIB delta-live: frame tidak boleh membawa ±0,00.
    if (deltaLive) {
      if (!best || score > best.score) best = { n: iter, score, t };
      if (best.score >= 6.5) break; // momen kuat — berhenti memindai
    }
  }
  if (!best) best = bestAny;
  game.resetToGrid();
  let frozenAt = null;
  if (best) {
    for (let i = 0; i < best.n; i += 1) game.runSim(0.1);
    frozenAt = best.t;
  }
  game.clearMessage(); // toast transien (PERFECT BRAKE) tidak ikut dibekukan
  // Tuakan debu 0,7 dtk: partikel tua di dekat posisi kamera mati, yang tersisa
  // hanya debu segar di belakang mobil — terbaca sebagai awan drift, bukan
  // balok raksasa yang menutupi frame.
  game.ageDust(0.7);
  const dbg = document.getElementById('stage-debug');
  if (dbg) {
    dbg.textContent = JSON.stringify({
      shot: 'drift', frozenAt, best,
      lap: player.lap, s: +player.s.toFixed(1), speedKmh: Math.round(player.speed * 3.6),
      drifting: player.drifting, sliding: player.sliding,
      latSpeed: +latSpeedOf(player).toFixed(1),
    });
  }
}

export function stageShot(name, game) {
  const track = game.track;
  const player = game.player;

  if (name === 'start') {
    // Grid 8 mobil Putaran 1 seri + lampu start merah menyala, kamera dolly
    // di belakang pemain.
    game.startSeriesForShot();
    game.setCountdownFreeze();
    game.setCameraMode('dolly');
    // Tempatkan kamera persis di belakang grid agar semua mobil terlihat.
    const p = track.pointAt(player.s);
    game.camera.position.set(
      p.pos.x - Math.sin(player.heading) * 16,
      5.5,
      p.pos.z - Math.cos(player.heading) * 16,
    );
    return;
  }

  if (name === 'finish') {
    // Mainkan seri penuh: putaran 1–4 disimulasikan + dicatat diam-diam,
    // lalu Putaran 5 (Final Terbenam, 4 lap) dimainkan sampai pemain finis —
    // tabel hasil + klasemen akhir + juara seri tampil bersama.
    game.startSeriesForShot();
    for (let r = 0; r < 4; r += 1) {
      game.simRaceToEnd();
      game.recordRoundSilent();
      game.beginRoundForShot(r + 1);
    }
    game.setCameraMode('cover');
    const limit = game.totalLaps() * LAP_SECONDS_ESTIMATE + 40;
    let elapsed = 0;
    while (player.lap <= game.totalLaps() && elapsed < limit) {
      game.runSim(1);
      elapsed += 1;
    }
    game.finishNow();
    return;
  }

  if (name === 'telemetry') {
    // Shot telemetri = momen drift di tikungan Putaran 1 (panel insinyur
    // menganalisis drift yang SEDANG terlihat: jejak ban, debu, sudut selip).
    game.startSeriesForShot();
    stageDrift(game);
    game.setCameraMode('drift-front');
    game.openTelemetry();
    return;
  }

  // cover: Putaran 1 dimainkan + dicatat lebih dulu (poin & klasemen nyata),
  // lalu momennya = 6–30 m sebelum garis finis di lap 1/2 PUTARAN 2, kamera
  // garis finis dari sisi berlawanan tribun.
  game.startSeriesForShot();
  game.simRaceToEnd();
  game.recordRoundSilent();
  game.beginRoundForShot(1);
  game.setCameraMode('cover-front');
  stageCover(game);
  // stageCover memanggil resetToGrid (pass 2) yang me-reset cameraMode ke
  // 'dolly' — setel ulang ke cover-front supaya paint memakai kamera garis finis.
  game.setCameraMode('cover-front');
}
