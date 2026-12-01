// 3D Isometric-Perspective Vehicle Renderer & Multi-Route Road Topologies

export const CANVAS_W = 640;
export const CANVAS_H = 360;

export const VEHICLE_TYPES = ['sedan', 'suv', 'truck', 'bus', 'auto', 'bike'];

/**
 * Draws a realistic 3D extruded vehicle oriented along v.angle (radians, 0 = pointing East/+X).
 * Vehicle (v.x, v.y) is the center point; v.length and v.width define size.
 */
export function drawVehicle3D(ctx, v, frameTick, isInvolved, isViolator) {
  const len = v.length;
  const wid = v.width;
  const halfL = len / 2;
  const halfW = wid / 2;

  ctx.save();
  ctx.translate(v.x, v.y);
  ctx.rotate(v.angle || 0);

  // 1. 3D Ground Drop Shadow
  ctx.fillStyle = 'rgba(2, 6, 23, 0.48)';
  ctx.beginPath();
  ctx.roundRect(-halfL + 3, -halfW + 4, len, wid, 5);
  ctx.fill();

  // 2. Tires / Wheels
  ctx.fillStyle = '#090d16';
  if (v.type === 'bike') {
    ctx.fillRect(-halfL + 1, -2.5, 7, 5);
    ctx.fillRect(halfL - 8, -2.5, 7, 5);
  } else if (v.type === 'auto') {
    ctx.fillRect(-halfL + 3, -halfW - 1.5, 7, 3);
    ctx.fillRect(-halfL + 3, halfW - 1.5, 7, 3);
    ctx.fillRect(halfL - 6, -2, 6, 4);
  } else {
    const wheelOffsets = v.type === 'truck' || v.type === 'bus'
      ? [-halfL + 6, -2, halfL - 12]
      : [-halfL + 5, halfL - 12];
    for (const wx of wheelOffsets) {
      ctx.fillRect(wx, -halfW - 1.5, 8, 2.5);
      ctx.fillRect(wx, halfW - 1, 8, 2.5);
    }
  }

  // 3. Draw distinct 3D vehicle body by type
  if (v.type === 'sedan') {
    // Lower extruded chassis skirt
    ctx.fillStyle = shadeColor(v.color, -35);
    ctx.beginPath();
    ctx.roundRect(-halfL, -halfW + 1.5, len, wid, 6);
    ctx.fill();

    // Main body
    ctx.fillStyle = v.color;
    ctx.beginPath();
    ctx.roundRect(-halfL, -halfW, len, wid - 1, 6);
    ctx.fill();

    // Hood creases & trunk bevel
    ctx.fillStyle = shadeColor(v.color, 18);
    ctx.beginPath();
    ctx.roundRect(halfL - 14, -halfW + 3, 11, wid - 7, 3);
    ctx.fill();

    // Front & rear windshields
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(-halfL + 8, -halfW + 3, len - 20, wid - 7, 4);
    ctx.fill();

    // Raised 3D cabin roof
    ctx.fillStyle = shadeColor(v.color, 24);
    ctx.beginPath();
    ctx.roundRect(-halfL + 13, -halfW + 4.5, len - 29, wid - 10, 3);
    ctx.fill();
  } else if (v.type === 'suv') {
    ctx.fillStyle = shadeColor(v.color, -38);
    ctx.beginPath();
    ctx.roundRect(-halfL, -halfW + 2, len, wid, 5);
    ctx.fill();

    ctx.fillStyle = v.color;
    ctx.beginPath();
    ctx.roundRect(-halfL, -halfW - 1, len, wid - 1, 5);
    ctx.fill();

    // Panoramic glass
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(-halfL + 4, -halfW + 2, len - 11, wid - 7, 3);
    ctx.fill();

    // Elevated 3D SUV roof + roof rails
    ctx.fillStyle = shadeColor(v.color, 26);
    ctx.beginPath();
    ctx.roundRect(-halfL + 6, -halfW + 3.5, len - 18, wid - 10, 2);
    ctx.fill();
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(-halfL + 8, -halfW + 4.5, len - 22, 1.4);
    ctx.fillRect(-halfL + 8, halfW - 7.5, len - 22, 1.4);
  } else if (v.type === 'truck') {
    // Long cargo trailer (rear)
    const trailerLen = len * 0.64;
    const cabLen = len * 0.29;
    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    ctx.roundRect(-halfL, -halfW + 2, trailerLen, wid, 2);
    ctx.fill();

    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.roundRect(-halfL, -halfW - 1.5, trailerLen, wid - 1, 2);
    ctx.fill();

    // Ribbed container roof lines
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1;
    for (let rx = -halfL + 5; rx < -halfL + trailerLen - 4; rx += 6) {
      ctx.beginPath();
      ctx.moveTo(rx, -halfW + 1);
      ctx.lineTo(rx, halfW - 4);
      ctx.stroke();
    }

    // Hitch connector
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-halfL + trailerLen - 1, -4, 6, 8);

    // 3D Cab (front)
    const cabX = halfL - cabLen;
    ctx.fillStyle = shadeColor(v.color, -32);
    ctx.beginPath();
    ctx.roundRect(cabX, -halfW + 2, cabLen, wid - 1, 4);
    ctx.fill();
    ctx.fillStyle = v.color;
    ctx.beginPath();
    ctx.roundRect(cabX, -halfW - 0.5, cabLen, wid - 2, 4);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(halfL - 6, -halfW + 2, 4.5, wid - 7);
  } else if (v.type === 'bus') {
    ctx.fillStyle = shadeColor(v.color, -36);
    ctx.beginPath();
    ctx.roundRect(-halfL, -halfW + 2.5, len, wid, 4);
    ctx.fill();

    ctx.fillStyle = v.color;
    ctx.beginPath();
    ctx.roundRect(-halfL, -halfW - 1.5, len, wid - 1, 4);
    ctx.fill();

    // Front panoramic windshield
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(halfL - 7, -halfW + 1.5, 5.5, wid - 6, 2);
    ctx.fill();

    // Roof + dual AC pods
    ctx.fillStyle = shadeColor(v.color, 25);
    ctx.beginPath();
    ctx.roundRect(-halfL + 4, -halfW + 2, len - 13, wid - 7, 2);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.roundRect(-12, -halfW + 5, 11, wid - 13, 2);
    ctx.roundRect(6, -halfW + 5, 11, wid - 13, 2);
    ctx.fill();
  } else if (v.type === 'auto') {
    // Indian Auto-Rickshaw (tapered 3-wheel nose + yellow canopy)
    ctx.fillStyle = '#15803d';
    ctx.beginPath();
    ctx.moveTo(-halfL, -halfW + 1);
    ctx.lineTo(halfL - 9, -halfW + 1);
    ctx.lineTo(halfL, -3);
    ctx.lineTo(halfL, 3);
    ctx.lineTo(halfL - 9, halfW - 1);
    ctx.lineTo(-halfL, halfW - 1);
    ctx.closePath();
    ctx.fill();

    // Iconic yellow 3D canopy roof
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.roundRect(-halfL + 2, -halfW + 2.5, len - 10, wid - 5, 3);
    ctx.fill();

    // Front windscreen
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(halfL - 9, -halfW + 4, 3.5, wid - 8);
  } else {
    // Motorcycle / Scooter with rider
    ctx.fillStyle = v.color;
    ctx.beginPath();
    ctx.roundRect(-halfL + 2, -3.5, len - 4, 7, 3);
    ctx.fill();

    // Handlebars
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(halfL - 7, -6);
    ctx.lineTo(halfL - 7, 6);
    ctx.stroke();

    // Rider shoulders & 3D helmet
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.ellipse(-2, 0, 4.5, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // 4. Headlights & Taillights
  if (v.type !== 'bike' && v.type !== 'auto') {
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(halfL - 1.5, -halfW + 2.5, 2, 4);
    ctx.fillRect(halfL - 1.5, halfW - 7, 2, 4);

    ctx.fillStyle = v.speed < 0.3 ? '#ff1f4b' : '#dc2626';
    ctx.fillRect(-halfL - 0.5, -halfW + 2.5, 2, 4);
    ctx.fillRect(-halfL - 0.5, halfW - 7, 2, 4);
  } else {
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(halfL - 1.5, -1.5, 2.5, 3);
  }

  // 5. Hazard Flashers if involved in accident
  if (isInvolved && Math.floor(frameTick / 9) % 2 === 0) {
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(-halfL - 1, -halfW - 1, 4, 4);
    ctx.fillRect(-halfL - 1, halfW - 3, 4, 4);
    ctx.fillRect(halfL - 3, -halfW - 1, 4, 4);
    ctx.fillRect(halfL - 3, halfW - 3, 4, 4);
  }

  ctx.restore();

  // 6. Axis-aligned AI Bounding Box + Telemetry Label
  const absCos = Math.abs(Math.cos(v.angle || 0));
  const absSin = Math.abs(Math.sin(v.angle || 0));
  const bxW = len * absCos + wid * absSin + 6;
  const bxH = len * absSin + wid * absCos + 6;
  const bxX = v.x - bxW / 2;
  const bxY = v.y - bxH / 2;

  ctx.save();
  ctx.strokeStyle = isInvolved ? '#f43f5e' : isViolator ? '#f59e0b' : 'rgba(16, 185, 129, 0.85)';
  ctx.lineWidth = isInvolved ? 2.4 : 1.25;
  ctx.strokeRect(bxX, bxY, bxW, bxH);

  const kmh = Math.round(v.speed * 20);
  const tag = `${v.type.toUpperCase()} ${kmh}`;
  ctx.font = '700 8px JetBrains Mono, monospace';
  const tw = ctx.measureText(tag).width;
  ctx.fillStyle = isInvolved
    ? '#e11d48'
    : isViolator
    ? '#d97706'
    : 'rgba(15, 23, 42, 0.82)';
  ctx.fillRect(bxX, bxY - 12, tw + 6, 11);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(tag, bxX + 3, bxY - 4);
  ctx.restore();
}

export function getVehicleAABB(v) {
  const absCos = Math.abs(Math.cos(v.angle || 0));
  const absSin = Math.abs(Math.sin(v.angle || 0));
  const w = v.length * absCos + v.width * absSin;
  const h = v.length * absSin + v.width * absCos;
  return [v.x - w / 2, v.y - h / 2, w, h];
}

function shadeColor(hex, amt) {
  const num = parseInt(hex.replace('#', ''), 16);
  const r = Math.min(255, Math.max(0, (num >> 16) + amt));
  const g = Math.min(255, Math.max(0, ((num >> 8) & 0x00ff) + amt));
  const b = Math.min(255, Math.max(0, (num & 0x0000ff) + amt));
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

// Smooth quadratic Bezier waypoint sampler
function sampleQuadCurve(p0, p1, p2, steps = 10) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = (1 - t) * (1 - t) * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0];
    const y = (1 - t) * (1 - t) * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1];
    pts.push([x, y]);
  }
  return pts;
}

// Generate circular arc waypoints around roundabout center (320, 180)
function sampleArc(cx, cy, r, startDeg, endDeg, steps = 14) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const deg = startDeg + ((endDeg - startDeg) * i) / steps;
    const rad = (deg * Math.PI) / 180;
    pts.push([cx + Math.cos(rad) * r, cy + Math.sin(rad) * r]);
  }
  return pts;
}

/**
 * 3 Varied Road Topologies with Multi-Route Vehicle Paths (Straight, Left/Right Turns,
 * Roundabout Ring Exits, and Highway Merge/Branch Ramps)
 */
export const ROAD_SCENARIOS = [
  {
    id: 'intersection_turns',
    label: '4-Way Turning Junction',
    routes: [
      // Eastbound straight & turns
      { id: 'E_STR', approach: 'E', stopLine: 235, pts: [[-50, 206], [235, 206], [690, 206]] },
      { id: 'E_LFT', approach: 'E', stopLine: 235, pts: [[-50, 206], ...sampleQuadCurve([235, 206], [344, 206], [344, 110]), [344, -50]] },
      { id: 'E_RGT', approach: 'E', stopLine: 235, pts: [[-50, 206], ...sampleQuadCurve([235, 206], [292, 206], [292, 260]), [292, 410]] },
      // Westbound straight & turns
      { id: 'W_STR', approach: 'W', stopLine: 405, pts: [[690, 152], [405, 152], [-50, 152]] },
      { id: 'W_LFT', approach: 'W', stopLine: 405, pts: [[690, 152], ...sampleQuadCurve([405, 152], [292, 152], [292, 260]), [292, 410]] },
      { id: 'W_RGT', approach: 'W', stopLine: 405, pts: [[690, 152], ...sampleQuadCurve([405, 152], [344, 152], [344, 110]), [344, -50]] },
      // Southbound straight & turns
      { id: 'S_STR', approach: 'S', stopLine: 98, pts: [[292, -50], [292, 98], [292, 410]] },
      { id: 'S_LFT', approach: 'S', stopLine: 98, pts: [[292, -50], ...sampleQuadCurve([292, 98], [292, 206], [405, 206]), [690, 206]] },
      // Northbound straight & turns
      { id: 'N_STR', approach: 'N', stopLine: 262, pts: [[344, 410], [344, 262], [344, -50]] },
      { id: 'N_LFT', approach: 'N', stopLine: 262, pts: [[344, 410], ...sampleQuadCurve([344, 262], [344, 152], [235, 152]), [-50, 152]] },
    ],
  },
  {
    id: 'roundabout',
    label: '4-Arm Circular Chowk (Roundabout)',
    routes: [
      // Anti-clockwise Indian-style / smooth roundabout ring exits
      { id: 'R_E_S', approach: 'E', stopLine: 218, pts: [[-50, 204], [218, 204], ...sampleArc(320, 180, 62, 156, 108, 8), [294, 410]] },
      { id: 'R_E_E', approach: 'E', stopLine: 218, pts: [[-50, 204], [218, 204], ...sampleArc(320, 180, 62, 156, 22, 12), [690, 204]] },
      { id: 'R_W_N', approach: 'W', stopLine: 422, pts: [[690, 156], [422, 156], ...sampleArc(320, 180, 62, -24, -72, 8), [344, -50]] },
      { id: 'R_W_W', approach: 'W', stopLine: 422, pts: [[690, 156], [422, 156], ...sampleArc(320, 180, 62, -24, -158, 12), [-50, 156]] },
      { id: 'R_S_S', approach: 'S', stopLine: 84, pts: [[294, -50], [294, 84], ...sampleArc(320, 180, 62, -114, -248, 12), [294, 410]] },
      { id: 'R_S_E', approach: 'S', stopLine: 84, pts: [[294, -50], [294, 84], ...sampleArc(320, 180, 62, -114, -338, 14), [690, 204]] },
      { id: 'R_N_N', approach: 'N', stopLine: 276, pts: [[344, 410], [344, 276], ...sampleArc(320, 180, 62, 66, -68, 12), [344, -50]] },
      { id: 'R_N_W', approach: 'N', stopLine: 276, pts: [[344, 410], [344, 276], ...sampleArc(320, 180, 62, 66, -158, 14), [-50, 156]] },
    ],
  },
  {
    id: 'highway_t_junction',
    label: 'Express Highway + Merge Flyover',
    routes: [
      // Main 4-lane East-West Express Highway (high-speed) + North feeder ramp
      { id: 'H_E_1', approach: 'E', stopLine: 240, pts: [[-50, 232], [240, 232], [690, 232]] },
      { id: 'H_E_2', approach: 'E', stopLine: 240, pts: [[-50, 204], [240, 204], [690, 204]] },
      { id: 'H_E_UP', approach: 'E', stopLine: 240, pts: [[-50, 204], ...sampleQuadCurve([240, 204], [342, 204], [342, 110]), [342, -50]] },
      { id: 'H_W_1', approach: 'W', stopLine: 400, pts: [[690, 144], [400, 144], [-50, 144]] },
      { id: 'H_W_2', approach: 'W', stopLine: 400, pts: [[690, 170], [400, 170], [-50, 170]] },
      { id: 'H_W_UP', approach: 'W', stopLine: 400, pts: [[690, 144], ...sampleQuadCurve([400, 144], [342, 144], [342, 100]), [342, -50]] },
      { id: 'H_S_E', approach: 'S', stopLine: 108, pts: [[294, -50], [294, 108], ...sampleQuadCurve([294, 108], [294, 212], [400, 212]), [690, 212]] },
      { id: 'H_S_W', approach: 'S', stopLine: 108, pts: [[294, -50], [294, 108], ...sampleQuadCurve([294, 108], [294, 152], [210, 152]), [-50, 152]] },
    ],
  },
];

export function drawRoadBackground(ctx, scenarioId) {
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Landscaped blocks
  ctx.fillStyle = '#1e293b';
  if (scenarioId === 'highway_t_junction') {
    ctx.fillRect(10, 10, 245, 110);
    ctx.fillRect(385, 10, 245, 110);
    ctx.fillRect(10, 258, CANVAS_W - 20, 92);
  } else {
    ctx.fillRect(10, 10, 245, 110);
    ctx.fillRect(385, 10, 245, 110);
    ctx.fillRect(10, 244, 245, 106);
    ctx.fillRect(385, 244, 245, 106);
  }

  // Asphalt roads
  ctx.fillStyle = '#334155';
  if (scenarioId === 'highway_t_junction') {
    ctx.fillRect(0, 124, CANVAS_W, 128); // wide 4-lane highway
    ctx.fillRect(265, 0, 110, 130);     // North merge ramp
  } else {
    ctx.fillRect(0, 126, CANVAS_W, 108);
    ctx.fillRect(265, 0, 110, CANVAS_H);
  }

  if (scenarioId === 'roundabout') {
    // Roundabout outer asphalt ring
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(320, 180, 92, 0, Math.PI * 2);
    ctx.fill();

    // Dashed ring lane guide
    ctx.save();
    ctx.setLineDash([12, 10]);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(320, 180, 62, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Central landscaped roundabout island
    ctx.fillStyle = '#065f46';
    ctx.beginPath();
    ctx.arc(320, 180, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  // Yellow medians
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (scenarioId === 'highway_t_junction') {
    ctx.moveTo(0, 188);
    ctx.lineTo(240, 188);
    ctx.moveTo(400, 188);
    ctx.lineTo(CANVAS_W, 188);
    ctx.moveTo(320, 0);
    ctx.lineTo(320, 108);
  } else {
    ctx.moveTo(0, 180);
    ctx.lineTo(235, 180);
    ctx.moveTo(405, 180);
    ctx.lineTo(CANVAS_W, 180);
    ctx.moveTo(320, 0);
    ctx.lineTo(320, 98);
    if (scenarioId !== 'highway_t_junction') {
      ctx.moveTo(320, 262);
      ctx.lineTo(320, CANVAS_H);
    }
  }
  ctx.stroke();

  // Highway dashed lane lines
  if (scenarioId === 'highway_t_junction') {
    ctx.save();
    ctx.setLineDash([16, 14]);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, 156);
    ctx.lineTo(CANVAS_W, 156);
    ctx.moveTo(0, 218);
    ctx.lineTo(CANVAS_W, 218);
    ctx.stroke();
    ctx.restore();
  }

  // White Stop Lines
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(235, 182);
  ctx.lineTo(235, scenarioId === 'highway_t_junction' ? 248 : 234);
  ctx.moveTo(405, 126);
  ctx.lineTo(405, 178);
  ctx.moveTo(265, 98);
  ctx.lineTo(318, 98);
  if (scenarioId !== 'highway_t_junction') {
    ctx.moveTo(322, 262);
    ctx.lineTo(375, 262);
  }
  ctx.stroke();

  // Zebra crossings
  ctx.fillStyle = 'rgba(241, 245, 249, 0.34)';
  for (let y = 132; y < 230; y += 13) {
    ctx.fillRect(239, y, 8, 6);
    ctx.fillRect(393, y, 8, 6);
  }
  for (let x = 270; x < 370; x += 13) {
    ctx.fillRect(x, 102, 6, 8);
    if (scenarioId !== 'highway_t_junction') {
      ctx.fillRect(x, 250, 6, 8);
    }
  }
}
