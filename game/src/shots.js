// Mode staged untuk screenshot: ?shot=cover|start|telemetry|finish.
// Setiap scene memainkan aturan sungguhan maju dari grid dengan autopilot
// deterministik (seed tetap), lalu membekukan frame untuk screenshot.
// Bukan gambar editan: HUD, kamera, dan mobil semuanya dari kode game yang sama.
const TOTAL_LAPS = 3;
const LAP_SECONDS_ESTIMATE = 95;

export function stageShot(name, game) {
  const track = game.track;
  const player = game.player;

  if (name === 'start') {
    // Grid 8 mobil + lampu start merah menyala, kamera dolly di belakang pemain.
    game.resetToGrid();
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
    // Simulasikan balapan penuh sampai pemain finis, lalu tampilkan tabel hasil.
    game.resetToGrid();
    game.setCameraMode('cover');
    const limit = 3 * LAP_SECONDS_ESTIMATE + 40;
    let elapsed = 0;
    while (player.lap <= TOTAL_LAPS && elapsed < limit) {
      game.runSim(1);
      elapsed += 1;
    }
    game.finishNow();
    return;
  }

  // cover & telemetry: tengah balapan, lap 2, di tikungan dengan Brake Ghost.
  game.resetToGrid();
  game.setCameraMode('cover');
  game.runSim(100);
  // Pastikan ada ghost orbs di dua tikungan berikutnya supaya cover menunjukkannya.
  const next = game.ghost.nextCorner(player);
  const idxs = [];
  if (next.corner) {
    idxs.push(next.corner.index);
    idxs.push((next.corner.index + 1) % track.corners.length);
  }
  game.ghost.seedForShot(idxs, track.length);
  // Posisikan kamera sedikit ke samping-belakang agar 3+ mobil masuk frame.
  const fx = Math.sin(player.heading);
  const fz = Math.cos(player.heading);
  const px = player.pos.x - fx * 11 + Math.cos(player.heading) * 3.5;
  const pz = player.pos.z - fz * 11 - Math.sin(player.heading) * 3.5;
  game.camera.position.set(px, 4.8, pz);
  if (name === 'telemetry') game.openTelemetry();
}
