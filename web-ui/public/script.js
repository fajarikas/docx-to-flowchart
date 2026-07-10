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
  const V_STEP  = 130;   // vertical distance between rank centres
  const H_STEP  = 230;   // min horizontal distance between node centres (same rank)
  const C_GAP   = 120;   // horizontal gap between separate components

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

  // ── Step 2: Lay out each component independently ──────────────────
  const finalPos = {};
  let cursorX = 60;

  for (const compIds of components) {
    const compSet = new Set(compIds);

    // Roots = nodes with no in-edges from within this component
    const compRoots = compIds.filter(id =>
      !(revAdj[id] || []).some(p => compSet.has(p))
    );
    const startIds = compRoots.length ? compRoots : [compIds[0]];

    // Assign ranks via BFS (longest-path to handle diamonds)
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

    // Group by rank
    const byRank = {};
    compIds.forEach(id => {
      const r = rank[id];
      (byRank[r] = byRank[r] || []).push(id);
    });
    const maxRank = Math.max(...Object.keys(byRank).map(Number));

    const lpos = {};

    // Rank 0: space evenly starting at x = 0
    (byRank[0] || []).forEach((id, i) => {
      lpos[id] = { x: i * H_STEP, y: 0 };
    });

    // Subsequent ranks: centre under parents, then resolve overlaps
    for (let r = 1; r <= maxRank; r++) {
      const here = byRank[r] || [];
      if (!here.length) continue;

      const avgParentX = id => {
        const ps = (revAdj[id] || []).filter(p => compSet.has(p) && lpos[p] != null);
        return ps.length ? ps.reduce((s, p) => s + lpos[p].x, 0) / ps.length : 0;
      };

      // Initial position = parent centroid
      here.forEach(id => { lpos[id] = { x: avgParentX(id), y: r * V_STEP }; });

      // Sort left-to-right by initial x, then push apart any overlap
      here.sort((a, b) => lpos[a].x - lpos[b].x);
      for (let i = 1; i < here.length; i++) {
        const minX = lpos[here[i - 1]].x + H_STEP;
        if (lpos[here[i]].x < minX) lpos[here[i]].x = minX;
      }

      // Re-centre the whole rank around its median parent position
      // (keeps branches visually above their parents)
      const idealCentre = here.reduce((s, id) => s + avgParentX(id), 0) / here.length;
      const actualCentre = (lpos[here[0]].x + lpos[here[here.length - 1]].x) / 2;
      const shift = idealCentre - actualCentre;
      if (Math.abs(shift) > 1) here.forEach(id => { lpos[id].x += shift; });
    }

    // Bounding box of this component
    const xArr = Object.values(lpos).map(p => p.x);
    const minX = Math.min(...xArr), maxX = Math.max(...xArr);
    const compWidth = maxX - minX + NODE_W;

    // Translate so component starts at cursorX
    const offsetX = cursorX - minX;
    compIds.forEach(id => {
      finalPos[id] = {
        x: Math.round(lpos[id].x + offsetX),
        y: Math.round(lpos[id].y + 60)   // 60 px top margin
      };
    });

    cursorX += compWidth + C_GAP;
  }

  // Apply positions to node objects
  const nodeWidth = NODE_W, nodeHeight = NODE_H;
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
    xml += `          <mxGeometry x="${node.x}" y="${node.y}" width="${nodeWidth}" height="${nodeHeight}" as="geometry" />\n`;
    xml += `        </mxCell>\n`;
  });

  edges.forEach((edge, index) => {
    const sp = finalPos[edge.source];
    const tp = finalPos[edge.target];

    let edgeStyle;
    if (sp && tp) {
      const dyCenter = (tp.y + NODE_H / 2) - (sp.y + NODE_H / 2);
      const dxCenter = (tp.x + NODE_W / 2) - (sp.x + NODE_W / 2);

      if (dyCenter > 20) {
        // ── Forward edge (going down) ──────────────────────────────
        // Exit bottom-centre → enter top-centre, clean orthogonal path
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
      } else if (dyCenter < -20) {
        // ── Back edge (loop going upward) ──────────────────────────
        // Exit from the side that avoids other nodes, then curve back up
        const exitSide  = dxCenter >= 0 ? 'exitX=1;exitY=0.5;exitDx=0;exitDy=0'  : 'exitX=0;exitY=0.5;exitDx=0;exitDy=0';
        const entrySide = dxCenter >= 0 ? 'entryX=1;entryY=0.5;entryDx=0;entryDy=0' : 'entryX=0;entryY=0.5;entryDx=0;entryDy=0';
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
        // ── Same-level edge (horizontal) ───────────────────────────
        const exitSide  = dxCenter >= 0 ? 'exitX=1;exitY=0.5;exitDx=0;exitDy=0'  : 'exitX=0;exitY=0.5;exitDx=0;exitDy=0';
        const entrySide = dxCenter >= 0 ? 'entryX=0;entryY=0.5;entryDx=0;entryDy=0' : 'entryX=1;entryY=0.5;entryDx=0;entryDy=0';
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
    const formData = new FormData();
    formData.append('file', selectedFile);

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

    // Fetch SVG
    const svgRes = await fetch(data.svgUrl);
    if (!svgRes.ok) throw new Error('Gagal mengunduh file SVG hasil rendering.');
    const svgText = await svgRes.text();

    // Build Draw.io
    let drawioXml = '', drawioUrl = '#';
    const baseName = selectedFile.name.replace(/\.[^/.]+$/, '');
    const drawioFilename = `${baseName}.drawio`;

    if (data.mmdUrl) {
      const mmdRes = await fetch(data.mmdUrl);
      if (mmdRes.ok) {
        const mmdText = await mmdRes.text();
        drawioXml = convertToDrawio(mmdText);
        const blob = new Blob([drawioXml], { type: 'application/xml' });
        drawioUrl = URL.createObjectURL(blob);
      }
    }

    // Build Editable SVG
    let editableSvgUrl = data.svgUrl;
    let svgFilename = `${baseName}.svg`;

    if (drawioXml) {
      const escapedXml = escapeXml(drawioXml);
      const modified = svgText.replace(/(<svg[^>]*)/i, `$1 content="${escapedXml}"`);
      const svgBlob = new Blob([modified], { type: 'image/svg+xml' });
      editableSvgUrl = URL.createObjectURL(svgBlob);
      svgFilename = `${baseName}.drawio.svg`;
    }

    // Populate result view
    $('svg-container').innerHTML = svgText;
    const dlSvg = $('btn-dl-svg');
    dlSvg.href = editableSvgUrl;
    dlSvg.download = svgFilename;

    const dlPng = $('btn-dl-png');
    dlPng.href = data.pngUrl;
    dlPng.download = svgFilename.replace('.svg', '.png');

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

// =====================================================================
// Event listeners
// =====================================================================
document.addEventListener('DOMContentLoaded', () => {
  showView('upload');

  // File input
  $('file-input').addEventListener('change', e => {
    if (e.target.files && e.target.files.length > 0) selectFile(e.target.files[0]);
  });

  // Remove file
  $('btn-remove-file').addEventListener('click', e => { e.stopPropagation(); removeFile(); });

  // Generate
  $('btn-generate').addEventListener('click', handleGenerate);

  // Drag and drop
  const dropZone = $('drop-zone');
  dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('dragover-active'); });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover-active'));
  dropZone.addEventListener('drop', e => {
    e.preventDefault();
    dropZone.classList.remove('dragover-active');
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) selectFile(e.dataTransfer.files[0]);
  });

  // Zoom buttons
  $('btn-zoom-in').addEventListener('click', zoomIn);
  $('btn-zoom-out').addEventListener('click', zoomOut);
  $('btn-zoom-reset').addEventListener('click', zoomReset);

  // Pan (mouse)
  const viewerBody = $('viewer-body');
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

  // Reset buttons
  $('btn-reset').addEventListener('click', handleReset);
  $('btn-try-again').addEventListener('click', handleReset);
});
