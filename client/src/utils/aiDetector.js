let cocoModelPromise = null;
let loadedModel = null;

const VEHICLE_CLASSES = new Set([
  'car',
  'truck',
  'bus',
  'motorcycle',
  'bicycle',
  'train',
]);

export async function loadVehicleDetector(onStatus) {
  if (loadedModel) return loadedModel;
  if (!cocoModelPromise) {
    cocoModelPromise = (async () => {
      onStatus?.('Loading TensorFlow.js runtime...');
      const tf = await import('@tensorflow/tfjs');
      await tf.ready();
      onStatus?.('Loading COCO-SSD vehicle detection model...');
      const cocoSsd = await import('@tensorflow-models/coco-ssd');
      const model = await cocoSsd.load({ base: 'lite_mobilenet_v2' });
      loadedModel = model;
      onStatus?.('AI Vehicle Detector Ready');
      return model;
    })();
  }
  return cocoModelPromise;
}

export function computeBoxIoU(a, b) {
  const [ax, ay, aw, ah] = a;
  const [bx, by, bw, bh] = b;
  const x1 = Math.max(ax, bx);
  const y1 = Math.max(ay, by);
  const x2 = Math.min(ax + aw, bx + bw);
  const y2 = Math.min(ay + ah, by + bh);
  if (x2 <= x1 || y2 <= y1) return 0;
  const intersection = (x2 - x1) * (y2 - y1);
  const union = aw * ah + bw * bh - intersection;
  return union > 0 ? intersection / union : 0;
}

/**
 * Runs COCO-SSD object detection and evaluates collision / accident risk
 * from overlapping vehicle bounding boxes, pedestrian proximity, and scene density.
 */
export async function analyzeMediaFrame(sourceEl, model) {
  if (!model || !sourceEl) {
    return { detections: [], vehicles: [], accidentDetected: false, confidence: 0, reason: '' };
  }

  const predictions = await model.detect(sourceEl, 20, 0.35);
  const vehicles = predictions.filter((p) => VEHICLE_CLASSES.has(p.class));
  const persons = predictions.filter((p) => p.class === 'person');

  let maxOverlap = 0;
  let collidingPair = null;

  for (let i = 0; i < vehicles.length; i++) {
    for (let j = i + 1; j < vehicles.length; j++) {
      const iou = computeBoxIoU(vehicles[i].bbox, vehicles[j].bbox);
      if (iou > maxOverlap) {
        maxOverlap = iou;
        collidingPair = [vehicles[i], vehicles[j]];
      }
    }
  }

  // Also check vehicle-pedestrian overlap
  let pedestrianOverlap = 0;
  for (const v of vehicles) {
    for (const p of persons) {
      const iou = computeBoxIoU(v.bbox, p.bbox);
      if (iou > pedestrianOverlap) pedestrianOverlap = iou;
    }
  }

  const accidentDetected = maxOverlap >= 0.16 || pedestrianOverlap >= 0.18;
  const rawScore = Math.max(maxOverlap * 2.2, pedestrianOverlap * 2.4);
  const confidence = accidentDetected
    ? Math.min(0.98, Math.max(0.76, Number((0.65 + rawScore * 0.35).toFixed(2))))
    : Math.min(0.45, Number((rawScore * 0.6).toFixed(2)));

  let reason = '';
  if (pedestrianOverlap >= 0.18) {
    reason = `Vehicle-pedestrian collision zone overlap (${Math.round(pedestrianOverlap * 100)}% IoU)`;
  } else if (collidingPair) {
    reason = `Multi-vehicle collision overlap (${collidingPair[0].class} + ${collidingPair[1].class}, ${Math.round(maxOverlap * 100)}% IoU)`;
  }

  return {
    detections: predictions,
    vehicles,
    persons,
    maxOverlap,
    accidentDetected,
    confidence,
    reason,
  };
}

export function drawDetectionsOnCanvas(ctx, detections, width, height, highlightCollision = false) {
  for (const det of detections) {
    const [x, y, w, h] = det.bbox;
    const isVehicle = VEHICLE_CLASSES.has(det.class);
    const color = highlightCollision && isVehicle ? '#e11d48' : isVehicle ? '#10b981' : '#f59e0b';

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(x, y, w, h);

    const label = `${det.class.toUpperCase()} ${Math.round(det.score * 100)}%`;
    ctx.font = '600 11px Inter, sans-serif';
    const textWidth = ctx.measureText(label).width;
    ctx.fillStyle = color;
    const labelY = y > 20 ? y - 18 : y;
    ctx.fillRect(x, labelY, textWidth + 10, 18);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, x + 5, labelY + 13);
    ctx.restore();
  }

  if (highlightCollision) {
    ctx.save();
    ctx.strokeStyle = 'rgba(225, 29, 72, 0.9)';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, width - 4, height - 4);
    ctx.restore();
  }
}

/**
 * Captures a clean forensic JPEG snapshot with GPS, IST time, and Camera ID watermark
 * to attach to the 20km hospital emergency request.
 */
export function captureForensicSnapshot(sourceCanvas, meta = {}) {
  const out = document.createElement('canvas');
  const w = sourceCanvas.width || 640;
  const h = sourceCanvas.height || 360;
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d');
  ctx.drawImage(sourceCanvas, 0, 0, w, h);

  // Top forensic bar
  ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
  ctx.fillRect(0, 0, w, 30);
  ctx.fillStyle = '#f43f5e';
  ctx.beginPath();
  ctx.arc(14, 15, 5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '600 11px JetBrains Mono, monospace';
  const camLabel = meta.cameraId || 'CAM-IN-01';
  const istTime = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
  ctx.fillText(`ACCIDENT ALERT | ${camLabel} | ${istTime} IST`, 26, 19);

  // Bottom GPS watermark
  ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
  ctx.fillRect(0, h - 28, w, 28);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '500 11px JetBrains Mono, monospace';
  const coords =
    meta.lat && meta.lng ? `${Number(meta.lat).toFixed(5)}, ${Number(meta.lng).toFixed(5)}` : 'India GPS';
  const addr = (meta.address || 'India Traffic Grid').slice(0, 46);
  ctx.fillText(`GPS: ${coords} | ${addr}`, 10, h - 10);

  return out.toDataURL('image/jpeg', 0.85);
}
