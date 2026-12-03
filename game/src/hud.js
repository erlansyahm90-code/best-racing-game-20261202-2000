// HUD padat di safe zone: posisi + lap + putaran seri + poin di kiri atas,
// kecepatan besar + ban + bahan bakar di kiri bawah, gap + delta di kanan
// bawah, mini-map di kanan atas.
// Pita horizontal tengah layar (40-60% tinggi) selalu kosong supaya jalan terlihat.
import { DRIVERS } from './cars.js';
import { FEATS, ROUNDS, TOTAL_ROUNDS } from './series.js';

function fmtTime(t) {
  if (!t || t <= 0 || !Number.isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

function fmtDelta(d) {
  if (!Number.isFinite(d) || d === 0) return '±0.00';
  return (d > 0 ? '+' : '−') + Math.abs(d).toFixed(2);
}

export function createHud(track) {
  const el = (id) => document.getElementById(id);
  const minimap = el('minimap');
  const mctx = minimap.getContext('2d');
  // Skala mini-map dari bounding box sampel trek.
  let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
  for (const sm of track.samples) {
    minX = Math.min(minX, sm.pos.x); maxX = Math.max(maxX, sm.pos.x);
    minZ = Math.min(minZ, sm.pos.z); maxZ = Math.max(maxZ, sm.pos.z);
  }
  const pad = 24;
  const scale = Math.min(
    (minimap.width - pad * 2) / (maxX - minX),
    (minimap.height - pad * 2) / (maxZ - minZ),
  );
  const ox = pad - minX * scale;
  const oz = pad - minZ * scale;
  const toMap = (x, z) => [x * scale + ox, z * scale + oz];

  function drawMinimap(cars, playerIndex) {
    mctx.clearRect(0, 0, minimap.width, minimap.height);
    mctx.strokeStyle = 'rgba(255,255,255,0.9)';
    mctx.lineWidth = 3;
    mctx.beginPath();
    track.samples.forEach((sm, i) => {
      const [x, y] = toMap(sm.pos.x, sm.pos.z);
      if (i === 0) mctx.moveTo(x, y); else mctx.lineTo(x, y);
    });
    mctx.closePath();
    mctx.stroke();
    // Garis finis di mini-map.
    const p0 = track.pointAt(0);
    const [fx, fy] = toMap(p0.pos.x, p0.pos.z);
    mctx.fillStyle = '#ffffff';
    mctx.fillRect(fx - 4, fy - 4, 8, 8);
    // Dot tiap mobil.
    const order = [...cars].sort((a, b) => b.totalProgress - a.totalProgress);
    for (const car of cars) {
      const [x, y] = toMap(car.pos.x, car.pos.z);
      const isPlayer = car.index === playerIndex;
      mctx.beginPath();
      mctx.arc(x, y, isPlayer ? 5 : 3.5, 0, Math.PI * 2);
      mctx.fillStyle = `#${car.spec.color.toString(16).padStart(6, '0')}`;
      mctx.fill();
      if (isPlayer) {
        mctx.strokeStyle = '#ffffff';
        mctx.lineWidth = 2;
        mctx.stroke();
      }
    }
    // Label posisi 1-3 di samping dot terdepan (kecil, tidak menutupi).
    mctx.fillStyle = '#ffffff';
    mctx.font = 'bold 10px monospace';
    order.slice(0, 3).forEach((car, i) => {
      const [x, y] = toMap(car.pos.x, car.pos.z);
      mctx.fillText(String(i + 1), x + 6, y - 6);
    });
  }

  function barColor(pct) {
    if (pct > 60) return '#37d67a';
    if (pct > 35) return '#ffb020';
    return '#ff3b30';
  }

  let lastTextUpdate = 0;
  function update(state) {
    const { cars, player, raceTime, countdown, message, positions } = state;
    const pos = positions.indexOf(player) + 1;
    // Teks diperbarui 10x/detik; mini-map tiap frame.
    const now = performance.now();
    if (now - lastTextUpdate > 100) {
      lastTextUpdate = now;
      el('hud-pos').textContent = `${pos}/8`;
      el('hud-lap').textContent = `LAP ${Math.min(player.lap, state.totalLaps)}/${state.totalLaps}`;
      if (state.seriesView) {
        el('hud-round').textContent = state.seriesView.roundLabel;
        el('hud-points').textContent = state.seriesView.pointsLabel;
      }
      el('hud-speed').textContent = String(Math.round(player.speed * 3.6));
      el('hud-time').textContent = `TOTAL ${fmtTime(raceTime)}`;
      el('hud-laptime').textContent = `LAP ${fmtTime(raceTime - player.lapStart)}`;
      el('hud-bestlap').textContent = `BEST ${fmtTime(player.bestLap)}`;
      el('hud-lastlap').textContent = `LAST ${fmtTime(player.lastLapTime)}`;
      // Gap ke depan / belakang dalam detik (jarak / kecepatan).
      const ahead = positions[pos - 2];
      const behind = positions[pos];
      const gapAhead = ahead
        ? (ahead.totalProgress - player.totalProgress) / Math.max(20, player.speed) : 0;
      const gapBehind = behind
        ? (player.totalProgress - behind.totalProgress) / Math.max(20, player.speed) : 0;
      el('hud-gap').textContent = player.finished ? 'FINIS ✓'
        : ahead ? `GAP +${gapAhead.toFixed(2)} dtk` : 'P1 — MEMIMPIN';
      el('hud-gap-behind').textContent = player.finished ? '—'
        : behind ? `BELAKANG −${gapBehind.toFixed(2)} dtk` : '—';
      // Delta lap vs best lap (hijau lebih cepat, merah lebih lambat).
      // Lap 1 belum punya best lap: tampilkan Δ SEKTOR — sektor terakhir
      // pemain vs sektor terbaik lapangan di sektor yang sama (angka nyata
      // sejak sektor pertama selesai, bukan strip kosong).
      let delta = 0;
      let deltaText = 'Δ LAP —';
      if (player.bestLap > 0 && player.lapDeltaValid) {
        // Akumulasi per sektor vs lap terbaik: stabil sepanjang lap,
        // tidak melompat absurd tepat sesudah melewati garis finis.
        delta = player.lapSectorDelta;
        deltaText = `Δ LAP ${fmtDelta(delta)}`;
      } else if (player.lastSectorDur > 0 && player.lastSectorIdx >= 0) {
        let fieldBest = Infinity;
        for (const c of cars) {
          const b = c.bestSector[player.lastSectorIdx];
          if (b > 0 && b < fieldBest) fieldBest = b;
        }
        if (Number.isFinite(fieldBest)) {
          delta = player.lastSectorDur - fieldBest;
          deltaText = `Δ SEKTOR ${fmtDelta(delta)}`;
        }
      }
      const deltaEl = el('hud-delta');
      deltaEl.textContent = player.finished ? 'FINIS ✓' : deltaText;
      deltaEl.style.color = delta <= 0 ? '#37d67a' : '#ff5a4e';
      // Ban per roda + bahan bakar.
      const names = ['FL', 'FR', 'RL', 'RR'];
      names.forEach((n, i) => {
        const pct = player.tyre[i];
        const bar = el(`tyre-${n}`);
        bar.style.width = `${pct}%`;
        bar.style.background = barColor(pct);
        el(`tyre-${n}-t`).textContent = `${n} ${Math.round(pct)}%`;
      });
      el('fuel-bar').style.width = `${player.fuel}%`;
      el('fuel-bar').style.background = barColor(player.fuel);
      el('fuel-t').textContent = `FUEL ${Math.round(player.fuel)}%`;
      el('hud-damage').textContent = `DMG ${Math.round(player.damage)}%`;
      el('hud-slip').textContent = player.slipstream ? 'SLIPSTREAM: YA' : 'SLIPSTREAM: —';
      el('hud-drift').textContent = player.drifting ? 'DRIFT!' : player.sliding ? 'SLIDE!' : '';
      el('hud-nitro').textContent = player.nitro > 0 ? 'NITRO!' : '';
      // Tikungan berikutnya.
      if (state.nextCorner) {
        el('hud-corner').textContent =
          `${state.nextCorner.corner.name} • ${Math.round(state.nextCorner.dist)} m • belok ${state.nextCorner.corner.dir}`;
      }
      // Pesan tengah (Perfect Brake / countdown).
      const msgEl = el('hud-message');
      if (message) {
        msgEl.textContent = message.text;
        msgEl.style.color = message.color || '#ffffff';
        msgEl.style.opacity = '1';
      } else if (countdown > 0) {
        msgEl.textContent = String(countdown);
        msgEl.style.color = '#ff3b30';
        msgEl.style.opacity = '1';
      } else if (countdown === 0) {
        msgEl.textContent = 'GO!';
        msgEl.style.color = '#37d67a';
        msgEl.style.opacity = '1';
      } else {
        msgEl.style.opacity = '0';
      }
      // Lampu start.
      const lights = el('hud-lights');
      if (countdown > 0) {
        lights.style.display = 'flex';
        [...lights.children].forEach((dot, i) => {
          dot.style.background = i < countdown ? '#ff3b30' : '#333333';
          dot.style.boxShadow = i < countdown ? '0 0 18px #ff3b30' : 'none';
        });
      } else {
        lights.style.display = 'none';
      }
    }
    drawMinimap(cars, player.index);
  }

  function showResults(results, player, extra = null) {
    const table = el('results-body');
    table.innerHTML = '';
    results.forEach((r, i) => {
      const tr = document.createElement('tr');
      if (r.car.index === player.index) tr.style.background = 'rgba(255,106,26,0.25)';
      const gap = i === 0 ? '—' : `+${(r.time - results[0].time).toFixed(2)} dtk`;
      tr.innerHTML = `<td>${i + 1}</td><td>${r.car.spec.name}</td><td>${r.car.spec.car}</td>`
        + `<td>${fmtTime(r.time)}</td><td>${gap}</td><td>${fmtTime(r.car.bestLap)}</td>`;
      table.appendChild(tr);
    });
    el('results').style.display = 'block';
    const playerPos = results.findIndex((r) => r.car.index === player.index) + 1;
    let title = player.index === results[0].car.index
      ? 'MENANG! — SENJA GP' : `FINIS P${playerPos} — SENJA GP`;
    // Blok seri: judul putaran, klasemen berjalan, prestasi baru, juara seri.
    const seriesBox = el('results-series');
    const champEl = el('results-champion');
    const featsEl = el('results-feats');
    champEl.textContent = '';
    featsEl.innerHTML = '';
    if (extra && extra.series) {
      const s = extra.series;
      title = `${player.index === results[0].car.index ? 'MENANG' : `FINIS P${playerPos}`} — PUTARAN ${s.roundNumber}/${TOTAL_ROUNDS}: ${ROUNDS[s.roundNumber - 1].name.toUpperCase()}`;
      el('results-series-title').textContent =
        `KLASEMEN SERI PIALA SENJA — SESUDAH PUTARAN ${s.roundNumber}/${TOTAL_ROUNDS}`;
      const body = el('results-series-body');
      body.innerHTML = '';
      s.standings.forEach((driverIdx, i) => {
        const tr = document.createElement('tr');
        if (driverIdx === player.index) tr.style.background = 'rgba(255,106,26,0.25)';
        tr.innerHTML = `<td>${i + 1}</td><td>${DRIVERS[driverIdx].name}</td>`
          + `<td>${s.wins[driverIdx]}</td><td>${s.points[driverIdx]}</td>`;
        body.appendChild(tr);
      });
      seriesBox.style.display = 'block';
      if (s.isFinal && s.champion >= 0) {
        champEl.textContent = s.champion === player.index
          ? '🏆 JUARA SERI PIALA SENJA — RAKA SENJA!'
          : `🏆 JUARA SERI PIALA SENJA: ${DRIVERS[s.champion].name}`;
      }
      const newNames = s.newFeats.map((f) => `★ ${f.name}`).join(' &nbsp;•&nbsp; ');
      featsEl.innerHTML = (newNames ? `PRESTASI BARU: ${newNames}<br>` : '')
        + `BUKU PRESTASI: ${s.featsDone}/${FEATS.length} terbuka`;
      el('results-hint').textContent = s.isFinal
        ? 'Seri selesai — tekan Spasi untuk kembali ke menu.'
        : `Tekan Spasi untuk Putaran ${s.roundNumber + 1}: ${ROUNDS[s.roundNumber].name}.`;
    } else {
      seriesBox.style.display = 'none';
      el('results-hint').textContent = 'Tekan R atau Spasi untuk balapan lagi.';
    }
    el('results-title').textContent = title;
  }

  function hideResults() { el('results').style.display = 'none'; }

  // Menu utama: klasemen seri + buku prestasi (checklist bernama bergaya
  // pemenang: tiap prestasi tampil dengan progres n/target).
  function renderMenu(series) {
    const standEl = el('menu-standings');
    const featsEl = el('menu-feats');
    if (!standEl || !featsEl) return;
    if (!series || series.roundsDone === 0) {
      standEl.innerHTML = '<b>KLASEMEN SERI PIALA SENJA</b><br>'
        + ROUNDS.map((r, i) => `Putaran ${i + 1}: ${r.name} — ${r.laps} lap (${r.note})`).join('<br>');
    } else {
      const order = series.standingsOrder();
      standEl.innerHTML = `<b>KLASEMEN SERI — ${series.roundsDone}/${TOTAL_ROUNDS} PUTARAN</b><br>`
        + order.map((idx, i) => `${i + 1}. ${DRIVERS[idx].name} — ${series.points[idx]} poin`
          + (series.wins[idx] ? ` (${series.wins[idx]}× menang)` : '')).join('<br>');
    }
    const done = series ? series.featsDone() : 0;
    featsEl.innerHTML = `<b>BUKU PRESTASI — ${done}/${FEATS.length}</b><br>`
      + FEATS.map((f) => {
        const p = series ? Math.min(f.target, series.progress[f.id] || 0) : 0;
        const isDone = p >= f.target;
        const cls = isDone ? 'done' : 'todo';
        const mark = isDone ? '✓' : '○';
        const prog = f.target > 1 ? ` (${p}/${f.target}${f.unit})` : '';
        return `<span class="${cls}">${mark} ${f.name}${prog}</span>`;
      }).join('<br>');
  }

  return { update, showResults, hideResults, fmtTime, renderMenu };
}
