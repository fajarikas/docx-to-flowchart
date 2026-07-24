const express = require("express");
const { execSync } = require("child_process");
const fs = require("fs");
const crypto = require("crypto");

const app = express();
app.use(express.json({ limit: "10mb" }));

function escapeXml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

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
  svg.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${svgH}" width="${svgW}" height="${svgH}" style="background-color: #ffffff; font-family: Helvetica, Arial, sans-serif;">`);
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
  return { svg: svg.join('\n'), width: svgW, height: svgH };
}

app.post("/render", (req, res) => {
  const { mermaid, filename } = req.body;
  if (!mermaid) {
    return res.status(400).json({ error: "No mermaid code provided" });
  }

  const id = filename || crypto.randomBytes(8).toString("hex");
  const htmlPath = `/tmp/${id}.html`;
  const pngPath = `/data/output/${id}.png`;
  const svgPath = `/data/output/${id}.svg`;
  const mmdPath = `/data/output/${id}.mmd`;

  try {
    fs.mkdirSync("/data/output", { recursive: true });
    fs.writeFileSync(mmdPath, mermaid);

    const isFlowchart = /^(flowchart|graph)/i.test(mermaid.trim());

    if (isFlowchart) {
      const { svg, width, height } = generateCompactSvg(mermaid);
      fs.writeFileSync(svgPath, svg);

      const htmlContent = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body { margin: 0; padding: 0; background: #ffffff; }</style></head><body>${svg}</body></html>`;
      fs.writeFileSync(htmlPath, htmlContent);

      execSync(
        `/usr/bin/chromium-browser --headless --no-sandbox --disable-gpu --hide-scrollbars --window-size=${width},${height} --screenshot=${pngPath} ${htmlPath}`,
        {
          timeout: 30000,
          stdio: "pipe",
        }
      );

      if (fs.existsSync(htmlPath)) fs.unlinkSync(htmlPath);
    } else {
      const puppeteerConfig = "/tmp/puppeteer-config.json";
      if (!fs.existsSync(puppeteerConfig)) {
        fs.writeFileSync(puppeteerConfig, JSON.stringify({ args: ["--no-sandbox", "--disable-setuid-sandbox"] }));
      }

      execSync(`mmdc -i ${mmdPath} -o ${svgPath} -p ${puppeteerConfig} -b transparent`, { timeout: 30000 });
      execSync(`mmdc -i ${mmdPath} -o ${pngPath} -p ${puppeteerConfig} -b white`, { timeout: 30000 });
    }

    return res.json({
      status: "success",
      png: pngPath,
      svg: svgPath,
      mmd: mmdPath,
    });
  } catch (err) {
    console.error("Render error:", err.message);
    return res.status(500).json({
      error: err.message,
      stdout: err.stdout?.toString(),
      stderr: err.stderr?.toString(),
    });
  }
});

app.listen(3000, () => console.log("Mermaid renderer running on port 3000"));
