// =====================================================================
// Helpers
// =====================================================================
const $ = (id) => document.getElementById(id);

function escapeXml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// =====================================================================
// Mermaid → Draw.io (mxGraph XML) converter
// =====================================================================
function convertToDrawio(mermaidCode) {
  const lines = mermaidCode.split('\n');
  const nodes = [];
  const edges = [];

  const nodeDefRegex = /([a-zA-Z0-9_-]+)\s*(?:\["([^"]*)"\]|\[([^\]]*)\]|\{\("([^"]*)"\)\}|\{\(([^)]*)\)\}|\{\{"([^"]*)"\}\}|\{\{([^}]+)\}\}|\("([^"]*)"\)|\(([^)]*)\)|\{"([^"]*)"\}|\{([^}]+)\})/g;

  function getShapeStyle(matchText) {
    if (matchText.includes('{{') && matchText.includes('}}'))
      return 'shape=hexagon;perimeter=hexagonPerimeter2;whiteSpace=wrap;html=1;fixedSize=1;fillColor=#ECECFF;strokeColor=#9370DB;strokeWidth=1.5;fontFamily=Helvetica;fontSize=12;';
    if (matchText.includes('{') && matchText.includes('}'))
      return 'rhombus;whiteSpace=wrap;html=1;fillColor=#ECECFF;strokeColor=#9370DB;strokeWidth=1.5;fontFamily=Helvetica;fontSize=12;';
    if (matchText.includes('([') && matchText.includes('])'))
      return 'ellipse;whiteSpace=wrap;html=1;fillColor=#ECECFF;strokeColor=#9370DB;strokeWidth=1.5;arcSize=50;fontFamily=Helvetica;fontSize=12;';
    if (matchText.includes('(') && matchText.includes(')'))
      return 'ellipse;whiteSpace=wrap;html=1;fillColor=#ECECFF;strokeColor=#9370DB;strokeWidth=1.5;fontFamily=Helvetica;fontSize=12;';
    if (matchText.includes('[[') && matchText.includes(']]'))
      return 'shape=process;whiteSpace=wrap;html=1;backgroundOutline=1;fillColor=#ECECFF;strokeColor=#9370DB;strokeWidth=1.5;fontFamily=Helvetica;fontSize=12;';
    return 'rounded=1;whiteSpace=wrap;html=1;fillColor=#ECECFF;strokeColor=#9370DB;strokeWidth=1.5;fontFamily=Helvetica;fontSize=12;';
  }

  const parsedNodeIds = new Set();

  for (let line of lines) {
    line = line.trim();
    if (!line || line.startsWith('flowchart') || line.startsWith('graph') || line.startsWith('%%')) continue;

    let match;
    nodeDefRegex.lastIndex = 0;
    while ((match = nodeDefRegex.exec(line)) !== null) {
      const id = match[1];
      let label = '';
      for (let i = 2; i < match.length; i++) {
        if (match[i] !== undefined) { label = match[i]; break; }
      }
      const style = getShapeStyle(match[0]);
      if (!parsedNodeIds.has(id)) {
        nodes.push({ id, label: label || id, style });
        parsedNodeIds.add(id);
      }
    }

    nodeDefRegex.lastIndex = 0;
    let cleanLine = line.replace(nodeDefRegex, '$1');

    const edgeRegex = /([a-zA-Z0-9_-]+)\s*(?:(?:-->\s*\|([^|]+)\|)|(?:--\s*([^-]+)\s*-->)|(?:-->)|(?:==+>)|(?:==\s*([^=]+)\s*==+>)|(?:-\.-+>)|(?:-\.\s*([^.]+)\s*\.-+>)|(?:---+))\s*([a-zA-Z0-9_-]+)/g;
    let edgeMatch;
    const defaultStyle = 'rounded=1;whiteSpace=wrap;html=1;fillColor=#ECECFF;strokeColor=#9370DB;strokeWidth=1.5;fontFamily=Helvetica;fontSize=12;';

    while ((edgeMatch = edgeRegex.exec(cleanLine)) !== null) {
      const source = edgeMatch[1];
      const targetId = edgeMatch[6];
      const label = edgeMatch[2] || edgeMatch[3] || edgeMatch[4] || edgeMatch[5] || '';
      if (source && targetId) {
        edges.push({ source, target: targetId, label });
        if (!parsedNodeIds.has(source)) { nodes.push({ id: source, label: source, style: defaultStyle }); parsedNodeIds.add(source); }
        if (!parsedNodeIds.has(targetId)) { nodes.push({ id: targetId, label: targetId, style: defaultStyle }); parsedNodeIds.add(targetId); }
      }
    }
  }

  // ── Layout constants ──────────────────────────────────────────────
  const NODE_W  = 160;   // node width in px
  const NODE_H  = 60;    // node height in px
  const ROW_H   = 115;   // vertical distance between ranks in same column
  const COL_W   = 320;   // horizontal distance between columns
  const C_GAP   = 120;   // gap between separate components

  // ── Build adjacency lists (directed + undirected) ─────────────────
  const adj = {}, revAdj = {}, adjU = {};
  nodes.forEach(n => { adj[n.id] = []; revAdj[n.id] = []; adjU[n.id] = []; });
  edges.forEach(e => {
    if (adj[e.source] !== undefined && adj[e.target] !== undefined) {
      adj[e.source].push(e.target);
      revAdj[e.target].push(e.source);
      adjU[e.source].push(e.target);
      adjU[e.target].push(e.source);
    }
  });

  // ── Step 1: Find connected components (undirected BFS) ────────────
  const compSeen = new Set();
  const components = [];
  for (const node of nodes) {
    if (compSeen.has(node.id)) continue;
    const comp = [];
    const q = [node.id];
    compSeen.add(node.id);
    while (q.length) {
      const u = q.shift(); comp.push(u);
      for (const v of (adjU[u] || [])) {
        if (!compSeen.has(v)) { compSeen.add(v); q.push(v); }
      }
    }
    components.push(comp);
  }

  // ── Step 2: Compact Multi-Column Layout ───────────────────────────
  const finalPos = {};
  let cursorX = 60;

  for (const compIds of components) {
    const compSet = new Set(compIds);

    const compRoots = compIds.filter(id =>
      !(revAdj[id] || []).some(p => compSet.has(p))
    );
    const startIds = compRoots.length ? compRoots : [compIds[0]];

    const rank = {};
    startIds.forEach(r => { rank[r] = 0; });
    const rq = [...startIds], rseen = new Set(startIds);
    while (rq.length) {
      const u = rq.shift();
      for (const v of (adj[u] || [])) {
        if (!compSet.has(v)) continue;
        rank[v] = Math.max(rank[v] ?? 0, (rank[u] ?? 0) + 1);
        if (!rseen.has(v)) { rseen.add(v); rq.push(v); }
      }
    }
    compIds.forEach(id => { if (rank[id] == null) rank[id] = 0; });

    const byRank = {};
    compIds.forEach(id => {
      const r = rank[id];
      (byRank[r] = byRank[r] || []).push(id);
    });
    const maxRank = Math.max(...Object.keys(byRank).map(Number));

    // Determine max ranks per column to wrap cleanly (e.g. 5-7 ranks per column)
    let maxPerCol = 6;
    if (maxRank <= 5) {
      maxPerCol = 6;
    } else if (maxRank <= 12) {
      maxPerCol = Math.ceil((maxRank + 1) / 2);
    } else {
      maxPerCol = Math.ceil((maxRank + 1) / 3);
    }
    maxPerCol = Math.max(4, maxPerCol);

    const lpos = {};

    for (let r = 0; r <= maxRank; r++) {
      const here = byRank[r] || [];
      if (!here.length) continue;

      const col = Math.floor(r / maxPerCol);
      const rowInCol = r % maxPerCol;

      const baseX = col * COL_W;
      const baseY = rowInCol * ROW_H;

      if (here.length === 1) {
        lpos[here[0]] = { x: baseX, y: baseY, col, row: rowInCol };
      } else {
        lpos[here[0]] = { x: baseX, y: baseY, col, row: rowInCol };
        for (let i = 1; i < here.length; i++) {
          lpos[here[i]] = { x: baseX + i * 180, y: baseY, col, row: rowInCol };
        }
      }
    }

    const xArr = Object.values(lpos).map(p => p.x);
    const minX = Math.min(...xArr), maxX = Math.max(...xArr);
    const compWidth = maxX - minX + NODE_W;

    const offsetX = cursorX - minX;
    compIds.forEach(id => {
      finalPos[id] = {
        x: Math.round(lpos[id].x + offsetX),
        y: Math.round(lpos[id].y + 60),
        col: lpos[id].col,
        row: lpos[id].row
      };
    });

    cursorX += compWidth + C_GAP;
  }

  nodes.forEach(node => {
    const p = finalPos[node.id];
    node.x = p ? p.x : 60;
    node.y = p ? p.y : 60;
  });

  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  xml += '<mxfile host="app.diagrams.net" version="24.0.0">\n';
  xml += '  <diagram id="page-1" name="Page 1">\n';
  xml += '    <mxGraphModel dx="1422" dy="762" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="827" math="0" shadow="0">\n';
  xml += '      <root>\n';
  xml += '        <mxCell id="0" />\n';
  xml += '        <mxCell id="1" parent="0" />\n';

  nodes.forEach(node => {
    xml += `        <mxCell id="${node.id}" value="${escapeXml(node.label)}" style="${node.style}" vertex="1" parent="1">\n`;
    xml += `          <mxGeometry x="${node.x}" y="${node.y}" width="${NODE_W}" height="${NODE_H}" as="geometry" />\n`;
    xml += `        </mxCell>\n`;
  });

  edges.forEach((edge, index) => {
    const sp = finalPos[edge.source];
    const tp = finalPos[edge.target];

    let edgeStyle;
    if (sp && tp) {
      const dx = (tp.x + NODE_W / 2) - (sp.x + NODE_W / 2);
      const dy = (tp.y + NODE_H / 2) - (sp.y + NODE_H / 2);

      if (sp.col !== undefined && tp.col !== undefined && tp.col > sp.col) {
        // ── Column-wrap edge (from bottom of column C to top of column C+1) ──────
        edgeStyle = [
          'edgeStyle=orthogonalEdgeStyle',
          'rounded=1',
          'orthogonalLoop=1',
          'jettySize=auto',
          'html=1',
          'strokeWidth=1.5',
          'strokeColor=#555555',
          'exitX=0.5;exitY=0;exitDx=0;exitDy=0',
          'entryX=0.5;entryY=0;entryDx=0;entryDy=0',
        ].join(';') + ';';
      } else if (dy > 20 && Math.abs(dx) < 100) {
        // ── Standard downward edge in same column ──────────────────────────────
        edgeStyle = [
          'edgeStyle=orthogonalEdgeStyle',
          'rounded=1',
          'orthogonalLoop=1',
          'jettySize=auto',
          'html=1',
          'strokeWidth=1.5',
          'strokeColor=#555555',
          'exitX=0.5;exitY=1;exitDx=0;exitDy=0',
          'entryX=0.5;entryY=0;entryDx=0;entryDy=0',
        ].join(';') + ';';
      } else if (dx > 50) {
        // ── Branch node to side ────────────────────────────────────────────────
        edgeStyle = [
          'edgeStyle=orthogonalEdgeStyle',
          'rounded=1',
          'orthogonalLoop=1',
          'jettySize=auto',
          'html=1',
          'strokeWidth=1.5',
          'strokeColor=#555555',
          'exitX=1;exitY=0.5;exitDx=0;exitDy=0',
          'entryX=0;entryY=0.5;entryDx=0;entryDy=0',
        ].join(';') + ';';
      } else if (dy < -20) {
        // ── Loop back / retry edge ─────────────────────────────────────────────
        const exitSide  = dx >= 0 ? 'exitX=1;exitY=0.5;exitDx=0;exitDy=0'  : 'exitX=0;exitY=0.5;exitDx=0;exitDy=0';
        const entrySide = dx >= 0 ? 'entryX=1;entryY=0.5;exitDx=0;exitDy=0' : 'entryX=0;entryY=0.5;exitDx=0;exitDy=0';
        edgeStyle = [
          'edgeStyle=orthogonalEdgeStyle',
          'rounded=1',
          'curved=1',
          'orthogonalLoop=1',
          'jettySize=auto',
          'html=1',
          'strokeWidth=1.5',
          'strokeColor=#555555',
          exitSide,
          entrySide,
        ].join(';') + ';';
      } else {
        // ── Fallback orthogonal edge ───────────────────────────────────────────
        const exitSide  = dx >= 0 ? 'exitX=1;exitY=0.5;exitDx=0;exitDy=0'  : 'exitX=0;exitY=0.5;exitDx=0;exitDy=0';
        const entrySide = dx >= 0 ? 'entryX=0;entryY=0.5;exitDx=0;exitDy=0' : 'entryX=1;entryY=0.5;exitDx=0;exitDy=0';
        edgeStyle = [
          'edgeStyle=orthogonalEdgeStyle',
          'rounded=1',
          'orthogonalLoop=1',
          'jettySize=auto',
          'html=1',
          'strokeWidth=1.5',
          'strokeColor=#555555',
          exitSide,
          entrySide,
        ].join(';') + ';';
      }
    } else {
      edgeStyle = 'edgeStyle=orthogonalEdgeStyle;rounded=1;orthogonalLoop=1;jettySize=auto;html=1;strokeWidth=1.5;strokeColor=#555555;';
    }

    xml += `        <mxCell id="edge-${index}" value="${escapeXml(edge.label)}" style="${edgeStyle}" edge="1" parent="1" source="${edge.source}" target="${edge.target}">\n`;
    xml += `          <mxGeometry relative="1" as="geometry" />\n`;
    xml += `        </mxCell>\n`;
  });

  xml += '      </root>\n    </mxGraphModel>\n  </diagram>\n</mxfile>';
  return xml;
}

// =====================================================================
// App State
// =====================================================================
let selectedFile = null;
let zoomScale = 1;
let panOffset = { x: 0, y: 0 };
let isDragging = false;
let dragStart = { x: 0, y: 0 };

// =====================================================================
// View switching
// =====================================================================
function showView(view) {
  ['upload', 'loading', 'result', 'error'].forEach(v => {
    const el = $(`view-${v}`);
    if (el) el.classList.add('hidden');
  });
  const heroTitle = $('hero-title');
  if (heroTitle) {
    heroTitle.style.display = (view === 'upload') ? '' : 'none';
  }
  const target = $(`view-${view}`);
  if (target) {
    target.classList.remove('hidden');
    // re-trigger animation
    target.classList.remove('view-section');
    void target.offsetWidth;
    target.classList.add('view-section');
  }
}

// =====================================================================
// Step indicator
// =====================================================================
function setStep(step) {
  for (let i = 1; i <= 3; i++) {
    const el = $(`step-${i}`);
    if (!el) continue;
    el.classList.remove('step-active', 'step-done', 'step-pending');
    const badge = el.querySelector('.step-badge');
    if (i < step) {
      el.classList.add('step-done');
      badge.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>`;
    } else if (i === step) {
      el.classList.add('step-active');
      badge.textContent = i;
    } else {
      el.classList.add('step-pending');
      badge.textContent = i;
    }
  }
}

// =====================================================================
// File selection
// =====================================================================
function selectFile(file) {
  if (!file) return;
  if (!file.name.endsWith('.docx')) {
    showError('Format file tidak didukung. Harap unggah file .docx');
    return;
  }
  selectedFile = file;
  $('file-name').textContent = file.name;
  $('file-info').classList.remove('hidden');
  const btn = $('btn-generate');
  btn.disabled = false;
  btn.className = 'w-full mt-6 py-3 px-6 text-white font-bold rounded-xl shadow-lg transition-all duration-200 text-center bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 shadow-orange-500/20 cursor-pointer';
}

function removeFile() {
  selectedFile = null;
  $('file-info').classList.add('hidden');
  $('file-input').value = '';
  const btn = $('btn-generate');
  btn.disabled = true;
  btn.className = 'w-full mt-6 py-3 px-6 font-bold rounded-xl shadow-lg transition-all duration-200 text-center bg-slate-200 text-slate-400 cursor-not-allowed shadow-none';
}

// =====================================================================
// Generator for Compact Multi-Column SVG Diagram
// =====================================================================
function generateCompactSvg(mermaidCode) {
  const lines = mermaidCode.split('\n');
  const nodes = [];
  const nodeMap = {};
  const edges = [];

  const nodeDefRegex = /([a-zA-Z0-9_-]+)\s*(?:\["([^"]*)"\]|\[([^\]]*)\]|\{\("([^"]*)"\)\}|\{\(([^)]*)\)\}|\{\{"([^"]*)"\}\}|\{\{([^}]+)\}\}|\("([^"]*)"\)|\(([^)]*)\)|\{"([^"]*)"\}|\{([^}]+)\})/g;
  const edgeRegex = /([a-zA-Z0-9_-]+)\s*(?:(?:-->\s*\|([^|]+)\|)|(?:--\s*([^-]+)\s*-->)|(?:-->)|(?:==+>)|(?:==\s*([^=]+)\s*==+>)|(?:-\.-+>)|(?:-\.\s*([^.]+)\s*\.-+>)|(?:---+))\s*([a-zA-Z0-9_-]+)/g;

  for (let line of lines) {
    line = line.trim();
    if (!line || line.startsWith('flowchart') || line.startsWith('graph') || line.startsWith('%%')) continue;

    let match;
    nodeDefRegex.lastIndex = 0;
    while ((match = nodeDefRegex.exec(line)) !== null) {
      const id = match[1];
      let label = '';
      for (let i = 2; i < match.length; i++) {
        if (match[i] !== undefined) { label = match[i]; break; }
      }
      const rawMatch = match[0];
      let shape = 'rect';
      if (rawMatch.includes('{')) shape = 'rhombus';
      else if (rawMatch.includes('(')) shape = 'ellipse';

      if (!nodeMap[id]) {
        const nobj = { id, label: label || id, shape };
        nodes.push(nobj);
        nodeMap[id] = nobj;
      }
    }

    nodeDefRegex.lastIndex = 0;
    let cleanLine = line.replace(nodeDefRegex, '$1');

    let edgeMatch;
    while ((edgeMatch = edgeRegex.exec(cleanLine)) !== null) {
      const source = edgeMatch[1];
      const targetId = edgeMatch[6];
      const label = edgeMatch[2] || edgeMatch[3] || edgeMatch[4] || edgeMatch[5] || '';
      if (source && targetId) {
        edges.push({ source, target: targetId, label });
        if (!nodeMap[source]) {
          const nobj = { id: source, label: source, shape: 'rect' };
          nodes.push(nobj); nodeMap[source] = nobj;
        }
        if (!nodeMap[targetId]) {
          const nobj = { id: targetId, label: targetId, shape: 'rect' };
          nodes.push(nobj); nodeMap[targetId] = nobj;
        }
      }
    }
  }

  const adj = {}, revAdj = {};
  nodes.forEach(n => { adj[n.id] = []; revAdj[n.id] = []; });
  edges.forEach(e => {
    if (adj[e.source] && adj[e.target]) {
      adj[e.source].push(e.target);
      revAdj[e.target].push(e.source);
    }
  });

  const grid = {};
  const pos = {};
  const MAX_PER_COL = 6;

  function isFree(c, r) { return !grid[`${c},${r}`]; }
  function claim(nid, c, r) { grid[`${c},${r}`] = nid; pos[nid] = { col: c, row: r }; }

  const roots = nodes.filter(n => !revAdj[n.id].length).map(n => n.id);
  const startIds = roots.length ? roots : [nodes[0]?.id].filter(Boolean);

  const q = startIds.map(r => ({ curr: r, c: 0, r: 0 }));
  const visited = new Set();

  while (q.length) {
    const { curr, c, r } = q.shift();
    if (visited.has(curr)) continue;
    visited.add(curr);

    let targetC = c, targetR = r;
    while (!isFree(targetC, targetR)) {
      targetR++;
      if (targetR >= MAX_PER_COL * 3) {
        targetC++;
        targetR = 0;
      }
    }

    claim(curr, targetC, targetR);

    const outs = adj[curr] || [];
    if (outs.length === 1) {
      const nxt = outs[0];
      if (targetR + 1 < MAX_PER_COL) {
        q.push({ curr: nxt, c: targetC, r: targetR + 1 });
      } else {
        q.push({ curr: nxt, c: targetC + 1, r: 0 });
      }
    } else if (outs.length > 1) {
      q.push({ curr: outs[0], c: targetC, r: targetR + 1 });
      for (let idx = 1; idx < outs.length; idx++) {
        q.push({ curr: outs[idx], c: targetC + idx, r: targetR });
      }
    }
  }

  nodes.forEach(n => {
    if (!pos[n.id]) {
      let c = 0, r = 0;
      while (!isFree(c, r)) {
        r++;
        if (r >= MAX_PER_COL) { c++; r = 0; }
      }
      claim(n.id, c, r);
    }
  });

  const COL_W = 280, ROW_H = 110, NODE_W = 160, NODE_H = 54;
  const finalPos = {};
  let maxC = 0, maxR = 0;

  Object.keys(pos).forEach(nid => {
    const p = pos[nid];
    finalPos[nid] = {
      x: p.col * COL_W + 60,
      y: p.row * ROW_H + 60,
      col: p.col,
      row: p.row
    };
    if (p.col > maxC) maxC = p.col;
    if (p.row > maxR) maxR = p.row;
  });

  const svgW = (maxC + 1) * COL_W + 100;
  const svgH = (maxR + 1) * ROW_H + 100;

  const svg = [];
  svg.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${svgH}" width="100%" height="100%" style="background-color: #ffffff; font-family: Helvetica, Arial, sans-serif;">`);
  svg.push(`<defs>
    <marker id="arrow-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 0 L 10 5 L 0 10 z" fill="#4A5568" />
    </marker>
    <filter id="shadow" x="-5%" y="-5%" width="110%" height="110%">
      <feDropShadow dx="2" dy="2" stdDeviation="3" flood-color="#000000" flood-opacity="0.08" />
    </filter>
  </defs>`);

  // Draw Edges
  edges.forEach(e => {
    const sp = finalPos[e.source];
    const tp = finalPos[e.target];
    if (!sp || !tp) return;

    const sx = sp.x + NODE_W / 2, sy = sp.y + NODE_H / 2;
    const tx = tp.x + NODE_W / 2, ty = tp.y + NODE_H / 2;

    let pathD, lx, ly;

    if (sp.col === tp.col && tp.row > sp.row) {
      pathD = `M ${sp.x + NODE_W / 2} ${sp.y + NODE_H} L ${tp.x + NODE_W / 2} ${tp.y - 6}`;
      lx = sp.x + NODE_W / 2; ly = (sp.y + NODE_H + tp.y) / 2;
    } else if (tp.col > sp.col) {
      if (tp.row === sp.row) {
        pathD = `M ${sp.x + NODE_W} ${sp.y + NODE_H / 2} L ${tp.x - 6} ${tp.y + NODE_H / 2}`;
        lx = (sp.x + NODE_W + tp.x) / 2; ly = sp.y + NODE_H / 2;
      } else {
        const midX = (sp.x + NODE_W + tp.x) / 2;
        pathD = `M ${sp.x + NODE_W} ${sp.y + NODE_H / 2} H ${midX} V ${tp.y - 12} H ${tp.x + NODE_W / 2} V ${tp.y - 6}`;
        lx = midX; ly = sp.y + NODE_H / 2;
      }
    } else if (sp.col > tp.col) {
      const midY = sp.y + NODE_H + 20;
      pathD = `M ${sp.x + NODE_W / 2} ${sp.y + NODE_H} V ${midY} H ${tp.x + NODE_W / 2} V ${tp.y - 6}`;
      lx = (sp.x + NODE_W / 2 + tp.x + NODE_W / 2) / 2; ly = midY;
    } else {
      pathD = `M ${sx} ${sy} L ${tx} ${ty}`;
      lx = (sx + tx) / 2; ly = (sy + ty) / 2;
    }

    svg.push(`<path d="${pathD}" fill="none" stroke="#4A5568" stroke-width="1.5" marker-end="url(#arrow-head)" />`);

    if (e.label) {
      const lbl = e.label.trim();
      const wBox = Math.max(28, lbl.length * 8);
      svg.push(`<rect x="${lx - wBox / 2}" y="${ly - 10}" width="${wBox}" height="18" fill="#ffffff" rx="4" opacity="0.95" stroke="#CBD5E0" stroke-width="0.5" />`);
      svg.push(`<text x="${lx}" y="${ly + 3}" text-anchor="middle" font-size="11" font-weight="bold" fill="#2D3748">${escapeXml(lbl)}</text>`);
    }
  });

  // Draw Nodes
  nodes.forEach(n => {
    const p = finalPos[n.id];
    if (!p) return;
    const x = p.x, y = p.y;
    const label = n.label;

    if (n.shape === 'rhombus') {
      const pts = `${x + NODE_W/2},${y} ${x + NODE_W},${y + NODE_H/2} ${x + NODE_W/2},${y + NODE_H} ${x},${y + NODE_H/2}`;
      svg.push(`<polygon points="${pts}" fill="#ECECFF" stroke="#9370DB" stroke-width="1.5" filter="url(#shadow)" />`);
    } else if (n.shape === 'ellipse') {
      svg.push(`<rect x="${x}" y="${y}" width="${NODE_W}" height="${NODE_H}" rx="27" ry="27" fill="#ECECFF" stroke="#9370DB" stroke-width="1.5" filter="url(#shadow)" />`);
    } else {
      svg.push(`<rect x="${x}" y="${y}" width="${NODE_W}" height="${NODE_H}" rx="8" ry="8" fill="#ECECFF" stroke="#9370DB" stroke-width="1.5" filter="url(#shadow)" />`);
    }

    const words = label.split(' ');
    const linesText = [];
    let curLine = '';
    words.forEach(w => {
      if ((curLine + ' ' + w).length <= 16) {
        curLine = (curLine + ' ' + w).trim();
      } else {
        linesText.push(curLine);
        curLine = w;
      }
    });
    if (curLine) linesText.push(curLine);

    const startY = y + NODE_H / 2 - (linesText.length - 1) * 7 + 4;
    linesText.forEach((lt, idx) => {
      svg.push(`<text x="${x + NODE_W/2}" y="${startY + idx * 14}" text-anchor="middle" font-size="12" font-weight="500" fill="#2D3748">${escapeXml(lt)}</text>`);
    });
  });

  svg.push('</svg>');
  return svg.join('\n');
}

// =====================================================================
// Error view
// =====================================================================
function showError(msg) {
  $('error-message').textContent = msg;
  showView('error');
}

// =====================================================================
// Generate / Upload
// =====================================================================
async function handleGenerate() {
  if (!selectedFile) return;
  showView('loading');
  setStep(1);

  try {
    const diagramType = $('select-diagram-type').value || 'flowchart';
    const formData = new FormData();
    formData.append('file', selectedFile);
    formData.append('diagramType', diagramType);

    const response = await fetch('/api/upload', { method: 'POST', body: formData });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.error || 'Gagal mengunggah dokumen.');
    }

    setStep(2);
    const data = await response.json();

    if (data.status !== 'success') {
      throw new Error(data.error || 'Penyusunan flowchart gagal di backend.');
    }

    setStep(3);

    // Build Draw.io and Compact SVG
    let drawioXml = '', drawioUrl = '#';
    let compactSvgText = '';
    const baseName = selectedFile.name.replace(/\.[^/.]+$/, '');
    const drawioFilename = `${baseName}.drawio`;

    if (data.mmdUrl) {
      const mmdRes = await fetch(data.mmdUrl);
      if (mmdRes.ok) {
        const mmdText = await mmdRes.text();
        const isFlowchart = /^(flowchart|graph)/i.test(mmdText.trim());

        if (isFlowchart) {
          drawioXml = convertToDrawio(mmdText);
          const blob = new Blob([drawioXml], { type: 'application/xml' });
          drawioUrl = URL.createObjectURL(blob);

          compactSvgText = generateCompactSvg(mmdText);
        } else {
          const svgRes = await fetch(data.svgUrl);
          if (svgRes.ok) compactSvgText = await svgRes.text();
        }
      }
    }

    if (!compactSvgText) {
      const svgRes = await fetch(data.svgUrl);
      if (svgRes.ok) compactSvgText = await svgRes.text();
    }

    // Build Editable SVG
    let editableSvgUrl = data.svgUrl;
    let svgFilename = `${baseName}.svg`;

    if (drawioXml && compactSvgText) {
      const escapedXml = escapeXml(drawioXml);
      const modified = compactSvgText.replace(/(<svg[^>]*)/i, `$1 content="${escapedXml}"`);
      const svgBlob = new Blob([modified], { type: 'image/svg+xml' });
      editableSvgUrl = URL.createObjectURL(svgBlob);
      svgFilename = `${baseName}.drawio.svg`;
    }

    // Populate result view with compact SVG
    $('svg-container').innerHTML = compactSvgText;
    const dlSvg = $('btn-dl-svg');
    dlSvg.href = editableSvgUrl;
    dlSvg.download = svgFilename;

    const dlPng = $('btn-dl-png');
    dlPng.href = data.pngUrl;
    dlPng.download = `${baseName}.png`;

    const dlDrawio = $('btn-dl-drawio');
    if (drawioUrl !== '#') {
      dlDrawio.href = drawioUrl;
      dlDrawio.download = drawioFilename;
      dlDrawio.classList.remove('hidden');
    } else {
      dlDrawio.classList.add('hidden');
    }

    // Reset pan/zoom
    zoomScale = 1;
    panOffset = { x: 0, y: 0 };
    applyTransform();

    showView('result');
  } catch (err) {
    console.error(err);
    showError(err.message || 'Terjadi kesalahan internal saat memproses berkas.');
  }
}

// =====================================================================
// Pan & Zoom
// =====================================================================
function applyTransform() {
  const pc = $('pan-container');
  if (pc) pc.style.transform = `translate(${panOffset.x}px, ${panOffset.y}px) scale(${zoomScale})`;
}

function zoomIn() { zoomScale = Math.min(zoomScale + 0.15, 3); applyTransform(); }
function zoomOut() { zoomScale = Math.max(zoomScale - 0.15, 0.4); applyTransform(); }
function zoomReset() { zoomScale = 1; panOffset = { x: 0, y: 0 }; applyTransform(); }

// =====================================================================
// Reset
// =====================================================================
function handleReset() {
  removeFile();
  $('svg-container').innerHTML = '';
  showView('upload');
}

let currentTab = 'file';

function switchTab(tab) {
  currentTab = tab;
  const fileBtn = $('tab-file-btn');
  const textBtn = $('tab-text-btn');
  const fileContent = $('tab-file-content');
  const textContent = $('tab-text-content');
  const btn = $('btn-generate');

  if (tab === 'file') {
    fileBtn.className = 'flex-1 py-3 px-4 font-bold text-sm text-orange-500 border-b-2 border-orange-500 flex items-center justify-center space-x-2 transition-colors';
    textBtn.className = 'flex-1 py-3 px-4 font-semibold text-sm text-slate-400 border-b-2 border-transparent hover:text-slate-600 flex items-center justify-center space-x-2 transition-colors';
    fileContent.classList.remove('hidden');
    textContent.classList.add('hidden');
    
    if (selectedFile) {
      btn.disabled = false;
      btn.className = 'w-full mt-6 py-3 px-6 text-white font-bold rounded-xl shadow-lg transition-all duration-200 text-center bg-orange-500 hover:bg-orange-600 shadow-orange-200 cursor-pointer';
    } else {
      btn.disabled = true;
      btn.className = 'w-full mt-6 py-3 px-6 font-bold rounded-xl shadow-lg transition-all duration-200 text-center bg-slate-200 text-slate-400 cursor-not-allowed shadow-none';
    }
  } else {
    textBtn.className = 'flex-1 py-3 px-4 font-bold text-sm text-orange-500 border-b-2 border-orange-500 flex items-center justify-center space-x-2 transition-colors';
    fileBtn.className = 'flex-1 py-3 px-4 font-semibold text-sm text-slate-400 border-b-2 border-transparent hover:text-slate-600 flex items-center justify-center space-x-2 transition-colors';
    textContent.classList.remove('hidden');
    fileContent.classList.add('hidden');

    const txt = $('raw-text-area').value.trim();
    if (txt) {
      btn.disabled = false;
      btn.className = 'w-full mt-6 py-3 px-6 text-white font-bold rounded-xl shadow-lg transition-all duration-200 text-center bg-orange-500 hover:bg-orange-600 shadow-orange-200 cursor-pointer';
    } else {
      btn.disabled = true;
      btn.className = 'w-full mt-6 py-3 px-6 font-bold rounded-xl shadow-lg transition-all duration-200 text-center bg-slate-200 text-slate-400 cursor-not-allowed shadow-none';
    }
  }
}

async function handleGenerateFromText() {
  const text = $('raw-text-area').value.trim();
  if (!text) return;

  showView('loading');
  setStep(1);

  try {
    const diagramType = $('select-diagram-type').value || 'flowchart';
    const response = await fetch('/api/generate-from-text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, diagramType })
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.error || 'Gagal menyusun flowchart dari teks.');
    }

    setStep(2);
    const data = await response.json();

    if (data.status !== 'success') {
      throw new Error(data.error || 'Penyusunan flowchart gagal di backend.');
    }

    setStep(3);

    let drawioXml = '', drawioUrl = '#';
    let compactSvgText = '';
    const baseName = `diagram_${diagramType}`;
    const drawioFilename = `${baseName}.drawio`;

    if (data.mmdUrl) {
      const mmdRes = await fetch(data.mmdUrl);
      if (mmdRes.ok) {
        const mmdText = await mmdRes.text();
        const isFlowchart = /^(flowchart|graph)/i.test(mmdText.trim());

        if (isFlowchart) {
          drawioXml = convertToDrawio(mmdText);
          const blob = new Blob([drawioXml], { type: 'application/xml' });
          drawioUrl = URL.createObjectURL(blob);

          compactSvgText = generateCompactSvg(mmdText);
        } else {
          const svgRes = await fetch(data.svgUrl);
          if (svgRes.ok) compactSvgText = await svgRes.text();
        }
      }
    }

    if (!compactSvgText) {
      const svgRes = await fetch(data.svgUrl);
      if (svgRes.ok) compactSvgText = await svgRes.text();
    }

    let editableSvgUrl = data.svgUrl;
    let svgFilename = `${baseName}.svg`;

    if (drawioXml && compactSvgText) {
      const escapedXml = escapeXml(drawioXml);
      const modified = compactSvgText.replace(/(<svg[^>]*)/i, `$1 content="${escapedXml}"`);
      const svgBlob = new Blob([modified], { type: 'image/svg+xml' });
      editableSvgUrl = URL.createObjectURL(svgBlob);
      svgFilename = `${baseName}.drawio.svg`;
    }

    $('svg-container').innerHTML = compactSvgText;
    const dlSvg = $('btn-dl-svg');
    dlSvg.href = editableSvgUrl;
    dlSvg.download = svgFilename;

    const dlPng = $('btn-dl-png');
    dlPng.href = data.pngUrl;
    dlPng.download = `${baseName}.png`;

    const dlDrawio = $('btn-dl-drawio');
    if (drawioUrl !== '#') {
      dlDrawio.href = drawioUrl;
      dlDrawio.download = drawioFilename;
      dlDrawio.classList.remove('hidden');
    } else {
      dlDrawio.classList.add('hidden');
    }

    zoomScale = 1;
    panOffset = { x: 0, y: 0 };
    applyTransform();

    showView('result');
  } catch (err) {
    console.error(err);
    showError(err.message || 'Terjadi kesalahan internal saat memproses teks.');
  }
}

// =====================================================================
// Event listeners
// =====================================================================
document.addEventListener('DOMContentLoaded', () => {
  showView('upload');

  // Tabs
  $('tab-file-btn').addEventListener('click', e => { e.preventDefault(); switchTab('file'); });
  $('tab-text-btn').addEventListener('click', e => { e.preventDefault(); switchTab('text'); });

  const rawTextArea = $('raw-text-area');
  if (rawTextArea) {
    rawTextArea.addEventListener('input', () => {
      if (currentTab === 'text') switchTab('text');
    });
  }

  // File input
  const fileInput = $('file-input');
  if (fileInput) {
    fileInput.addEventListener('click', e => e.stopPropagation());
    fileInput.addEventListener('change', e => {
      if (e.target.files && e.target.files.length > 0) selectFile(e.target.files[0]);
    });
  }

  // Remove file
  const removeBtn = $('btn-remove-file');
  if (removeBtn) {
    removeBtn.addEventListener('click', e => { e.stopPropagation(); removeFile(); });
  }

  // Generate
  const genBtn = $('btn-generate');
  if (genBtn) {
    genBtn.addEventListener('click', () => {
      if (currentTab === 'file') handleGenerate();
      else handleGenerateFromText();
    });
  }

  // Drag and drop
  const dropZone = $('drop-zone');
  if (dropZone) {
    dropZone.addEventListener('click', () => fileInput.click());
    dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('dragover-active'); });
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover-active'));
    dropZone.addEventListener('drop', e => {
      e.preventDefault();
      dropZone.classList.remove('dragover-active');
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) selectFile(e.dataTransfer.files[0]);
    });
  }

  // Zoom buttons
  if ($('btn-zoom-in')) $('btn-zoom-in').addEventListener('click', zoomIn);
  if ($('btn-zoom-out')) $('btn-zoom-out').addEventListener('click', zoomOut);
  if ($('btn-zoom-reset')) $('btn-zoom-reset').addEventListener('click', zoomReset);

  // Pan (mouse)
  const viewerBody = $('viewer-body');
  if (viewerBody) {
    viewerBody.addEventListener('mousedown', e => {
      if (e.button !== 0) return;
      isDragging = true;
      dragStart = { x: e.clientX - panOffset.x, y: e.clientY - panOffset.y };
      viewerBody.classList.add('cursor-grabbing');
    });
    viewerBody.addEventListener('mousemove', e => {
      if (!isDragging) return;
      panOffset = { x: e.clientX - dragStart.x, y: e.clientY - dragStart.y };
      applyTransform();
    });
    viewerBody.addEventListener('mouseup', () => { isDragging = false; viewerBody.classList.remove('cursor-grabbing'); });
    viewerBody.addEventListener('mouseleave', () => { isDragging = false; viewerBody.classList.remove('cursor-grabbing'); });

    // Scroll to zoom
    viewerBody.addEventListener('wheel', e => {
      e.preventDefault();
      if (e.deltaY < 0) zoomIn(); else zoomOut();
    }, { passive: false });
  }

  // Reset buttons
  if ($('btn-reset')) $('btn-reset').addEventListener('click', handleReset);
  if ($('btn-try-again')) $('btn-try-again').addEventListener('click', handleReset);
});
