// SERI PIALA SENJA — progresi kejuaraan terstruktur: 5 putaran bernama dengan
// kondisi berbeda (senja mendalam, ban tipis, kabut teluk, final 4 lap), poin
// 10-8-6-5-4-3-2-1, grid tiap putaran = klasemen seri DIBALIK (pemimpin start
// paling belakang), klasemen persisten antar putaran, dan BUKU PRESTASI:
// 12 prestasi bernama yang dilacak dari kejadian balapan sungguhan (Perfect
// Brake per tikungan, menyalip, drift, finis bersih, best lap lapangan, ...).
// File ini hanya memegang STATE progresi; fisika/input/render tetap di modulnya.

export const SERIES_NAME = 'SERI PIALA SENJA';
export const TOTAL_ROUNDS = 5;

// 5 putaran bernama. dusk 0..1 menggelapkan langit/matahari; wear = pengali
// keausan ban di physics (RACE_SETTINGS.wearScale); fog = pengali jarak kabut.
export const ROUNDS = [
  { name: 'Pembuka Dermaga', laps: 2, dusk: 0.0, wear: 1.0, fog: 1.0, note: 'senja cerah, ban segar' },
  { name: 'Senja Mendalam', laps: 3, dusk: 0.35, wear: 1.0, fog: 1.0, note: 'cahaya meredup, 3 lap' },
  { name: 'Ban Tipis', laps: 3, dusk: 0.55, wear: 1.6, fog: 1.0, note: 'keausan ban ×1,6' },
  { name: 'Kabut Teluk', laps: 3, dusk: 0.75, wear: 1.0, fog: 0.55, note: 'kabut dekat, pandang pendek' },
  { name: 'Final Terbenam', laps: 4, dusk: 1.0, wear: 1.3, fog: 0.8, note: 'matahari terbenam, 4 lap penentu' },
];

// Poin finis P1..P8.
export const POINTS_TABLE = [10, 8, 6, 5, 4, 3, 2, 1];

// 12 prestasi bernama. progress dihitung dari kejadian nyata; done bila
// progress >= target. Satuan target disebut di desc.
export const FEATS = [
  { id: 'rem-sempurna', name: 'Rem Sempurna', desc: '12× PERFECT BRAKE tepat di bola Brake Ghost', target: 12, unit: '×' },
  { id: 'raja-ghost', name: 'Raja Ghost', desc: 'PERFECT BRAKE di 12 tikungan berbeda', target: 12, unit: ' tikungan' },
  { id: 'mesin-menyalip', name: 'Mesin Menyalip', desc: '30× menyalip lawan', target: 30, unit: '×' },
  { id: 'raja-drift', name: 'Raja Drift', desc: '60 detik drift/slide terkumpul', target: 60, unit: ' dtk' },
  { id: 'tanpa-sentuh', name: 'Tanpa Sentuh', desc: 'Finis 1 balapan dengan damage 0%', target: 1, unit: '' },
  { id: 'ban-hemat', name: 'Ban Hemat', desc: 'Finis dengan rata-rata ban ≥ 60%', target: 1, unit: '' },
  { id: 'putaran-ungu', name: 'Putaran Ungu', desc: 'Best lap tercepat se-lapangan dalam 1 balapan', target: 1, unit: '' },
  { id: 'sektor-sempurna', name: 'Sektor Sempurna', desc: 'Kuasai 3 sektor terbaik lapangan dalam 1 balapan', target: 1, unit: '' },
  { id: 'naik-podium', name: 'Naik Podium', desc: 'Finis P1–P3 dalam 1 putaran', target: 1, unit: '' },
  { id: 'juara-putaran', name: 'Juara Putaran', desc: 'Menangi 1 putaran seri', target: 1, unit: '' },
  { id: 'hattrick-senja', name: 'Hattrick Senja', desc: 'Menangi 3 putaran seri', target: 3, unit: ' menang' },
  { id: 'juara-seri', name: 'Juara Piala Senja', desc: 'Juara klasemen akhir Seri Piala Senja', target: 1, unit: '' },
];

export function createSeries(driverCount) {
  const points = new Array(driverCount).fill(0);
  const wins = new Array(driverCount).fill(0);
  const progress = {}; // featId -> angka
  const perfectCorners = new Set();
  for (const f of FEATS) progress[f.id] = 0;
  let roundsDone = 0;
  let champion = -1; // indeks pembalap juara seri (sesudah putaran 5)

  function bump(id, by, capAtTarget = true) {
    const f = FEATS.find((x) => x.id === id);
    const next = (progress[id] || 0) + by;
    progress[id] = capAtTarget ? Math.min(f.target, next) : next;
  }

  // Urutan klasemen: poin desc, menang desc, indeks asc. Mengembalikan array
  // indeks pembalap dari P1 klasemen ke terakhir.
  function standingsOrder() {
    return points.map((_, i) => i).sort((a, b) =>
      (points[b] - points[a]) || (wins[b] - wins[a]) || (a - b));
  }

  // Grid putaran berikutnya = klasemen DIBALIK: pemimpin seri start paling
  // belakang. Mengembalikan array indeks pembalap per slot (slot 0 = depan).
  function reversedGridOrder() {
    return standingsOrder().reverse();
  }

  // Kejadian dalam balapan (dipanggil main.js untuk PEMAIN saja).
  function notePerfectBrake(cornerIndex) {
    bump('rem-sempurna', 1);
    if (!perfectCorners.has(cornerIndex)) {
      perfectCorners.add(cornerIndex);
      progress['raja-ghost'] = Math.min(12, perfectCorners.size);
    }
  }
  function noteOvertakes(n) { if (n > 0) bump('mesin-menyalip', n); }
  function noteDrift(dt) { bump('raja-drift', dt); }

  // Catat hasil satu putaran: results = array {car, time} terurut P1..P8.
  // playerCtx = angka pemain untuk prestasi finis. Mengembalikan ringkasan:
  // { gained: poin pemain, newFeats: [feat], isFinal, champion }.
  function recordRace(results, playerIndex, playerCtx) {
    const before = {};
    for (const f of FEATS) before[f.id] = progress[f.id] >= f.target;
    results.forEach((r, i) => {
      points[r.car.index] += POINTS_TABLE[i] || 0;
      if (i === 0) wins[r.car.index] += 1;
    });
    roundsDone += 1;
    const playerPos = results.findIndex((r) => r.car.index === playerIndex) + 1;
    if (playerCtx) {
      if (playerCtx.damage <= 0) bump('tanpa-sentuh', 1);
      if (playerCtx.avgTyre >= 60) bump('ban-hemat', 1);
      if (playerCtx.playerBestLap > 0 && playerCtx.playerBestLap <= playerCtx.fieldBestLap) {
        bump('putaran-ungu', 1);
      }
      if (playerCtx.sectorsOwned === 3) bump('sektor-sempurna', 1);
    }
    if (playerPos >= 1 && playerPos <= 3) bump('naik-podium', 1);
    if (playerPos === 1) { bump('juara-putaran', 1); bump('hattrick-senja', 1); }
    const isFinal = roundsDone >= TOTAL_ROUNDS;
    if (isFinal) {
      champion = standingsOrder()[0];
      if (champion === playerIndex) bump('juara-seri', 1);
    }
    const newFeats = FEATS.filter((f) => !before[f.id] && progress[f.id] >= f.target);
    const gained = playerPos >= 1 ? (POINTS_TABLE[playerPos - 1] || 0) : 0;
    return { gained, newFeats, isFinal, champion, playerPos };
  }

  function featsDone() {
    return FEATS.filter((f) => progress[f.id] >= f.target).length;
  }

  return {
    points, wins, progress, perfectCorners,
    get roundsDone() { return roundsDone; },
    get champion() { return champion; },
    standingsOrder, reversedGridOrder,
    notePerfectBrake, noteOvertakes, noteDrift, recordRace, featsDone,
  };
}
