// Panel "MENGAPA" (tombol T): telemetri insinyur balap — angka saja, font mono.
// Menjelaskan kenapa mobil melambat: titik rem ideal vs aktual, grip dari keausan ban,
// gap waktu, delta lap, dan bahan bakar.
export function createTelemetry() {
  const panel = document.getElementById('telemetry');
  let open = false;

  function toggle(force) {
    open = force !== undefined ? force : !open;
    panel.style.display = open ? 'block' : 'none';
    return open;
  }
  function isOpen() { return open; }

  function fmtDelta(d) {
    if (!Number.isFinite(d)) return '—';
    return (d > 0 ? '+' : '−') + Math.abs(d).toFixed(2) + ' m';
  }

  function update(data) {
    if (!open) return;
    const set = (id, text) => {
      const e = document.getElementById(id);
      if (e) e.textContent = text;
    };
    const avgTyre = (data.tyre[0] + data.tyre[1] + data.tyre[2] + data.tyre[3]) / 4;
    const gripLoss = (100 - avgTyre) * 0.28;
    set('tel-corner', data.nextCorner
      ? `${data.nextCorner.corner.name} — ${Math.round(data.nextCorner.dist)} m — belok ${data.nextCorner.corner.dir}`
      : '—');
    set('tel-brake-ideal', data.idealBrake !== null
      ? `${data.idealBrake.toFixed(2)} m sebelum apeks` : 'belum terekam');
    set('tel-brake-actual', data.actualBrake !== null
      ? `${data.actualBrake.toFixed(2)} m sebelum apeks` : '—');
    set('tel-brake-delta', data.idealBrake !== null && data.actualBrake !== null
      ? `${fmtDelta(data.actualBrake - data.idealBrake)} (positif = rem terlalu awal)` : '—');
    set('tel-tyre', `FL ${data.tyre[0].toFixed(0)}%  FR ${data.tyre[1].toFixed(0)}%  `
      + `RL ${data.tyre[2].toFixed(0)}%  RR ${data.tyre[3].toFixed(0)}%`);
    set('tel-grip', `GRIP −${gripLoss.toFixed(1)}%  (rata-rata ban ${avgTyre.toFixed(0)}%)`);
    set('tel-gap-ahead', data.gapAhead !== null ? `+${data.gapAhead.toFixed(2)} dtk` : 'P1');
    set('tel-gap-behind', data.gapBehind !== null ? `−${data.gapBehind.toFixed(2)} dtk` : '—');
    set('tel-slip', data.slipstream ? 'YA — drag −45%, +1,6 m/s²' : 'TIDAK');
    set('tel-lapdelta', data.bestLap > 0 && data.lapDeltaValid
      ? `${data.lapDelta >= 0 ? '+' : '−'}${Math.abs(data.lapDelta).toFixed(2)} dtk vs BEST (akumulasi per sektor)`
      : data.sectorDelta
        ? `sektor ${data.sectorDelta.sector + 1}: ${data.sectorDelta.delta >= 0 ? '+' : '−'}${Math.abs(data.sectorDelta.delta).toFixed(2)} dtk vs sektor terbaik lapangan`
        : 'belum ada sektor selesai di lap ini');
    set('tel-fuel', `${data.fuel.toFixed(0)}% — ${data.fuel > 20 ? 'cukup untuk finis' : 'HEMAT GAS!'}`);
    set('tel-speed', `${Math.round(data.speed * 3.6)} km/jam  •  top ${Math.round(data.topSpeed * 3.6)} km/jam`);
    set('tel-damage', `${data.damage.toFixed(0)}% — power −${(data.damage * 0.4).toFixed(1)}%`);
    // Judul mengikuti isi: bila tidak ada faktor pelambat, panel menjelaskan
    // kenapa mobil SECEPAT ini — bukan "mengapa melambat" dengan jawaban kosong.
    const title = document.getElementById('telemetry-title');
    if (title) {
      title.textContent = data.why && data.why.slowing
        ? 'TELEMETRI INSINYUR — MENGAPA MOBILMU MELAMBAT?'
        : 'TELEMETRI INSINYUR — MENGAPA MOBILMU SECEPAT INI?';
    }
    set('tel-why', data.why ? data.why.text : '—');
  }

  return { toggle, isOpen, update };
}
