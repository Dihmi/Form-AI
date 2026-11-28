/**
 * PoseAnalyzer — React component
 *
 * Drop-in equivalent of Mobi2.html. Requires:
 *   • MediaPipe Pose CDN script loaded before this component mounts:
 *       <script src="https://cdn.jsdelivr.net/npm/@mediapipe/pose@0.5.1675469404/pose.js" crossorigin="anonymous"></script>
 *   • Google Fonts link for Space Mono + Unbounded in <head>
 *   • ./poseLib.js (data + pure utilities)
 *   • ./PoseAnalyzer.css
 */

import React, {
  useRef, useState, useEffect, useCallback, useReducer
} from 'react';
import './PoseAnalyzer.css';
import {
  POSE_LIBRARY, LM, LM_IDX, DERIVED_NODES,
  JOINT_DEFS, JOINT_CONNECTIONS,
  getJointIdForLm, resolveMergedNodes, buildMergeMap,
  angle3, evalTarget, metricColor, lmDistance,
  absoluteDistance, normalizedDistance, resolveMetric,
} from './poseLib.js';

// ─── Constants ──────────────────────────────────────────────────────────────
const LOUPE_SIZE   = 160;
const LOUPE_ZOOM   = 2.5;
const LOUPE_OFFSET = 90;
const ALL_JOINT_IDS = Object.keys(JOINT_CONNECTIONS);

// ─── Helpers ────────────────────────────────────────────────────────────────
function canonical(idx, mergeMap) { return mergeMap[idx] ?? idx; }

function computeInsights(joints) {
  const j = {};
  for (const jt of joints) j[jt.name] = jt.angle;
  const diff = (a,b) => j[a]!=null && j[b]!=null ? Math.abs(j[a]-j[b]) : null;
  const kd = diff('L Knee','R Knee'), hd = diff('L Hip','R Hip');
  const ins = [];
  if (kd!==null && kd>20) ins.push({ l:'red',   t:'<strong>Knee asymmetry</strong> '+kd+'°' });
  else if (kd!==null && kd<10) ins.push({ l:'green', t:'<strong>Knee symmetry</strong> good' });
  if (hd!==null && hd>20) ins.push({ l:'red', t:'<strong>Hip asymmetry</strong> '+hd+'°' });
  if (!ins.length && joints.length) ins.push({ l:'green', t:'<strong>Alignment looks balanced</strong>' });
  return ins;
}

// ─── Component ──────────────────────────────────────────────────────────────
export default function PoseAnalyzer() {

  // ── DOM refs (not reactive) ───────────────────────────────────────────────
  const canvasRef      = useRef(null);
  const sourceImgRef   = useRef(null);
  const loupeRef       = useRef(null);
  const loupeCanvasRef = useRef(null);
  const fileInputRef   = useRef(null);

  // ── Model / detection refs ────────────────────────────────────────────────
  const poseModelRef         = useRef(null);
  const modelReadyRef        = useRef(false);
  const lastLandmarksRef     = useRef(null);    // raw MediaPipe output

  // ── Placement / drag refs (don't need re-renders) ────────────────────────
  const placingIdxRef    = useRef(null);
  const placingAllIdxsRef= useRef([]);
  const draggingAxisRef  = useRef(null);        // 'h' | 'v' | null

  // ── State that drives the UI ──────────────────────────────────────────────
  const [currentPoseKey, setCurrentPoseKey] = useState(null);
  const [activeJoints, setActiveJoints]     = useState(() => new Set(ALL_JOINT_IDS));
  const [compJoints, setCompJoints]         = useState(() => new Set());
  const [visibleJoints, setVisibleJoints]   = useState(() => new Set(ALL_JOINT_IDS));
  const [manualLandmarks, setManualLandmarks] = useState({});
  const [calibH, setCalibH]                 = useState(null);
  const [refLines, setRefLines]             = useState({ h: null, v: null });
  const [mergeMap, setMergeMap]             = useState({});
  const [imageReady, setImageReady]         = useState(false);
  const [dropOver, setDropOver]             = useState(false);
  const [groupCollapsed, setGroupCollapsed] = useState({});

  // placing mode (drives banner + loupe visibility + canvas border)
  const [placingState, setPlacingState]     = useState({ active: false, label: '' });

  // loading overlay
  const [loading, setLoading]               = useState({ active: true, text: 'Initializing…' });

  // status bar
  const [status, setStatusState]            = useState({ type: '', msg: 'awaiting image' });

  // badge values computed after each draw
  const [badges, setBadges]                 = useState({});   // idx → { conf, angle, confColor, angleColor }

  // resolved metrics + insights after each draw
  const [metricsData, setMetricsData]       = useState([]);
  const [pendingMetrics, setPendingMetrics] = useState([]);
  const [insightsData, setInsightsData]     = useState([]);

  // loupe position (updated on mousemove, no re-render needed → use ref + direct style)
  const loupeStyleRef = useRef({ left: 0, top: 0 });

  // Shadow refs: always current, used in event handlers to avoid stale closures
  const activeJointsRef   = useRef(activeJoints);
  const compJointsRef     = useRef(compJoints);
  const visibleJointsRef  = useRef(visibleJoints);
  const manualLandmarksRef= useRef(manualLandmarks);
  const calibHRef         = useRef(calibH);
  const refLinesRef       = useRef(refLines);
  const mergeMapRef       = useRef(mergeMap);
  const currentPoseKeyRef = useRef(currentPoseKey);
  const imageReadyRef     = useRef(imageReady);

  useEffect(() => { activeJointsRef.current   = activeJoints; },   [activeJoints]);
  useEffect(() => { compJointsRef.current     = compJoints; },     [compJoints]);
  useEffect(() => { visibleJointsRef.current  = visibleJoints; },  [visibleJoints]);
  useEffect(() => { manualLandmarksRef.current= manualLandmarks; },[manualLandmarks]);
  useEffect(() => { calibHRef.current         = calibH; },         [calibH]);
  useEffect(() => { refLinesRef.current       = refLines; },       [refLines]);
  useEffect(() => { mergeMapRef.current       = mergeMap; },       [mergeMap]);
  useEffect(() => { currentPoseKeyRef.current = currentPoseKey; }, [currentPoseKey]);
  useEffect(() => { imageReadyRef.current     = imageReady; },     [imageReady]);

  // ── Status helper ─────────────────────────────────────────────────────────
  const setStatus = useCallback((type, msg) => setStatusState({ type, msg }), []);

  // ── getMerged: merge/derive landmarks from latest detection ───────────────
  const getMerged = useCallback(() => {
    const ml = manualLandmarksRef.current;
    const lpr = lastLandmarksRef.current;
    const mm  = mergeMapRef.current;
    const cpk = currentPoseKeyRef.current;

    const base = lpr
      ? lpr.map(l => ({ ...l }))
      : Array(33).fill(null).map(() => ({ x:0, y:0, z:0, visibility:0 }));

    for (const [i, pos] of Object.entries(ml))
      base[+i] = { x:pos.x, y:pos.y, z:0, visibility:1.0, manual:true };

    const pose = cpk ? POSE_LIBRARY[cpk] : null;
    if (pose) {
      for (const [a, b] of resolveMergedNodes(pose.mergedNodes)) {
        const manA = !!ml[a], manB = !!ml[b];
        if (manA && !manB)       { base[b] = { ...base[a] }; }
        else if (manB && !manA)  { base[a] = { ...base[b] }; }
        else if (!manA && !manB) {
          const va = base[a]?.visibility ?? 0, vb = base[b]?.visibility ?? 0;
          if (va >= vb) base[b] = { ...base[a] };
          else          base[a] = { ...base[b] };
        }
      }
    }

    for (const d of DERIVED_NODES) {
      if (d.type === 'midpoint') {
        const srcIdxs = d.sources.map(n => LM_IDX[n]).filter(i => i != null);
        const valid   = srcIdxs.map(i => base[i]).filter(l => l && l.visibility > 0.1);
        if (valid.length) {
          base[d.idx] = {
            x:          valid.reduce((s,l) => s+l.x, 0) / valid.length,
            y:          valid.reduce((s,l) => s+l.y, 0) / valid.length,
            z:          valid.reduce((s,l) => s+l.z, 0) / valid.length,
            visibility: Math.min(...valid.map(l => l.visibility)),
          };
        } else {
          base[d.idx] = { x:0, y:0, z:0, visibility:0 };
        }
      }
    }
    return base;
  }, []);

  // ── getActiveJoints ───────────────────────────────────────────────────────
  const getActiveJoints = useCallback((lm, W, H) => {
    const aj  = activeJointsRef.current;
    const cj  = compJointsRef.current;
    const vis = i => lm[i] && lm[i].visibility > 0.35;
    const joints = [];
    for (const jd of JOINT_DEFS) {
      if (!aj.has(jd.id)) continue;
      for (const p of jd.pairs) {
        if (p.idxs.every(i => vis(i))) {
          const raw   = angle3(lm[p.idxs[0]], lm[p.idxs[1]], lm[p.idxs[2]], W, H);
          const ang   = cj.has(jd.id) ? 360 - raw : raw;
          joints.push({ name:p.name, angle:ang, rawAngle:raw, idxs:p.idxs,
                        jointId:jd.id, side:p.name.startsWith('L')?'L':'R',
                        isComplementary:cj.has(jd.id) });
        }
      }
    }
    return joints;
  }, []);

  // ── Canvas drawing (all imperative, same as original) ─────────────────────
  const drawSkeleton = useCallback((ctx, lm, W, H) => {
    const aj = activeJointsRef.current;
    const lw = Math.max(1.5, 2*Math.max(W,H)/600);
    const drawn = new Set();
    for (const jd of JOINT_DEFS) {
      if (!aj.has(jd.id)) continue;
      const isSplit = jd.id==='lunge_split' || jd.id==='middle_split';
      for (const [a,b] of (JOINT_CONNECTIONS[jd.id]||[])) {
        const key = Math.min(a,b)+'-'+Math.max(a,b);
        if (drawn.has(key)) continue; drawn.add(key);
        const pa=lm[a], pb=lm[b];
        if (!pa||!pb||pa.visibility<0.3||pb.visibility<0.3) continue;
        const vis = Math.min(pa.visibility, pb.visibility);
        if (isSplit) {
          ctx.save(); ctx.setLineDash([6,5]);
          ctx.strokeStyle = `rgba(0,255,194,${vis*0.6})`;
          ctx.lineWidth   = Math.max(1.5, 2*Math.max(W,H)/600);
          ctx.beginPath(); ctx.moveTo(pa.x*W,pa.y*H); ctx.lineTo(pb.x*W,pb.y*H); ctx.stroke();
          ctx.restore();
        } else {
          ctx.strokeStyle = `rgba(255,255,255,${vis*0.45})`;
          ctx.lineWidth   = lw;
          ctx.beginPath(); ctx.moveTo(pa.x*W,pa.y*H); ctx.lineTo(pb.x*W,pb.y*H); ctx.stroke();
        }
      }
    }
  }, []);

  const drawRefLines = useCallback((ctx, W, H, rl) => {
    const sc = Math.max(W,H)/600;
    ctx.save(); ctx.setLineDash([8,6]);
    if (rl.h!==null) {
      const y = rl.h*H;
      ctx.strokeStyle='rgba(123,94,167,0.25)'; ctx.lineWidth=Math.max(3,5*sc); ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(W,y); ctx.stroke();
      ctx.strokeStyle='rgba(123,94,167,0.9)';  ctx.lineWidth=Math.max(1,1.5*sc); ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(W,y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle='#7b5ea7'; ctx.beginPath(); ctx.arc(W-20,y,6*sc,0,Math.PI*2); ctx.fill();
      ctx.font=`bold ${Math.round(10*sc)}px "Space Mono",monospace`; ctx.fillStyle='rgba(123,94,167,0.85)';
      ctx.textAlign='right'; ctx.textBaseline='bottom'; ctx.fillText('H',W-30,y-4);
      ctx.setLineDash([8,6]);
    }
    if (rl.v!==null) {
      const x = rl.v*W;
      ctx.strokeStyle='rgba(123,94,167,0.25)'; ctx.lineWidth=Math.max(3,5*sc); ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,H); ctx.stroke();
      ctx.strokeStyle='rgba(123,94,167,0.9)';  ctx.lineWidth=Math.max(1,1.5*sc); ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,H); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle='#7b5ea7'; ctx.beginPath(); ctx.arc(x,20,6*sc,0,Math.PI*2); ctx.fill();
      ctx.font=`bold ${Math.round(10*sc)}px "Space Mono",monospace`; ctx.fillStyle='rgba(123,94,167,0.85)';
      ctx.textAlign='left'; ctx.textBaseline='top'; ctx.fillText('V',x+10,8);
      ctx.setLineDash([8,6]);
    }
    ctx.restore();
  }, []);

  // jointColorInContext needs access to current pose + resolved metrics
  const jointColorInContext = useCallback((jointId, angle, joints, lm, W, H, calibration) => {
    const cpk = currentPoseKeyRef.current;
    if (!cpk) return angle>150?'#00ffc2':angle>100?'#ffd700':'#ff4f8b';
    const pose = POSE_LIBRARY[cpk];
    const resolved = pose.metrics.map(m => resolveMetric(m, joints, lm, W, H, calibration)).filter(Boolean);
    const match = resolved.find(r => {
      const metric = pose.metrics.find(m => m.name===r.label);
      return metric && metric.joint === jointId;
    });
    return match ? match.color : '#aaaaaa';
  }, []);

  const drawAngleOverlays = useCallback((ctx, joints, lm, W, H, calibration) => {
    const sc       = Math.max(W,H)/600;
    const fontSize = Math.round(Math.max(11,13*sc));
    const arcR     = Math.round(Math.max(14,22*sc));
    const pillH    = Math.round(fontSize*1.9);
    const lineLen  = Math.round(Math.max(28,40*sc));
    const mm       = mergeMapRef.current;
    const vj       = visibleJointsRef.current;

    let sumX=0, sumY=0, cnt=0;
    for (const l of lm) { if (l && l.visibility>0.3) { sumX+=l.x*W; sumY+=l.y*H; cnt++; } }
    const cX=sumX/(cnt||1), cY=sumY/(cnt||1);

    const drawnVertices = new Set();
    for (const j of joints) {
      if (!vj.has(j.jointId)) continue;
      const [ia,ib,ic] = j.idxs;
      const canonVtx = canonical(ib, mm);
      const dedupKey = j.jointId+':'+canonVtx;
      if (drawnVertices.has(dedupKey)) continue;
      drawnVertices.add(dedupKey);

      const la=lm[ia], lb=lm[ib], lc=lm[ic];
      if (!la||!lb||!lc) continue;
      const bx=lb.x*W, by=lb.y*H, ax=la.x*W, ay=la.y*H, cx=lc.x*W, cy=lc.y*H;
      const col = jointColorInContext(j.jointId, j.angle, joints, lm, W, H, calibration);

      const a1=Math.atan2(ay-by,ax-bx), a2=Math.atan2(cy-by,cx-bx);
      const cwSweep = ((a2-a1) % (2*Math.PI)+2*Math.PI) % (2*Math.PI);
      const cwDeg   = Math.round(cwSweep*180/Math.PI);
      const innerIsCW = Math.abs(cwDeg-j.rawAngle) < Math.abs((360-cwDeg)-j.rawAngle);
      const boldCCW   = j.isComplementary ? innerIsCW : !innerIsCW;

      ctx.beginPath(); ctx.arc(bx,by,arcR,a1,a2,boldCCW);
      ctx.strokeStyle=col; ctx.lineWidth=Math.max(2,2.5*sc); ctx.stroke();
      ctx.beginPath(); ctx.arc(bx,by,arcR,a1,a2,!boldCCW);
      ctx.strokeStyle=col+'33'; ctx.lineWidth=Math.max(1,1.5*sc); ctx.stroke();

      let sweepDelta;
      if (!boldCCW) sweepDelta = cwSweep;
      else          sweepDelta = -(2*Math.PI - cwSweep);
      const midAng = a1 + sweepDelta/2;
      let bsX=Math.cos(midAng), bsY=Math.sin(midAng);
      if (bsX*(cX-bx)+bsY*(cY-by) > 0) { bsX=-bsX; bsY=-bsY; }

      const lsX=bx+bsX*(arcR+4), lsY=by+bsY*(arcR+4), leX=bx+bsX*(arcR+lineLen), leY=by+bsY*(arcR+lineLen);
      ctx.beginPath(); ctx.moveTo(lsX,lsY); ctx.lineTo(leX,leY);
      ctx.strokeStyle=col; ctx.lineWidth=Math.max(1,1.2*sc); ctx.setLineDash([3,3]); ctx.stroke(); ctx.setLineDash([]);

      const isMergedVtx = mm[ib]!==undefined;
      const labelName   = isMergedVtx ? j.name.replace(/^[LR] /,'') : j.name;
      const compMark    = j.isComplementary ? '∠' : '';
      const label = `${labelName}  ${compMark}${j.angle}°`;
      ctx.font = `bold ${fontSize}px "Space Mono",monospace`;
      const tw=ctx.measureText(label).width;
      const pW=tw+fontSize*1.2, pX=leX+bsX*6, pY=leY+bsY*6;
      ctx.save(); ctx.translate(pX,pY);
      ctx.beginPath(); ctx.roundRect(-pW/2,-pillH/2,pW,pillH,pillH*0.4);
      ctx.fillStyle='rgba(10,10,15,0.82)'; ctx.fill();
      ctx.strokeStyle=col; ctx.lineWidth=Math.max(1,1.2*sc); ctx.stroke();
      ctx.fillStyle=col; ctx.textAlign='center'; ctx.textBaseline='middle';
      ctx.fillText(label,0,0); ctx.restore();
      ctx.beginPath(); ctx.arc(bx,by,Math.max(3,4*sc),0,Math.PI*2); ctx.fillStyle=col; ctx.fill();
    }
  }, [jointColorInContext]);

  const drawDistanceOverlays = useCallback((ctx, lm, W, H, calibration) => {
    const cpk = currentPoseKeyRef.current;
    if (!cpk) return;
    const pose = POSE_LIBRARY[cpk];
    const sc = Math.max(W,H)/600;
    const fontSize = Math.round(Math.max(10,12*sc));
    const pillH = Math.round(fontSize*1.9);

    for (const metric of pose.metrics) {
      if (metric.type !== 'distance') continue;
      const fromIdx=LM_IDX[metric.from], toIdx=LM_IDX[metric.to];
      if (fromIdx==null||toIdx==null) continue;
      const pa=lm[fromIdx], pb=lm[toIdx];
      if (!pa||!pb||pa.visibility<0.25||pb.visibility<0.25) continue;
      const resolved = resolveMetric(metric, [], lm, W, H, calibration);
      if (!resolved) continue;

      const x1=pa.x*W, y1=pa.y*H, x2=pb.x*W, y2=pb.y*H, col=resolved.color;
      ctx.save(); ctx.setLineDash([6,4]);
      ctx.strokeStyle=col; ctx.lineWidth=Math.max(1.5,2*sc);
      ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke();
      ctx.restore();
      for (const [ex,ey] of [[x1,y1],[x2,y2]]) {
        ctx.beginPath(); ctx.arc(ex,ey,Math.max(3,4*sc),0,Math.PI*2); ctx.fillStyle=col; ctx.fill();
      }
      const mx=(x1+x2)/2, my=(y1+y2)/2;
      const dx=x2-x1, dy=y2-y1, len=Math.hypot(dx,dy)||1;
      let nx=-dy/len, ny=dx/len;
      if (nx*(W/2-mx)+ny*(H/2-my) > 0) { nx=-nx; ny=-ny; }
      const offset=Math.max(16,20*sc);
      const lx=mx+nx*offset, ly=my+ny*offset;
      const labelText=`${metric.name}  ${resolved.display}`;
      ctx.font=`bold ${fontSize}px "Space Mono",monospace`;
      const tw=ctx.measureText(labelText).width;
      const pW=tw+fontSize*1.2;
      ctx.save(); ctx.translate(lx,ly);
      ctx.beginPath(); ctx.roundRect(-pW/2,-pillH/2,pW,pillH,pillH*0.4);
      ctx.fillStyle='rgba(10,10,15,0.82)'; ctx.fill();
      ctx.strokeStyle=col; ctx.lineWidth=Math.max(1,1.2*sc); ctx.stroke();
      ctx.fillStyle=col; ctx.textAlign='center'; ctx.textBaseline='middle';
      ctx.fillText(labelText,0,0); ctx.restore();
    }
  }, []);

  const drawManualDots = useCallback((ctx, lm, W, H) => {
    const ml = manualLandmarksRef.current;
    const mm = mergeMapRef.current;
    const sc = Math.max(W,H)/600;
    const drawnPos = new Set();
    for (const [i, pos] of Object.entries(ml)) {
      const key = pos.x.toFixed(4)+','+pos.y.toFixed(4);
      if (drawnPos.has(key)) continue; drawnPos.add(key);
      const x=pos.x*W, y=pos.y*H;
      const isMergedNode = mm[+i]!==undefined;
      const name = isMergedNode ? (LM[+i]||'').replace(/^[LR] /,'') : (LM[+i]||'');
      ctx.beginPath(); ctx.arc(x,y,Math.max(9,11*sc),0,Math.PI*2);
      ctx.strokeStyle='rgba(240,165,0,0.75)'; ctx.lineWidth=Math.max(1.5,2*sc);
      ctx.setLineDash([3,3]); ctx.stroke(); ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(x,y,Math.max(3,4*sc),0,Math.PI*2); ctx.fillStyle='#f0a500'; ctx.fill();
      if (name) {
        const fs=Math.round(Math.max(8,9*sc));
        ctx.font=`bold ${fs}px "Space Mono",monospace`;
        const tw=ctx.measureText(name).width, ly2=y-Math.max(15,18*sc);
        ctx.fillStyle='rgba(10,10,15,0.85)'; ctx.fillRect(x-tw/2-3,ly2-fs,tw+6,fs+3);
        ctx.fillStyle='#f0a500'; ctx.textAlign='center'; ctx.textBaseline='bottom';
        ctx.fillText(name,x,ly2+1);
      }
    }
  }, []);

  // ── fullReRender: draws canvas and updates badge / metric state ───────────
  const fullReRender = useCallback(() => {
    const canvas = canvasRef.current;
    const img    = sourceImgRef.current;
    if (!canvas || !img || !img.naturalWidth) return;

    const ctx = canvas.getContext('2d');
    const W = img.naturalWidth, H = img.naturalHeight;
    canvas.width = W; canvas.height = H;
    ctx.clearRect(0,0,W,H); ctx.drawImage(img,0,0);

    const rl   = refLinesRef.current;
    const cal  = calibHRef.current;
    const mm   = mergeMapRef.current;
    const lm   = getMerged();

    drawSkeleton(ctx, lm, W, H);
    drawRefLines(ctx, W, H, rl);

    const joints = getActiveJoints(lm, W, H);

    // Compute badge data for the node list
    const newBadges = {};
    for (let i=0; i<34; i++) {  // 34 to include derived nodes
      if (!LM[i]) continue;
      const v = lm[i] ? Math.round(lm[i].visibility*100) : 0;
      const isM = !!manualLandmarksRef.current[i];
      newBadges[i] = {
        conf: isM ? '✎' : (v>0 ? v+'%' : ''),
        confColor: isM ? 'var(--manual)' : v>60 ? 'var(--accent)' : v>30 ? '#ffd700' : 'var(--accent2)',
        angle: '',
        angleColor: 'var(--muted)',
      };
    }
    // Write angles per joint, deduplicating merged pairs
    const writtenKeys = new Set();
    for (const j of joints) {
      const canon = canonical(j.idxs[1], mm);
      const key   = j.jointId+':'+canon;
      if (writtenKeys.has(key)) continue; writtenKeys.add(key);
      const idx = j.idxs[1];
      if (newBadges[idx]) {
        newBadges[idx].angle      = j.angle+'°';
        newBadges[idx].angleColor = jointColorInContext(j.jointId, j.angle, joints, lm, W, H, cal);
      }
    }
    setBadges(newBadges);

    drawAngleOverlays(ctx, joints, lm, W, H, cal);
    drawDistanceOverlays(ctx, lm, W, H, cal);
    drawManualDots(ctx, lm, W, H);

    // Metrics
    const cpk = currentPoseKeyRef.current;
    const pose = cpk ? POSE_LIBRARY[cpk] : null;
    if (pose) {
      const resolved = pose.metrics.map(m => resolveMetric(m, joints, lm, W, H, cal)).filter(Boolean);
      const pending  = pose.metrics.filter(m =>
        m.type==='distance' && m.unit==='ratio' && !cal && !m.refFrom
      );
      setMetricsData(resolved);
      setPendingMetrics(pending);
    } else {
      setMetricsData([]); setPendingMetrics([]);
    }

    // Insights (free mode only)
    if (!cpk) setInsightsData(computeInsights(joints));
    else      setInsightsData([]);
  }, [getMerged, getActiveJoints, drawSkeleton, drawRefLines, drawAngleOverlays,
      drawDistanceOverlays, drawManualDots, jointColorInContext]);

  // ── MediaPipe init ────────────────────────────────────────────────────────
  useEffect(() => {
    const Pose = window.Pose;
    if (!Pose) { setStatusState({ type:'', msg:'MediaPipe not loaded — add CDN script to index.html' }); setLoading({ active:false, text:'' }); return; }

    const model = new Pose({
      locateFile: f => `https://cdn.jsdelivr.net/npm/@mediapipe/pose@0.5.1675469404/${f}`,
    });
    model.setOptions({ modelComplexity:1, smoothLandmarks:false, enableSegmentation:false,
                       minDetectionConfidence:0.5, minTrackingConfidence:0.5 });
    model.onResults(results => {
      setLoading({ active:false, text:'' });
      const canvas = canvasRef.current;
      const img    = sourceImgRef.current;
      if (!canvas || !img) return;
      canvas.width  = results.image.width;
      canvas.height = results.image.height;
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(results.image,0,0);
      if (results.poseLandmarks) {
        lastLandmarksRef.current = results.poseLandmarks;
        setImageReady(true);
        fullReRender();
        setStatus('ready','Pose detected');
      } else {
        lastLandmarksRef.current = null;
        setImageReady(false);
        setBadges({}); setMetricsData([]); setPendingMetrics([]); setInsightsData([]);
        setStatus('','No pose detected — try a clearer image');
      }
    });
    model.initialize()
      .then(() => {
        modelReadyRef.current = true;
        poseModelRef.current  = model;
        setLoading({ active:false, text:'' });
        setStatus('ready','Model ready · drop an image');
      })
      .catch(err => {
        setLoading({ active:false, text:'' });
        setStatus('','Model load failed');
        console.error(err);
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Re-draw whenever key state changes ────────────────────────────────────
  useEffect(() => {
    if (imageReady) fullReRender();
  }, [imageReady, activeJoints, compJoints, visibleJoints, manualLandmarks, calibH, refLines, currentPoseKey, fullReRender]);

  // ── Image processing ──────────────────────────────────────────────────────
  const processImage = useCallback((file) => {
    if (!modelReadyRef.current) { alert('Model still loading…'); return; }
    if (!file || !file.type.startsWith('image/')) { alert('Please provide an image file.'); return; }
    lastLandmarksRef.current = null;
    setManualLandmarks({});
    setImageReady(false);
    placingIdxRef.current = null;
    placingAllIdxsRef.current = [];
    setPlacingState({ active:false, label:'' });
    setLoading({ active:true, text:'Detecting pose…' });

    const reader = new FileReader();
    reader.onload = e => {
      const img = sourceImgRef.current;
      if (!img) return;
      img.onload = async () => {
        setStatus('','Analyzing…');
        try {
          poseModelRef.current.reset();
          await poseModelRef.current.send({ image: img });
        } catch (err) {
          setLoading({ active:false, text:'' });
          setStatus('','Detection error');
          console.error(err);
        }
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  }, [setStatus]);

  // ── Activate pose ─────────────────────────────────────────────────────────
  const activatePose = useCallback((key) => {
    setCurrentPoseKey(key);
    const pose = key ? POSE_LIBRARY[key] : null;
    const mm   = buildMergeMap(pose);
    setMergeMap(mm);

    if (!pose) {
      setActiveJoints(new Set(ALL_JOINT_IDS));
      setRefLines({ h:null, v:null });
      setVisibleJoints(new Set(ALL_JOINT_IDS));
    } else {
      setActiveJoints(new Set(pose.joints));
      setRefLines({ h: pose.refLines.h, v: pose.refLines.v });
      setVisibleJoints(new Set(pose.metrics.map(m => m.joint)));
    }
  }, []);

  // ── Placement ─────────────────────────────────────────────────────────────
  const startPlacing = useCallback((idx, allIdxs) => {
    if (!canvasRef.current?.width) return;
    placingIdxRef.current     = idx;
    placingAllIdxsRef.current = allIdxs || [idx];
    const name = allIdxs.length > 1
      ? (LM[allIdxs[0]]||'').replace(/^[LR] /,'')
      : (LM[idx]||String(idx));
    setPlacingState({ active:true, label:name });
    setStatus('editing', `Drag on image to place ${name} — release to confirm`);
  }, [setStatus]);

  const cancelPlacing = useCallback(() => {
    placingIdxRef.current     = null;
    placingAllIdxsRef.current = [];
    setPlacingState({ active:false, label:'' });
    if (loupeRef.current) loupeRef.current.style.display = 'none';
    const canvas = canvasRef.current;
    if (canvas) canvas.style.cursor = '';
    setStatus('ready', lastLandmarksRef.current ? 'Pose detected' : 'Model ready · drop an image');
  }, [setStatus]);

  const recordPlacement = useCallback((clientX, clientY) => {
    const canvas = canvasRef.current;
    if (!placingIdxRef.current && placingIdxRef.current!==0) return;
    if (!canvas?.width) return;
    const rect = canvas.getBoundingClientRect();
    const nx = (clientX-rect.left) * (canvas.width/rect.width)  / canvas.width;
    const ny = (clientY-rect.top)  * (canvas.height/rect.height)/ canvas.height;
    setManualLandmarks(prev => {
      const next = { ...prev };
      for (const i of placingAllIdxsRef.current) next[i] = { x:nx, y:ny };
      return next;
    });
    cancelPlacing();
  }, [cancelPlacing]);

  const updateLoupe = useCallback((clientX, clientY) => {
    const canvas = canvasRef.current;
    const loupe  = loupeRef.current;
    const loupeCanvas = loupeCanvasRef.current;
    if (!canvas?.width || !loupe || !loupeCanvas) return;
    const rect = canvas.getBoundingClientRect();
    const cx = (clientX-rect.left)*(canvas.width/rect.width);
    const cy = (clientY-rect.top) *(canvas.height/rect.height);
    const lctx  = loupeCanvas.getContext('2d');
    const halfW = (LOUPE_SIZE/LOUPE_ZOOM)/2;
    lctx.clearRect(0,0,LOUPE_SIZE,LOUPE_SIZE);
    lctx.drawImage(canvas, cx-halfW, cy-halfW, halfW*2, halfW*2, 0, 0, LOUPE_SIZE, LOUPE_SIZE);
    const lx = Math.max(10, Math.min(window.innerWidth-LOUPE_SIZE-10,  clientX+LOUPE_OFFSET));
    const ly = Math.max(10, Math.min(window.innerHeight-LOUPE_SIZE-10, clientY-LOUPE_SIZE/2));
    loupe.style.left = lx+'px';
    loupe.style.top  = ly+'px';
    loupe.style.display = 'block';
  }, []);

  // ── Canvas event handlers (attached with useEffect to avoid stale closures) ──
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    function getCanvasPos(e) {
      const rect = canvas.getBoundingClientRect();
      const cx = ((e.touches?e.touches[0].clientX:e.clientX) - rect.left);
      const cy = ((e.touches?e.touches[0].clientY:e.clientY) - rect.top);
      return { x:cx*(canvas.width/rect.width), y:cy*(canvas.height/rect.height) };
    }

    function onMouseMove(e) {
      if (placingIdxRef.current !== null) { updateLoupe(e.clientX, e.clientY); return; }
      if (!canvas.width) return;
      const { x, y } = getCanvasPos(e);
      const rl = refLinesRef.current;
      if (rl.h!==null && Math.abs(y-rl.h*canvas.height)<12)      canvas.style.cursor='ns-resize';
      else if (rl.v!==null && Math.abs(x-rl.v*canvas.width)<12)  canvas.style.cursor='ew-resize';
      else canvas.style.cursor='';

      if (draggingAxisRef.current) {
        if (draggingAxisRef.current==='h')
          setRefLines(r => ({ ...r, h: Math.max(0.01,Math.min(0.99, y/canvas.height)) }));
        else
          setRefLines(r => ({ ...r, v: Math.max(0.01,Math.min(0.99, x/canvas.width)) }));
      }
    }

    function onMouseDown(e) {
      if (placingIdxRef.current !== null) { e.preventDefault(); updateLoupe(e.clientX, e.clientY); return; }
      if (!canvas.width) return;
      const { x, y } = getCanvasPos(e);
      const rl = refLinesRef.current;
      if (rl.h!==null && Math.abs(y-rl.h*canvas.height)<12) { draggingAxisRef.current='h'; canvas.style.cursor='ns-resize'; e.preventDefault(); return; }
      if (rl.v!==null && Math.abs(x-rl.v*canvas.width)<12)  { draggingAxisRef.current='v'; canvas.style.cursor='ew-resize'; e.preventDefault(); return; }
    }

    function onMouseUp(e) {
      if (placingIdxRef.current !== null) { recordPlacement(e.clientX, e.clientY); return; }
      draggingAxisRef.current = null;
      canvas.style.cursor = '';
    }

    function onMouseLeave() {
      if (loupeRef.current) loupeRef.current.style.display = 'none';
      draggingAxisRef.current = null;
    }

    function onMouseEnter() {
      if (placingIdxRef.current !== null && loupeRef.current)
        loupeRef.current.style.display = 'block';
    }

    // capture-phase mousemove so drag works even during placement
    canvas.addEventListener('mousemove',  onMouseMove, true);
    canvas.addEventListener('mousedown',  onMouseDown);
    canvas.addEventListener('mouseup',    onMouseUp);
    canvas.addEventListener('mouseleave', onMouseLeave);
    canvas.addEventListener('mouseenter', onMouseEnter);
    return () => {
      canvas.removeEventListener('mousemove',  onMouseMove, true);
      canvas.removeEventListener('mousedown',  onMouseDown);
      canvas.removeEventListener('mouseup',    onMouseUp);
      canvas.removeEventListener('mouseleave', onMouseLeave);
      canvas.removeEventListener('mouseenter', onMouseEnter);
    };
  }, [updateLoupe, recordPlacement]);

  // Escape key → cancel placing
  useEffect(() => {
    const onKey = e => { if (e.key==='Escape') cancelPlacing(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [cancelPlacing]);

  // ── Clear ─────────────────────────────────────────────────────────────────
  const handleClear = useCallback(() => {
    const canvas = canvasRef.current;
    const img    = sourceImgRef.current;
    if (canvas) { canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height); canvas.width=0; canvas.height=0; }
    if (img) img.src = '';
    lastLandmarksRef.current = null;
    setManualLandmarks({});
    cancelPlacing();
    setRefLines({ h:null, v:null });
    setImageReady(false);
    setBadges({}); setMetricsData([]); setPendingMetrics([]); setInsightsData([]);
    setStatus('ready','Model ready · drop an image');
  }, [cancelPlacing, setStatus]);

  // ── Node list (JSX equivalent of buildNodeList + addNodeRow) ──────────────
  function NodeRow({ idx, label, jointId, isMerged, allIdxs }) {
    const isActive  = jointId ? activeJoints.has(jointId) : false;
    const isComp    = jointId ? compJoints.has(jointId)   : false;
    const isVisible = jointId ? visibleJoints.has(jointId): false;
    const isPlacing = placingState.active && placingIdxRef.current===idx;
    const isPlaced  = allIdxs.some(i => manualLandmarks[i]);
    const badge     = badges[idx] || {};

    function toggleJoint(e) {
      e.stopPropagation();
      if (!jointId) return;
      setActiveJoints(prev => { const n=new Set(prev); n.has(jointId)?n.delete(jointId):n.add(jointId); return n; });
    }

    function toggleComp(e) {
      e.stopPropagation();
      if (!jointId) return;
      setCompJoints(prev => { const n=new Set(prev); n.has(jointId)?n.delete(jointId):n.add(jointId); return n; });
    }

    function toggleEye(e) {
      e.stopPropagation();
      if (!jointId) return;
      setVisibleJoints(prev => { const n=new Set(prev); n.has(jointId)?n.delete(jointId):n.add(jointId); return n; });
    }

    return (
      <div className={`pa-node-row${isActive?' active':''}`} data-lm-idx={idx} data-joint-id={jointId||''}>
        <div className="pa-node-toggle" onClick={toggleJoint}>
          <div className="pa-node-toggle-check" />
        </div>
        <span className="pa-node-label" onClick={toggleJoint}>{label}</span>
        {isMerged && <span className="pa-node-merged-tag">L · R</span>}
        <span className="pa-node-conf" style={{ color: badge.confColor }}>{badge.conf||''}</span>
        <span className="pa-node-angle" style={{ color: badge.angleColor }}>{badge.angle||''}</span>
        <button className={`pa-node-eye-btn${isVisible?' visible':''}`} title="Show/hide angle on skeleton"
                onClick={toggleEye}>👁</button>
        <button className={`pa-node-comp-btn${isComp?' active':''}`}
                title="Toggle reflex angle (360°−θ)" onClick={toggleComp}>360°</button>
        <button className={`pa-node-place-btn${isPlacing?' placing':isPlaced?' placed':''}`}
                title="Drag on image to reposition"
                onMouseDown={e => { e.preventDefault(); e.stopPropagation(); startPlacing(idx, allIdxs); }}>✎</button>
      </div>
    );
  }

  function buildPoseNodeList() {
    const pose = currentPoseKey ? POSE_LIBRARY[currentPoseKey] : null;
    if (!pose) {
      const groups = [
        { label:'Upper Body', idxs:[11,12,13,14,15,16,19,20] },
        { label:'Lower Body', idxs:[23,24,25,26,27,28,29,30,31,32] },
      ];
      return groups.map(g => {
        const collapsed = !!groupCollapsed[g.label];
        return (
          <React.Fragment key={g.label}>
            <div className={`pa-node-group-header${collapsed?' collapsed':''}`}
                 onClick={() => setGroupCollapsed(prev => ({ ...prev, [g.label]: !prev[g.label] }))}>
              <span className="pa-node-group-chevron">▾</span>
              <span className="pa-node-group-title">{g.label}</span>
            </div>
            <div className={`pa-node-group-body${collapsed?' collapsed':''}`}
                 style={{ maxHeight: collapsed ? 0 : g.idxs.length*34+'px' }}>
              {g.idxs.filter(i => LM[i]).map(i => (
                <NodeRow key={i} idx={i} label={LM[i]}
                         jointId={getJointIdForLm(i)} isMerged={false} allIdxs={[i]} />
              ))}
            </div>
          </React.Fragment>
        );
      });
    }

    const resolvedMerges = resolveMergedNodes(pose.mergedNodes);
    return JOINT_DEFS.filter(jd => activeJoints.has(jd.id)).map(jd => {
      if (jd.pairs.length < 2) {
        const p = jd.pairs[0];
        return <NodeRow key={jd.id} idx={p.idxs[1]} label={p.name}
                        jointId={jd.id} isMerged={false} allIdxs={[p.idxs[1]]} />;
      }
      const lVtx = jd.pairs[0].idxs[1], rVtx = jd.pairs[1].idxs[1];
      const isMerged = resolvedMerges.some(([a,b]) =>
        (a===lVtx&&b===rVtx)||(a===rVtx&&b===lVtx)
      );
      if (isMerged) {
        const capLabel = jd.id.charAt(0).toUpperCase()+jd.id.slice(1);
        return <NodeRow key={jd.id} idx={lVtx} label={capLabel}
                        jointId={jd.id} isMerged={true} allIdxs={[lVtx,rVtx]} />;
      }
      return jd.pairs.map(p => (
        <NodeRow key={p.name} idx={p.idxs[1]} label={p.name}
                 jointId={jd.id} isMerged={false} allIdxs={[p.idxs[1]]} />
      ));
    });
  }

  // ── Render ────────────────────────────────────────────────────────────────
  const pose = currentPoseKey ? POSE_LIBRARY[currentPoseKey] : null;

  return (
    <>
      {/* Hidden source image — MediaPipe reads from this */}
      <img ref={sourceImgRef} alt="" style={{ display:'none' }} />

      {/* Zoom loupe — fixed overlay, positioned by JS */}
      <div ref={loupeRef} className="pa-loupe">
        <canvas ref={loupeCanvasRef} width={LOUPE_SIZE} height={LOUPE_SIZE} />
        <div className="pa-loupe-cross" />
      </div>

      <div className="pa-container">
        <header className="pa-header">
          <div className="pa-logo-mark">
            <svg viewBox="0 0 24 24" fill="none" stroke="#00ffc2" strokeWidth="2">
              <circle cx="12" cy="5" r="2"/>
              <path d="M12 7v6M9 10l3 3 3-3M8 16l4 4 4-4"/>
              <circle cx="8" cy="16" r="1.5" fill="#00ffc2" stroke="none"/>
              <circle cx="16" cy="16" r="1.5" fill="#00ffc2" stroke="none"/>
            </svg>
          </div>
          <div><h1 className="pa-h1">Mobility<span>AI</span></h1></div>
          <div className="pa-badge">Pose Engine v2</div>
        </header>

        <main className="pa-main">
          {/* ── Left column: canvas ── */}
          <div>
            <div className={`pa-canvas-panel${placingState.active?' placing-mode':''}`}>
              <div className={`pa-edit-banner${placingState.active?' visible':''}`}>
                ✎ DRAG TO PLACE: <span>{placingState.label}</span>
              </div>

              <div className={`pa-drop-zone${imageReady?' hidden':''}${dropOver?' drag-over':''}`}
                   onClick={() => fileInputRef.current?.click()}
                   onDragOver={e => { e.preventDefault(); setDropOver(true); }}
                   onDragLeave={() => setDropOver(false)}
                   onDrop={e => { e.preventDefault(); setDropOver(false); if(e.dataTransfer.files[0]) processImage(e.dataTransfer.files[0]); }}>
                <div className="pa-drop-icon">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                    <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/>
                    <polyline points="17,8 12,3 7,8"/><line x1="12" y1="3" x2="12" y2="15"/>
                  </svg>
                </div>
                <p><strong>Drop an image here</strong><br/>or click to browse<br/><span style={{fontSize:10}}>JPG · PNG · WEBP</span></p>
              </div>

              <div className={`pa-loading${loading.active?' active':''}`}>
                <div className="pa-spinner" />
                <p>{loading.text}</p>
              </div>

              <canvas ref={canvasRef} className="pa-canvas" />
            </div>

            <input ref={fileInputRef} type="file" accept="image/*" style={{display:'none'}}
                   onChange={e => { if(e.target.files[0]) processImage(e.target.files[0]); e.target.value=''; }} />

            <div className={`pa-status-bar${status.type?' '+status.type:''}`}>
              <span className="dot" />{status.msg}
            </div>
          </div>

          {/* ── Right column: side panel ── */}
          <div className="pa-side-panel">

            {/* Setup card */}
            <div className="pa-card">
              <div className="pa-card-title">Setup</div>
              <div style={{display:'flex',gap:8,marginBottom:16}}>
                <button className="pa-btn" style={{flex:1}} onClick={() => fileInputRef.current?.click()}>↑ Upload</button>
                <button className="pa-btn pa-btn-ghost" style={{flex:1}} onClick={handleClear}>Clear</button>
              </div>

              <div style={{fontSize:9,letterSpacing:'.12em',textTransform:'uppercase',color:'var(--muted)',marginBottom:8}}>Pose</div>
              <div style={{display:'flex',flexWrap:'wrap',gap:5,marginBottom:14}}>
                <button className={`pa-preset-chip${!currentPoseKey?' active':''}`}
                        onClick={() => activatePose(null)}>Free</button>
                {Object.entries(POSE_LIBRARY).map(([key, p]) => (
                  <button key={key} className={`pa-preset-chip${currentPoseKey===key?' active':''}`}
                          onClick={() => activatePose(key)}>{p.label}</button>
                ))}
              </div>

              {pose && (
                <div style={{marginBottom:12,padding:10,background:'rgba(0,255,194,.04)',border:'1px solid rgba(0,255,194,.12)',borderRadius:4}}>
                  <div style={{display:'flex',alignItems:'center',gap:6,marginBottom:6}}>
                    <div style={{fontSize:9,letterSpacing:'.12em',textTransform:'uppercase',padding:'2px 7px',borderRadius:2,border:'1px solid var(--accent3)',color:'var(--accent3)'}}>
                      {pose.view}
                    </div>
                  </div>
                  <div style={{fontSize:10,color:'var(--muted)',lineHeight:1.6}}>{pose.description}</div>
                </div>
              )}

              <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:6}}>
                <div style={{fontSize:9,letterSpacing:'.12em',textTransform:'uppercase',color:'var(--muted)'}}>Nodes</div>
                <div style={{display:'flex',gap:5}}>
                  <button className={`pa-refline-btn${refLines.h!==null?' active':''}`}
                          onClick={() => setRefLines(r => ({ ...r, h: r.h!==null?null:0.5 }))}>— H</button>
                  <button className={`pa-refline-btn${refLines.v!==null?' active':''}`}
                          onClick={() => setRefLines(r => ({ ...r, v: r.v!==null?null:0.5 }))}>| V</button>
                </div>
              </div>

              <div className="pa-node-list">
                {buildPoseNodeList()}
              </div>
            </div>

            {/* Calibration card */}
            <div className="pa-card">
              <div className="pa-card-title">Calibration</div>
              <div style={{fontSize:10,color:'var(--muted)',lineHeight:1.6}}>Enter a known body measurement to enable distance metrics.</div>
              <div className="pa-calib-row">
                <label className="pa-calib-label" htmlFor="pa-calib-height">Height</label>
                <input id="pa-calib-height" className="pa-calib-input" type="number"
                       min="50" max="250" placeholder="e.g. 175" step="1"
                       onChange={e => {
                         const v = parseFloat(e.target.value);
                         setCalibH(isFinite(v) && v>0 ? v : null);
                       }} />
                <span style={{fontSize:9,color:'var(--muted)',whiteSpace:'nowrap'}}>cm</span>
              </div>
            </div>

            {/* Metrics card */}
            {(metricsData.length > 0 || pendingMetrics.length > 0) && (
              <div className="pa-card">
                <div className="pa-card-title">{pose?.label ? pose.label+' — Metrics' : 'Metrics'}</div>
                {metricsData.length===0 && (
                  <div className="pa-empty-state">No landmarks detected yet</div>
                )}
                {metricsData.map((r, i) => (
                  <div key={i} className="pa-metric-block">
                    <div className="pa-metric-name">
                      <span>{r.label}</span>
                      <span style={{fontSize:9,color:r.color,letterSpacing:'.08em',textTransform:'uppercase'}}>{r.status}</span>
                    </div>
                    <div className={`pa-metric-value ${r.status}`}>{r.display}</div>
                    <div className="pa-metric-target">{r.targetStr}</div>
                    <div className="pa-metric-bar-track">
                      <div className="pa-metric-bar-fill" style={{width:r.barPct+'%',background:r.color}} />
                    </div>
                    <div style={{fontSize:9,color:'var(--muted)',marginTop:5,lineHeight:1.5}}>{r.desc}</div>
                  </div>
                ))}
                {pendingMetrics.map((m, i) => (
                  <div key={'p'+i} className="pa-metric-block">
                    <div className="pa-metric-name">
                      <span>{m.name}</span>
                      <span style={{fontSize:9,color:'var(--muted)',letterSpacing:'.08em',textTransform:'uppercase'}}>needs calib</span>
                    </div>
                    <div style={{fontSize:10,color:'var(--muted)',marginTop:4,lineHeight:1.5}}>Enter your height in the Calibration card to enable this metric.</div>
                    <div style={{fontSize:9,color:'var(--muted)',marginTop:4,lineHeight:1.5}}>{m.desc}</div>
                  </div>
                ))}
              </div>
            )}

            {/* Insights card (free mode only) */}
            {!currentPoseKey && imageReady && (
              <div className="pa-card">
                <div className="pa-card-title">Insights</div>
                {insightsData.length === 0
                  ? <div className="pa-empty-state">No joints detected</div>
                  : insightsData.map((ins, i) => (
                    <div key={i} className="pa-insight-item">
                      <div className={`pa-insight-dot dot-${ins.l}`} />
                      <div className="pa-insight-text" dangerouslySetInnerHTML={{ __html: ins.t }} />
                    </div>
                  ))
                }
              </div>
            )}

          </div>
        </main>
      </div>
    </>
  );
}
