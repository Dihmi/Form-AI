// ═══════════════════════════════════════════════════════════════════════════
// POSE LIBRARY — pure data & utilities (no DOM, no React)
// ═══════════════════════════════════════════════════════════════════════════

export const POSE_LIBRARY = {
  downdog: {
    label: 'Down Dog',
    view: 'side',
    description: 'Side view — hips high, spine long, heels toward floor.',
    joints: ['hip', 'shoulder', 'knee', 'ankle', 'elbow'],
    mergedNodes: [
      ['L Shoulder', 'R Shoulder'],
      ['L Elbow',    'R Elbow'],
      ['L Hip',      'R Hip'],
      ['L Knee',     'R Knee'],
      ['L Ankle',    'R Ankle'],
    ],
    refLines: { h: null, v: null },
    metrics: [
      { name: 'Hip Angle',      joint: 'hip',      side: 'best', target: { op: '<', value: 90  }, desc: 'Hips high — aim below 90° for full expression' },
      { name: 'Shoulder Angle', joint: 'shoulder', side: 'best', target: { op: '>', value: 160 }, desc: 'Arms and torso form a straight line' },
      { name: 'Knee Angle',     joint: 'knee',     side: 'best', target: { op: '>', value: 160 }, desc: 'Straight legs — bend if hamstrings are tight' },
    ],
  },

  lunge: {
    label: 'Lunge',
    view: 'side',
    description: 'Side view — front knee at 90°, hip open, rear knee hovering.',
    joints: ['hip', 'knee', 'ankle', 'lunge_split'],
    mergedNodes: [
      ['L Shoulder', 'R Shoulder'],
      ['L Elbow',    'R Elbow'],
      ['L Hip',      'R Hip'],
    ],
    refLines: { h: null, v: 0.5 },
    metrics: [
      { name: 'Front Knee', joint: 'knee',        side: 'best', target: { op: '~', value: 90,  tolerance: 15 }, desc: 'Front knee should be close to 90°' },
      { name: 'Hip Angle',  joint: 'hip',         side: 'best', target: { op: '~', value: 120, tolerance: 20 }, desc: 'Hip angle reflects stride length' },
      { name: 'Lunge Split',joint: 'lunge_split', side: 'best', target: { op: '~', value: 140, tolerance: 20 }, desc: 'Angle front-knee → hip → rear-knee' },
    ],
  },

  middlesplit: {
    label: 'Middle Split',
    view: 'front',
    description: 'Front view — legs spread wide to each side, hips square.',
    joints: ['hip', 'knee', 'ankle', 'middle_split'],
    mergedNodes: [],
    refLines: { h: 0.5, v: null },
    metrics: [
      { name: 'Split Angle',    joint: 'middle_split', side: 'L',    target: { op: '>', value: 140 }, desc: 'R Knee → C Hip → L Knee — 180° is a full flat split' },
      { name: 'Knee Symmetry',  joint: 'knee',         side: 'diff', target: { op: '<', value: 15  }, desc: 'L/R knee angle difference — lower means more symmetric' },
      { name: 'Hip Symmetry',   joint: 'hip',          side: 'diff', target: { op: '<', value: 15  }, desc: 'L/R hip angle difference — hips should be square' },
    ],
  },

  backbridge: {
    label: 'Back Bridge',
    view: 'side',
    description: 'Side view — full wheel/bridge, hips high, arms and legs extended.',
    joints: ['shoulder', 'elbow', 'hip', 'knee'],
    mergedNodes: [
      ['L Shoulder', 'R Shoulder'],
      ['L Elbow',    'R Elbow'],
      ['L Hip',      'R Hip'],
      ['L Knee',     'R Knee'],
    ],
    refLines: { h: null, v: null },
    metrics: [
      { name: 'Hip Extension',  joint: 'hip',      side: 'best', target: { op: '>', value: 160 }, desc: 'Hips fully pushed up — aim for as open as possible' },
      { name: 'Shoulder Angle', joint: 'shoulder', side: 'best', target: { op: '<', value: 90  }, desc: 'Shoulders stacked over wrists, arms pressing into floor' },
      { name: 'Knee Angle',     joint: 'knee',     side: 'best', target: { op: '>', value: 140 }, desc: 'Legs extended — straighter legs indicate more flexibility' },
      {
        name: 'Bridge Reach', type: 'distance',
        from: 'L Wrist', to: 'L Ankle', unit: 'ratio',
        target: { op: '<', value: 0.5 },
        desc: 'Wrist-to-ankle distance ÷ total height — lower means a more open bridge',
      },
    ],
  },

  forwardfold: {
    label: 'Fwd Fold',
    view: 'side',
    description: 'Side view — deep hip flexion, spine long.',
    joints: ['hip', 'knee', 'ankle'],
    mergedNodes: [
      ['L Hip',   'R Hip'],
      ['L Knee',  'R Knee'],
      ['L Ankle', 'R Ankle'],
    ],
    refLines: { h: null, v: null },
    metrics: [
      { name: 'Hip Angle', joint: 'hip', side: 'best', target: { op: '<', value: 60 }, desc: 'Deeper fold = smaller angle' },
    ],
  },

  overhead: {
    label: 'Overhead',
    view: 'front',
    description: 'Front view — arms fully overhead, shoulders stable.',
    joints: ['shoulder', 'elbow'],
    mergedNodes: [],
    refLines: { h: null, v: null },
    metrics: [
      { name: 'Shoulder Angle',    joint: 'shoulder', side: 'avg',  target: { op: '>', value: 150 }, desc: 'Arms fully overhead' },
      { name: 'Shoulder Symmetry', joint: 'shoulder', side: 'diff', target: { op: '<', value: 15  }, desc: 'Left/right difference' },
    ],
  },
};

// ─── Landmark index → name ────────────────────────────────────────────────
export const LM = {
  11:'L Shoulder', 12:'R Shoulder',
  13:'L Elbow',    14:'R Elbow',
  15:'L Wrist',    16:'R Wrist',
  19:'L Index',    20:'R Index',
  23:'L Hip',      24:'R Hip',
  25:'L Knee',     26:'R Knee',
  27:'L Ankle',    28:'R Ankle',
  29:'L Heel',     30:'R Heel',
  31:'L Foot Tip', 32:'R Foot Tip',
};

// ─── Derived (virtual) landmark registry ─────────────────────────────────
// HOW TO ADD: append an entry (pick idx ≥ 34), reference by name everywhere.
export const DERIVED_NODES = [
  { idx: 33, name: 'C Hip', type: 'midpoint', sources: ['L Hip', 'R Hip'] },
  // { idx: 34, name: 'C Shoulder', type: 'midpoint', sources: ['L Shoulder', 'R Shoulder'] },
  // { idx: 35, name: 'C Knee',     type: 'midpoint', sources: ['L Knee',     'R Knee']     },
];

// Auto-register derived nodes into LM
for (const d of DERIVED_NODES) LM[d.idx] = d.name;

// Name → index reverse map
export const LM_IDX = Object.fromEntries(Object.entries(LM).map(([k,v]) => [v, +k]));

// ─── Joint definitions ────────────────────────────────────────────────────
export const JOINT_DEFS = [
  { id:'shoulder',     pairs:[{name:'L Shoulder',    idxs:[13,11,23]},{name:'R Shoulder',    idxs:[14,12,24]}] },
  { id:'elbow',        pairs:[{name:'L Elbow',       idxs:[11,13,15]},{name:'R Elbow',       idxs:[12,14,16]}] },
  { id:'wrist',        pairs:[{name:'L Wrist',       idxs:[13,15,19]},{name:'R Wrist',       idxs:[14,16,20]}] },
  { id:'hip',          pairs:[{name:'L Hip',         idxs:[11,23,25]},{name:'R Hip',         idxs:[12,24,26]}] },
  { id:'knee',         pairs:[{name:'L Knee',        idxs:[23,25,27]},{name:'R Knee',        idxs:[24,26,28]}] },
  { id:'ankle',        pairs:[{name:'L Ankle',       idxs:[25,27,31]},{name:'R Ankle',       idxs:[26,28,32]}] },
  { id:'lunge_split',  pairs:[{name:'L Lunge Split', idxs:[25,23,26]},{name:'R Lunge Split', idxs:[26,24,25]}] },
  { id:'middle_split', pairs:[{name:'Middle Split',  idxs:[26,33,25]}] },
];

export const JOINT_CONNECTIONS = {
  shoulder:    [[11,12],[11,13],[12,14]],
  elbow:       [[11,13],[13,15],[12,14],[14,16]],
  wrist:       [[13,15],[15,19],[14,16],[16,20]],
  hip:         [[11,23],[12,24],[23,24]],
  knee:        [[23,25],[24,26]],
  ankle:       [[25,27],[26,28],[27,29],[27,31],[28,30],[28,32]],
  lunge_split:  [[25,23],[23,26],[26,24],[24,25]],
  middle_split: [[25,33],[33,26]],
};

// Vertex map: landmark index → jointId
export const LM_VERTEX_JOINT = (() => {
  const map = {};
  for (const jd of JOINT_DEFS) for (const p of jd.pairs) map[p.idxs[1]] = jd.id;
  return map;
})();

export function getJointIdForLm(idx) { return LM_VERTEX_JOINT[idx] || null; }

// ─── Merge helpers ────────────────────────────────────────────────────────
export function resolveMergedNodes(mergedNodes) {
  return mergedNodes.map(([a,b]) => [LM_IDX[a], LM_IDX[b]]);
}

export function buildMergeMap(pose) {
  const map = {};
  if (!pose) return map;
  for (const [a, b] of resolveMergedNodes(pose.mergedNodes)) {
    const canon = Math.min(a, b);
    map[a] = canon;
    map[b] = canon;
  }
  return map;
}

// ─── Pure math ────────────────────────────────────────────────────────────
// W, H: canvas pixel dimensions (passed explicitly — no DOM access here)
export function angle3(a, b, c, W, H) {
  const bax=(a.x-b.x)*W, bay=(a.y-b.y)*H;
  const bcx=(c.x-b.x)*W, bcy=(c.y-b.y)*H;
  const dot=bax*bcx+bay*bcy;
  const mag=Math.hypot(bax,bay)*Math.hypot(bcx,bcy);
  if (mag===0) return 0;
  return Math.round(Math.acos(Math.max(-1,Math.min(1,dot/mag)))*180/Math.PI);
}

export function evalTarget(value, t) {
  if (t.op==='<') return value<t.value ? 'good' : value<t.value*1.3 ? 'warn' : 'bad';
  if (t.op==='>') return value>t.value ? 'good' : value>t.value*0.8 ? 'warn' : 'bad';
  if (t.op==='~') {
    const tol=t.tolerance||10;
    return Math.abs(value-t.value)<=tol ? 'good' : Math.abs(value-t.value)<=tol*2 ? 'warn' : 'bad';
  }
  return 'warn';
}

export function metricColor(status) {
  return status==='good' ? '#00ffc2' : status==='warn' ? '#ffd700' : '#ff4f8b';
}

export function lmDistance(a, b, W, H) {
  if (!a || !b || a.visibility < 0.2 || b.visibility < 0.2) return null;
  return Math.hypot((a.x - b.x) * W, (a.y - b.y) * H);
}

export function absoluteDistance(fromName, toName, lm, W, H) {
  return lmDistance(lm[LM_IDX[fromName]], lm[LM_IDX[toName]], W, H);
}

export function normalizedDistance(fromName, toName, lm, W, H, calibrationHeight, opts = {}) {
  const rawPx = absoluteDistance(fromName, toName, lm, W, H);
  if (rawPx === null) return null;

  if (opts.refFrom && opts.refTo) {
    const refPx = absoluteDistance(opts.refFrom, opts.refTo, lm, W, H);
    if (!refPx) return null;
    return rawPx / refPx;
  }

  const h = opts.height ?? calibrationHeight;
  if (h) {
    const sh = lm[LM_IDX['L Shoulder']], an = lm[LM_IDX['L Ankle']];
    if (!sh || !an) return null;
    const bodyPx  = Math.hypot((sh.x - an.x) * W, (sh.y - an.y) * H);
    const pxPerCm = bodyPx / (h * 0.85);
    if (!pxPerCm) return null;
    return (rawPx / pxPerCm) / h;
  }
  return null;
}

export function resolveMetric(metric, joints, lm, W, H, calibrationHeight) {
  if (metric.type === 'distance') {
    if (!lm) return null;
    if (LM_IDX[metric.from] == null || LM_IDX[metric.to] == null) return null;

    let value, display, unit;
    if (metric.unit === 'ratio') {
      const ratio = normalizedDistance(metric.from, metric.to, lm, W, H, calibrationHeight,
        { refFrom: metric.refFrom, refTo: metric.refTo });
      if (ratio === null) return null;
      value = Math.round(ratio * 100) / 100;
      display = value.toFixed(2);
      unit = 'ratio';
    } else {
      const px = absoluteDistance(metric.from, metric.to, lm, W, H);
      if (px === null) return null;
      value = Math.round(px);
      display = value + 'px';
      unit = 'px';
    }

    const status = evalTarget(value, metric.target);
    const color  = metricColor(status);
    const barPct = Math.min(100, Math.round(value * 100));
    const opStr  = metric.target.op==='<' ? `< ${metric.target.value}`
                 : metric.target.op==='>' ? `> ${metric.target.value}`
                 : `~${metric.target.value}`;
    const targetStr = `Target ${opStr}${unit==='ratio'?' ratio':unit==='px'?'px':''}`;
    const needsCalib = metric.unit === 'ratio' && !calibrationHeight && !metric.refFrom;
    return { value, display, label: metric.name, color, barPct, status, targetStr,
             desc: metric.desc, target: metric.target, needsCalib };
  }

  // Angle metric
  const byJointSide = {};
  for (const j of joints) byJointSide[j.jointId+'-'+j.side] = j.angle;
  const L = byJointSide[metric.joint+'-L'], R = byJointSide[metric.joint+'-R'];
  let value = null;
  if      (metric.side==='best') { if(L!=null&&R!=null){const t=metric.target.value;value=Math.abs(L-t)<Math.abs(R-t)?L:R;}else value=L??R??null; }
  else if (metric.side==='avg')  { if(L!=null&&R!=null)value=Math.round((L+R)/2);else value=L??R??null; }
  else if (metric.side==='diff') { value=(L!=null&&R!=null)?Math.abs(L-R):null; }
  else if (metric.side==='L')    { value=L??null; }
  else if (metric.side==='R')    { value=R??null; }
  if (value===null) return null;
  const status = evalTarget(value, metric.target);
  const color  = metricColor(status);
  const barPct = Math.min(100, Math.round(value/180*100));
  const targetStr = metric.target.op==='<' ? `Target < ${metric.target.value}°`
                  : metric.target.op==='>' ? `Target > ${metric.target.value}°`
                  : `Target ~${metric.target.value}°`;
  return { value, display:`${value}°`, label:metric.name, color, barPct, status, targetStr, desc:metric.desc, target:metric.target };
}
