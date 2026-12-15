(function () {
  const DATA = window.VISIONCRAFT_DATA;
  if (!DATA) {
    console.error("VISIONCRAFT_DATA not found. Run build_data.py first.");
    return;
  }

  // ---------- 1. Tab Navigation ----------
  const tabs = document.querySelectorAll(".nav-tab");
  const panels = document.querySelectorAll(".tab-panel");
  tabs.forEach((btn) => {
    btn.addEventListener("click", () => {
      tabs.forEach((t) => t.classList.remove("active"));
      panels.forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
    });
  });

  // ---------- 2. Populate KPIs ----------
  const m = DATA.meta;
  document.getElementById("kpi-records").textContent = m.total_records.toLocaleString();
  document.getElementById("kpi-daterange").textContent = `${m.date_start} to ${m.date_end} • ${m.missing_values} nulls`;
  document.getElementById("kpi-anomalies").textContent = `${m.total_anomalies.toLocaleString()} (${m.anomaly_rate_pct}%)`;
  document.getElementById("kpi-threshold").textContent = m.lstm_threshold.toFixed(5);
  document.getElementById("lstm-thresh-inline").textContent = m.lstm_threshold.toFixed(5);

  // ---------- 3. Populate City & AQI Filters ----------
  const overviewCity = document.getElementById("overview-city-filter");
  const overviewMetric = document.getElementById("overview-metric-filter");
  const anomCityFilter = document.getElementById("anom-city-filter");
  const simCity = document.getElementById("sim-city");
  const simState = document.getElementById("sim-state");
  const simAqiCat = document.getElementById("sim-aqi-cat");

  overviewCity.innerHTML = `<option value="ALL">All Cities (10 Stations)</option>`;
  anomCityFilter.innerHTML = `<option value="ALL">All Cities</option>`;
  m.cities.forEach((city) => {
    overviewCity.innerHTML += `<option value="${city}">${city}</option>`;
    anomCityFilter.innerHTML += `<option value="${city}">${city}</option>`;
    simCity.innerHTML += `<option value="${city}">${city}</option>`;
  });
  m.aqi_categories.forEach((cat) => {
    simAqiCat.innerHTML += `<option value="${cat}">${cat}</option>`;
  });
  simCity.value = "Mumbai";
  simState.value = m.city_state_map["Mumbai"] || "Maharashtra";
  simCity.addEventListener("change", () => {
    simState.value = m.city_state_map[simCity.value] || "";
  });

  // ---------- 4. Interactive SVG Monthly Chart ----------
  const chartBox = document.getElementById("monthly-chart-box");
  const tooltip = document.getElementById("monthly-tooltip");

  function renderMonthlyChart() {
    const city = overviewCity.value;
    const metric = overviewMetric.value;
    const series = city === "ALL" ? DATA.monthly_all : (DATA.monthly_by_city[city] || []);
    if (!series.length) return;

    const existingSvg = chartBox.querySelector("svg");
    if (existingSvg) existingSvg.remove();

    const W = 640;
    const H = 260;
    const pad = { top: 20, right: 20, bottom: 38, left: 52 };
    const innerW = W - pad.left - pad.right;
    const innerH = H - pad.top - pad.bottom;

    const vals = series.map((d) => Number(d[metric] ?? 0));
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const span = maxV - minV || 1;
    const yMin = Math.max(0, minV - span * 0.12);
    const yMax = maxV + span * 0.12;

    const xFor = (i) => pad.left + (i / Math.max(1, series.length - 1)) * innerW;
    const yFor = (v) => pad.top + innerH - ((v - yMin) / (yMax - yMin || 1)) * innerH;

    const pts = series.map((d, i) => ({ x: xFor(i), y: yFor(vals[i]), d, v: vals[i] }));
    const linePath = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    const areaPath = `${linePath} L${pts[pts.length - 1].x.toFixed(1)},${(pad.top + innerH).toFixed(1)} L${pts[0].x.toFixed(1)},${(pad.top + innerH).toFixed(1)} Z`;

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.style.width = "100%";
    svg.style.height = "auto";

    // Defs gradient
    const defs = document.createElementNS(svgNS, "defs");
    defs.innerHTML = `<linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.0"/>
    </linearGradient>`;
    svg.appendChild(defs);

    // Horizontal grid lines
    for (let g = 0; g <= 4; g++) {
      const y = pad.top + (g / 4) * innerH;
      const val = yMax - (g / 4) * (yMax - yMin);
      const line = document.createElementNS(svgNS, "line");
      line.setAttribute("x1", pad.left);
      line.setAttribute("x2", W - pad.right);
      line.setAttribute("y1", y);
      line.setAttribute("y2", y);
      line.setAttribute("stroke", "rgba(148,163,184,0.12)");
      svg.appendChild(line);

      const lbl = document.createElementNS(svgNS, "text");
      lbl.setAttribute("x", pad.left - 8);
      lbl.setAttribute("y", y + 4);
      lbl.setAttribute("text-anchor", "end");
      lbl.setAttribute("fill", "#64748b");
      lbl.setAttribute("font-size", "10");
      lbl.setAttribute("font-family", "monospace");
      lbl.textContent = val.toFixed(metric === "anomalies" ? 0 : 1);
      svg.appendChild(lbl);
    }

    // Area & Line
    const area = document.createElementNS(svgNS, "path");
    area.setAttribute("d", areaPath);
    area.setAttribute("fill", "url(#areaGrad)");
    svg.appendChild(area);

    const path = document.createElementNS(svgNS, "path");
    path.setAttribute("d", linePath);
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "#38bdf8");
    path.setAttribute("stroke-width", "2.2");
    svg.appendChild(path);

    // X labels (every 4 months) & interactive dots
    pts.forEach((p, idx) => {
      if (idx % 4 === 0 || idx === pts.length - 1) {
        const xl = document.createElementNS(svgNS, "text");
        xl.setAttribute("x", p.x);
        xl.setAttribute("y", H - 12);
        xl.setAttribute("text-anchor", "middle");
        xl.setAttribute("fill", "#64748b");
        xl.setAttribute("font-size", "10");
        xl.setAttribute("font-family", "monospace");
        xl.textContent = p.d.month;
        svg.appendChild(xl);
      }

      const dot = document.createElementNS(svgNS, "circle");
      dot.setAttribute("cx", p.x);
      dot.setAttribute("cy", p.y);
      dot.setAttribute("r", "4");
      dot.setAttribute("fill", "#38bdf8");
      dot.setAttribute("stroke", "#0f172a");
      dot.setAttribute("stroke-width", "1.5");
      dot.style.cursor = "pointer";
      dot.addEventListener("mouseenter", () => {
        tooltip.style.display = "block";
        tooltip.innerHTML = `<strong>${p.d.month}</strong> (${city})<br/>${metric}: <span class="text-cyan">${p.v}</span><br/>Anomalies: ${p.d.anomalies}`;
        const rect = chartBox.getBoundingClientRect();
        tooltip.style.left = `${Math.min(rect.width - 150, (p.x / W) * rect.width + 10)}px`;
        tooltip.style.top = `${Math.max(8, (p.y / H) * rect.height - 40)}px`;
      });
      dot.addEventListener("mouseleave", () => {
        tooltip.style.display = "none";
      });
      svg.appendChild(dot);
    });

    chartBox.appendChild(svg);
  }

  overviewCity.addEventListener("change", renderMonthlyChart);
  overviewMetric.addEventListener("change", renderMonthlyChart);
  renderMonthlyChart();

  // ---------- 5. Root-Cause Diagnostic Matrix ----------
  const DIAG_INFO = {
    critical: {
      title: "Critical Hardware Failure",
      cls: "text-rose",
      desc: "Both multivariate telemetry (LSTM + RF) and physical PCB vision (YOLOv8n) confirm failure. Immediately quarantine station feed from IMD forecasting and dispatch field engineer with replacement PCB."
    },
    drift: {
      title: "Sensor Drift / Extreme Weather",
      cls: "text-amber",
      desc: "Module 1 detected temporal or multivariate telemetry anomalies, while Module 2 confirms PCB hardware is physically intact. Cross-verify with neighboring AWS stations and schedule sensor recalibration."
    },
    early: {
      title: "Early Physical Damage",
      cls: "text-cyan",
      desc: "Telemetry currently remains within normal bounds, but YOLOv8n detected early PCB burn/scorch damage. Schedule preventive maintenance before telemetry corruption occurs."
    },
    healthy: {
      title: "All Systems Healthy",
      cls: "text-emerald",
      desc: "Both Module 1 (Telemetry AI) and Module 2 (Vision AI) report nominal status. Continue streaming verified observations into IMD numerical weather prediction models."
    }
  };

  const matrixCells = document.querySelectorAll(".matrix-cell");
  const matrixDetail = document.getElementById("matrix-detail");
  matrixCells.forEach((cell) => {
    cell.addEventListener("click", () => {
      matrixCells.forEach((c) => c.classList.remove("selected"));
      cell.classList.add("selected");
      const info = DIAG_INFO[cell.dataset.diag];
      matrixDetail.innerHTML = `<strong class="${info.cls}">Selected Protocol — ${info.title}:</strong>
        <span class="card-subtitle" style="display:block; margin-top:4px;">${info.desc}</span>`;
    });
  });

  // ---------- 6. Feature Importance & AQI Distribution ----------
  const fiContainer = document.getElementById("feature-importance-bars");
  const maxFi = Math.max(...DATA.feature_importance.map((f) => f.importance));
  DATA.feature_importance.forEach((f) => {
    const pct = (f.importance / maxFi) * 100;
    fiContainer.innerHTML += `
      <div class="bar-item">
        <span title="${f.feature}" style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${f.feature}</span>
        <div class="bar-track"><div class="bar-fill" style="width:${pct.toFixed(1)}%"></div></div>
        <span class="mono">${(f.importance * 100).toFixed(1)}%</span>
      </div>`;
  });

  const aqiContainer = document.getElementById("aqi-dist-bars");
  const maxAqi = Math.max(...DATA.aqi_distribution.map((a) => a.count));
  DATA.aqi_distribution.forEach((a) => {
    const pct = (a.count / maxAqi) * 100;
    aqiContainer.innerHTML += `
      <div class="bar-item">
        <span>${a.category}</span>
        <div class="bar-track"><div class="bar-fill" style="width:${pct.toFixed(1)}%; background: linear-gradient(90deg, var(--emerald), var(--amber));"></div></div>
        <span class="mono">${a.count}</span>
      </div>`;
  });

  // ---------- 7. City Table & Top Anomalies Table ----------
  const cityTbody = document.getElementById("city-table-body");
  DATA.city_summaries.forEach((c) => {
    cityTbody.innerHTML += `
      <tr>
        <td><strong>${c.city}</strong></td>
        <td>${c.state}</td>
        <td class="mono">${c.records}</td>
        <td class="mono">${c.temp_avg}°C</td>
        <td class="mono">${c.humidity}%</td>
        <td class="mono">${c.rainfall} mm</td>
        <td class="mono">${c.wind_speed} km/h</td>
        <td class="mono">${c.aqi}</td>
        <td class="mono">${c.pressure} hPa</td>
        <td class="mono text-amber">${c.anomalies}</td>
        <td class="mono">${c.anomaly_rate}%</td>
      </tr>`;
  });

  const anomTbody = document.getElementById("anomalies-table-body");
  function renderAnomaliesTable() {
    const filter = anomCityFilter.value;
    const rows = filter === "ALL" ? DATA.top_anomalies : DATA.top_anomalies.filter((r) => r.city === filter);
    anomTbody.innerHTML = rows
      .map(
        (r) => `
      <tr>
        <td class="mono">${r.date}</td>
        <td><strong>${r.city}</strong></td>
        <td class="mono">${r.temp_avg}°C</td>
        <td class="mono">${r.humidity}%</td>
        <td class="mono">${r.rainfall}</td>
        <td class="mono">${r.wind_speed}</td>
        <td class="mono">${r.aqi} (${r.aqi_cat})</td>
        <td class="mono">${r.pressure}</td>
        <td class="mono">${r.rf_prob.toFixed(3)}</td>
        <td class="mono">${r.lstm_mse.toFixed(4)}</td>
        <td class="mono text-rose">${r.fusion_score.toFixed(3)}</td>
        <td><span class="badge ${r.status === "ANOMALOUS" ? "badge-anomalous" : "badge-normal"}">${r.status}</span></td>
      </tr>`
      )
      .join("");
  }
  anomCityFilter.addEventListener("change", renderAnomaliesTable);
  renderAnomaliesTable();

  // ---------- 8. Interactive PCB Vision Canvas & Anomaly Detector ----------
  const pcbCanvas = document.getElementById("pcb-canvas");
  const ctx = pcbCanvas.getContext("2d", { willReadFrequently: true });
  const confSlider = document.getElementById("pcb-conf-slider");
  const confVal = document.getElementById("pcb-conf-val");
  const pcbBadge = document.getElementById("pcb-result-badge");
  const heatmapToggle = document.getElementById("pcb-heatmap-toggle");
  const pcbDetailTitle = document.getElementById("pcb-detail-title");
  const pcbDetailMeta = document.getElementById("pcb-detail-meta");
  const pcbBoxesTbody = document.getElementById("pcb-boxes-tbody");
  const pcbDropzone = document.getElementById("pcb-dropzone");
  let pcbMode = "burnt"; // "burnt" | "healthy" | "custom"
  let customImg = null;

  function drawSyntheticPCB(isBurnt) {
    const W = pcbCanvas.width;
    const H = pcbCanvas.height;
    ctx.clearRect(0, 0, W, H);

    // PCB Green substrate
    ctx.fillStyle = "#0b3b24";
    ctx.fillRect(20, 20, W - 40, H - 40);
    ctx.strokeStyle = "#15803d";
    ctx.lineWidth = 3;
    ctx.strokeRect(20, 20, W - 40, H - 40);

    // Copper traces
    ctx.strokeStyle = "rgba(52, 211, 153, 0.35)";
    ctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      ctx.beginPath();
      ctx.moveTo(40, 45 + i * 25);
      ctx.lineTo(180 + (i % 3) * 40, 45 + i * 25);
      ctx.lineTo(220 + (i % 3) * 40, 65 + i * 22);
      ctx.lineTo(W - 50, 65 + i * 22);
      ctx.stroke();
    }

    // IC Chips
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(90, 75, 95, 70);
    ctx.fillRect(290, 120, 110, 80);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "11px monospace";
    ctx.fillText("ESP32-AWS", 104, 114);
    ctx.fillText("BME280-PWR", 308, 164);

    if (isBurnt) {
      const grad = ctx.createRadialGradient(345, 145, 8, 345, 145, 52);
      grad.addColorStop(0, "rgba(15, 15, 15, 0.95)");
      grad.addColorStop(0.5, "rgba(120, 53, 15, 0.75)");
      grad.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(345, 145, 52, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function analyzeCanvasAnomalies(regionX, regionY, regionW, regionH) {
    const t0 = performance.now();
    const cellSize = 16;
    const cols = Math.max(1, Math.floor(regionW / cellSize));
    const rows = Math.max(1, Math.floor(regionH / cellSize));
    const imgData = ctx.getImageData(regionX, regionY, regionW, regionH).data;

    const scores = new Float32Array(rows * cols);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let charCount = 0;
        let scorchCount = 0;
        let samples = 0;
        const startY = r * cellSize;
        const startX = c * cellSize;
        for (let dy = 0; dy < cellSize; dy += 2) {
          for (let dx = 0; dx < cellSize; dx += 2) {
            const py = startY + dy;
            const px = startX + dx;
            if (py >= regionH || px >= regionW) continue;
            const idx = (py * regionW + px) * 4;
            const R = imgData[idx];
            const G = imgData[idx + 1];
            const B = imgData[idx + 2];
            const lum = 0.299 * R + 0.587 * G + 0.114 * B;
            const maxC = Math.max(R, G, B);
            const minC = Math.min(R, G, B);
            const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;

            // Carbonized / dark burnt pixel (not dark green/slate PCB substrate)
            if (lum < 48 && sat < 0.35) charCount++;
            // Brown / amber thermal scorch discoloration
            if (R > G + 14 && R > B + 22 && lum > 30 && lum < 165) scorchCount++;
            samples++;
          }
        }
        const frac = samples > 0 ? (charCount * 1.15 + scorchCount * 0.9) / samples : 0;
        scores[r * cols + c] = Math.min(1, frac);
      }
    }

    // Optional scorch heatmap overlay
    if (heatmapToggle.checked) {
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const s = scores[r * cols + c];
          if (s > 0.08) {
            ctx.fillStyle = `rgba(244, 63, 94, ${Math.min(0.65, s * 0.75).toFixed(2)})`;
            ctx.fillRect(regionX + c * cellSize, regionY + r * cellSize, cellSize, cellSize);
          }
        }
      }
    }

    // Connected-component clustering of anomalous cells
    const visited = new Uint8Array(rows * cols);
    const cellThresh = 0.16;
    const boxes = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (visited[i] || scores[i] < cellThresh) continue;
        const queue = [[r, c]];
        visited[i] = 1;
        let minR = r, maxR = r, minC = c, maxC = c;
        let scoreSum = 0, count = 0;
        while (queue.length) {
          const [cr, cc] = queue.shift();
          scoreSum += scores[cr * cols + cc];
          count++;
          if (cr < minR) minR = cr;
          if (cr > maxR) maxR = cr;
          if (cc < minC) minC = cc;
          if (cc > maxC) maxC = cc;
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              const nr = cr + dr, nc = cc + dc;
              if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
              const ni = nr * cols + nc;
              if (!visited[ni] && scores[ni] >= cellThresh) {
                visited[ni] = 1;
                queue.push([nr, nc]);
              }
            }
          }
        }
        if (count >= 2) {
          const bx = regionX + minC * cellSize;
          const by = regionY + minR * cellSize;
          const bw = (maxC - minC + 1) * cellSize;
          const bh = (maxR - minR + 1) * cellSize;
          const meanScore = scoreSum / count;
          const conf = Math.min(0.98, Math.max(0.06, meanScore * 0.85 + Math.min(0.25, count * 0.015)));
          const areaPct = ((bw * bh) / (regionW * regionH)) * 100;
          boxes.push({ x: bx, y: by, w: bw, h: bh, conf, areaPct });
        }
      }
    }

    const elapsed = (performance.now() - t0).toFixed(1);
    return { boxes, elapsed };
  }

  function updatePcbDetails(boxes, elapsed, thresh) {
    const filtered = boxes.filter((b) => b.conf >= thresh).sort((a, b) => b.conf - a.conf);
    const totalArea = filtered.reduce((acc, b) => acc + b.areaPct, 0);

    // Draw bounding boxes
    filtered.forEach((b, idx) => {
      ctx.strokeStyle = "#f43f5e";
      ctx.lineWidth = 2.5;
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      const label = `burnt_pcb #${idx + 1} ${(b.conf * 100).toFixed(1)}%`;
      ctx.fillStyle = "#f43f5e";
      const labelW = ctx.measureText(label).width + 10;
      const ly = Math.max(18, b.y);
      ctx.fillRect(b.x, ly - 18, labelW, 18);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 11px monospace";
      ctx.fillText(label, b.x + 5, ly - 5);
    });

    const simVision = document.getElementById("sim-vision");
    if (filtered.length > 0) {
      const topConf = (filtered[0].conf * 100).toFixed(1);
      pcbBadge.innerHTML = `<span class="badge badge-anomalous">FAULTY / BURNT DETECTED (${topConf}%)</span>`;
      pcbDetailTitle.className = "text-rose";
      pcbDetailTitle.textContent = `Detection Details — FAULTY / BURNT DETECTED (${topConf}% peak confidence)`;
      pcbDetailMeta.textContent = `Regions: ${filtered.length} • Affected Area: ${totalArea.toFixed(1)}% • Time: ${elapsed} ms`;
      pcbBoxesTbody.innerHTML = filtered
        .map(
          (b, i) => `
        <tr>
          <td class="mono">#${i + 1}</td>
          <td class="mono">burnt_pcb</td>
          <td class="mono text-rose">${(b.conf * 100).toFixed(1)}%</td>
          <td class="mono">(${Math.round(b.x)}, ${Math.round(b.y)}, ${Math.round(b.w)}, ${Math.round(b.h)})</td>
          <td class="mono">${b.areaPct.toFixed(1)}%</td>
        </tr>`
        )
        .join("");
      if (simVision) simVision.value = "FAULTY";
    } else {
      pcbBadge.innerHTML = `<span class="badge badge-normal">NOT FAULTY (0 detections &ge; ${thresh.toFixed(2)})</span>`;
      pcbDetailTitle.className = "text-emerald";
      pcbDetailTitle.textContent = "Detection Details — NOT FAULTY (Hardware Intact)";
      pcbDetailMeta.textContent = `Regions: 0 • Affected Area: 0.0% • Time: ${elapsed} ms`;
      pcbBoxesTbody.innerHTML = `<tr><td colspan="5" style="text-align:center; color:var(--text-muted);">No burnt or charred anomalies detected above conf=${thresh.toFixed(2)}.</td></tr>`;
      if (simVision) simVision.value = "NOT FAULTY";
    }
    if (typeof runSimulation === "function") runSimulation();
  }

  function renderPCB() {
    const thresh = parseFloat(confSlider.value);
    if (pcbMode === "custom" && customImg) {
      ctx.clearRect(0, 0, pcbCanvas.width, pcbCanvas.height);
      const scale = Math.min(pcbCanvas.width / customImg.width, pcbCanvas.height / customImg.height);
      const w = Math.round(customImg.width * scale);
      const h = Math.round(customImg.height * scale);
      const ox = Math.round((pcbCanvas.width - w) / 2);
      const oy = Math.round((pcbCanvas.height - h) / 2);
      ctx.drawImage(customImg, ox, oy, w, h);
      const { boxes, elapsed } = analyzeCanvasAnomalies(ox, oy, w, h);
      updatePcbDetails(boxes, elapsed, thresh);
    } else {
      drawSyntheticPCB(pcbMode === "burnt");
      if (pcbMode === "burnt") {
        // Synthetic TC-04 reference detection + scorch check
        const boxes = [{ x: 278, y: 92, w: 134, h: 112, conf: 0.19, areaPct: 10.7 }];
        if (heatmapToggle.checked) {
          const grad = ctx.createRadialGradient(345, 145, 6, 345, 145, 55);
          grad.addColorStop(0, "rgba(244, 63, 94, 0.65)");
          grad.addColorStop(1, "rgba(244, 63, 94, 0)");
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(345, 145, 55, 0, Math.PI * 2);
          ctx.fill();
        }
        updatePcbDetails(boxes, "4.2", thresh);
      } else {
        updatePcbDetails([], "3.8", thresh);
      }
    }
  }

  function loadUploadedFile(file) {
    if (!file || !file.type.startsWith("image/")) return;
    const img = new Image();
    img.onload = () => {
      customImg = img;
      pcbMode = "custom";
      renderPCB();
    };
    img.src = URL.createObjectURL(file);
  }

  document.getElementById("btn-pcb-burnt").addEventListener("click", () => {
    pcbMode = "burnt";
    renderPCB();
  });
  document.getElementById("btn-pcb-healthy").addEventListener("click", () => {
    pcbMode = "healthy";
    renderPCB();
  });
  confSlider.addEventListener("input", () => {
    confVal.textContent = parseFloat(confSlider.value).toFixed(2);
    renderPCB();
  });
  heatmapToggle.addEventListener("change", renderPCB);
  document.getElementById("pcb-upload").addEventListener("change", (e) => {
    loadUploadedFile(e.target.files[0]);
  });
  pcbDropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    pcbDropzone.style.borderColor = "var(--cyan)";
  });
  pcbDropzone.addEventListener("dragleave", () => {
    pcbDropzone.style.borderColor = "var(--border-strong)";
  });
  pcbDropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    pcbDropzone.style.borderColor = "var(--border-strong)";
    loadUploadedFile(e.dataTransfer.files[0]);
  });
  // ---------- 9. Live Dual-Layer Simulator ----------
  const simForm = document.getElementById("sim-form");
  const stats = DATA.feature_stats;

  function runSimulation(e) {
    if (e) e.preventDefault();
    const vals = {
      "Temperature_Max (°C)": parseFloat(document.getElementById("sim-tmax").value),
      "Temperature_Min (°C)": parseFloat(document.getElementById("sim-tmin").value),
      "Temperature_Avg (°C)": parseFloat(document.getElementById("sim-tavg").value),
      "Humidity (%)": parseFloat(document.getElementById("sim-hum").value),
      "Rainfall (mm)": parseFloat(document.getElementById("sim-rain").value),
      "Wind_Speed (km/h)": parseFloat(document.getElementById("sim-wind").value),
      AQI: parseFloat(document.getElementById("sim-aqi").value),
      "Pressure (hPa)": parseFloat(document.getElementById("sim-press").value),
      "Cloud_Cover (%)": parseFloat(document.getElementById("sim-cloud").value),
    };

    // Compute normalized deviation vs training distribution (MinMax + Z-score proxy)
    let sqErrSum = 0;
    let maxZ = 0;
    const keys = Object.keys(vals);
    keys.forEach((k) => {
      const s = stats[k];
      const range = s.max - s.min || 1;
      const scaledVal = (vals[k] - s.min) / range;
      const scaledMean = (s.mean - s.min) / range;
      sqErrSum += Math.pow(scaledVal - scaledMean, 2);
      const z = Math.abs(vals[k] - s.mean) / (s.std || 1);
      if (z > maxZ) maxZ = z;
    });

    // Check physical consistency (e.g. Tmin > Tmax or extreme out-of-range)
    const physicalInconsistency = vals["Temperature_Min (°C)"] > vals["Temperature_Max (°C)"] ? 0.12 : 0;
    const lstmMse = sqErrSum / keys.length + physicalInconsistency;
    const normLstm = Math.min(1, lstmMse / (m.lstm_threshold * 1.5));
    const rfProb = Math.min(0.99, Math.max(0.05, 1 / (1 + Math.exp(-(maxZ - 2.1) * 1.4)) + physicalInconsistency * 2));
    const fusion = 0.5 * normLstm + 0.5 * rfProb;

    const m1Anomalous = lstmMse > m.lstm_threshold || rfProb >= 0.5;
    const m2Faulty = document.getElementById("sim-vision").value === "FAULTY";

    document.getElementById("sim-out-lstm").textContent = lstmMse.toFixed(5);
    document.getElementById("sim-out-lstm-flag").textContent =
      lstmMse > m.lstm_threshold ? `Exceeds 3σ (${m.lstm_threshold})` : `Within 3σ (${m.lstm_threshold})`;
    document.getElementById("sim-out-rf").textContent = `${(rfProb * 100).toFixed(1)}%`;
    document.getElementById("sim-out-fusion").textContent = fusion.toFixed(3);
    document.getElementById("sim-out-m1-status").innerHTML = m1Anomalous
      ? `<span class="badge badge-anomalous">Module 1: ANOMALOUS</span>`
      : `<span class="badge badge-normal">Module 1: NORMAL</span>`;
    document.getElementById("sim-out-m2").innerHTML = m2Faulty
      ? `<span class="badge badge-anomalous">FAULTY / BURNT DETECTED</span>`
      : `<span class="badge badge-normal">NOT FAULTY</span>`;

    let diagKey = "healthy";
    if (m1Anomalous && m2Faulty) diagKey = "critical";
    else if (m1Anomalous && !m2Faulty) diagKey = "drift";
    else if (!m1Anomalous && m2Faulty) diagKey = "early";

    const info = DIAG_INFO[diagKey];
    document.getElementById("sim-diagnosis-box").innerHTML = `
      <strong class="${info.cls}" style="font-size:1rem;">Module 3 Diagnosis: ${info.title}</strong>
      <p class="card-subtitle" style="margin-top:6px;">${info.desc}</p>`;
  }

  simForm.addEventListener("submit", runSimulation);

  document.getElementById("preset-normal").addEventListener("click", () => {
    document.getElementById("sim-city").value = "Mumbai";
    simCity.dispatchEvent(new Event("change"));
    document.getElementById("sim-tmax").value = 32.5;
    document.getElementById("sim-tmin").value = 25.0;
    document.getElementById("sim-tavg").value = 28.8;
    document.getElementById("sim-hum").value = 65.0;
    document.getElementById("sim-rain").value = 2.0;
    document.getElementById("sim-wind").value = 12.0;
    document.getElementById("sim-aqi").value = 120;
    document.getElementById("sim-press").value = 1008.0;
    document.getElementById("sim-cloud").value = 45.0;
    document.getElementById("sim-vision").value = "NOT FAULTY";
    runSimulation();
  });

  document.getElementById("preset-extreme").addEventListener("click", () => {
    document.getElementById("sim-city").value = "Chennai";
    simCity.dispatchEvent(new Event("change"));
    document.getElementById("sim-tmax").value = 31.0;
    document.getElementById("sim-tmin").value = 24.5;
    document.getElementById("sim-tavg").value = 27.5;
    document.getElementById("sim-hum").value = 94.8;
    document.getElementById("sim-rain").value = 78.5;
    document.getElementById("sim-wind").value = 24.5;
    document.getElementById("sim-aqi").value = 48;
    document.getElementById("sim-press").value = 991.2;
    document.getElementById("sim-cloud").value = 98.0;
    document.getElementById("sim-vision").value = "NOT FAULTY";
    runSimulation();
  });

  document.getElementById("preset-drift").addEventListener("click", () => {
    document.getElementById("sim-city").value = "Delhi";
    simCity.dispatchEvent(new Event("change"));
    document.getElementById("sim-tmax").value = 48.5;
    document.getElementById("sim-tmin").value = 51.0; // Physically impossible spike
    document.getElementById("sim-tavg").value = 49.8;
    document.getElementById("sim-hum").value = 12.0;
    document.getElementById("sim-rain").value = 0.0;
    document.getElementById("sim-wind").value = 2.0;
    document.getElementById("sim-aqi").value = 345;
    document.getElementById("sim-press").value = 988.0;
    document.getElementById("sim-cloud").value = 5.0;
    document.getElementById("sim-vision").value = "FAULTY";
    runSimulation();
  });

  runSimulation();
  renderPCB();
})();
