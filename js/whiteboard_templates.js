// 互動白板範本：以一張 1920×1080 的紙張墊在書寫內容下方。
// svg() 產生選單縮圖與固定底圖；objects() 產生可修改的文字與區塊。
(function () {
  'use strict';

  const W = 1920;
  const H = 1080;
  const INK = '#334155';
  const SOFT = '#64748b';
  const LINE = '#94a3b8';
  const COLORS = ['#2563eb', '#16a34a', '#ea580c', '#9333ea', '#0891b2', '#dc2626', '#ca8a04', '#db2777'];
  const TINTS = ['#eff6ff', '#f0fdf4', '#fff7ed', '#faf5ff', '#ecfeff', '#fef2f2', '#fefce8', '#fdf2f8'];

  const text = (x, y, value, size, color, anchor = 'middle', weight = 700) =>
    `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" text-anchor="${anchor}" font-weight="${weight}">${value}</text>`;
  const box = (x, y, w, h, fill, stroke, radius = 20, width = 4) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${radius}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`;

  function groups(count) {
    const columns = { 2: 2, 3: 3, 4: 2, 6: 3, 8: 4 }[count];
    const rows = count / columns;
    const gap = 28;
    const w = (W - gap * (columns + 1)) / columns;
    const h = (H - gap * (rows + 1)) / rows;
    let out = '';
    for (let i = 0; i < count; i++) {
      const x = gap + (i % columns) * (w + gap);
      const y = gap + Math.floor(i / columns) * (h + gap);
      out += box(x, y, w, h, TINTS[i], COLORS[i]);
      out += `<rect x="${x + 20}" y="${y + 20}" width="150" height="56" rx="28" fill="${COLORS[i]}"/>`;
      out += text(x + 95, y + 59, `第 ${i + 1} 組`, 32, '#ffffff');
    }
    return out;
  }

  function kwl() {
    const gap = 28;
    const w = (W - gap * 4) / 3;
    return [
      ['K', '已經知道', '關於這個主題，我已經知道什麼？'],
      ['W', '想要知道', '我還想知道什麼？'],
      ['L', '學到了', '學完之後，我學到了什麼？']
    ].map(([letter, title, hint], i) => {
      const x = gap + i * (w + gap);
      return box(x, gap, w, H - gap * 2, '#ffffff', COLORS[i])
        + `<path d="M ${x + 2} ${gap + 150} V ${gap + 20} a 18 18 0 0 1 18 -18 H ${x + w - 20} a 18 18 0 0 1 18 18 V ${gap + 150} Z" fill="${TINTS[i]}"/>`
        + `<circle cx="${x + 76}" cy="${gap + 76}" r="42" fill="${COLORS[i]}"/>`
        + text(x + 76, gap + 93, letter, 48, '#ffffff')
        + text(x + 140, gap + 72, title, 44, INK, 'start')
        + text(x + 140, gap + 116, hint, 26, SOFT, 'start', 500)
        + `<line x1="${x}" y1="${gap + 150}" x2="${x + w}" y2="${gap + 150}" stroke="${COLORS[i]}" stroke-width="4"/>`;
    }).join('');
  }

  const circle = (x, y, r, i) =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="${COLORS[i]}" fill-opacity="0.08" stroke="${COLORS[i]}" stroke-width="5"/>`;

  function venn(count) {
    if (count === 3) {
      return circle(770, 385, 335, 0) + circle(1150, 385, 335, 1) + circle(960, 700, 335, 2)
        + text(330, 150, '主題一', 40, COLORS[0]) + text(1590, 150, '主題二', 40, COLORS[1]) + text(1390, 1000, '主題三', 40, COLORS[2])
        + text(960, 480, '共同點', 32, SOFT);
    }
    return circle(690, 590, 450, 0) + circle(1230, 590, 450, 1)
      + text(560, 95, '主題一', 44, COLORS[0]) + text(1360, 95, '主題二', 44, COLORS[1])
      + text(500, 290, '不同點', 34, SOFT) + text(1420, 290, '不同點', 34, SOFT) + text(960, 330, '共同點', 34, SOFT);
  }

  function mindMap() {
    const cx = W / 2;
    const cy = H / 2;
    let lines = '';
    let boxes = '';
    [0, 1, 2].forEach(row => [-1, 1].forEach(side => {
      const i = row * 2 + (side > 0 ? 1 : 0);
      const y = 190 + row * 350;
      const near = cx + side * 330;
      const far = near + side * 250;
      const leaf = far + side * 70;
      lines += `<path d="M ${cx} ${cy} L ${near} ${y}" fill="none" stroke="${COLORS[i]}" stroke-width="7" stroke-linecap="round"/>`;
      boxes += box(Math.min(near, far), y - 55, 250, 110, TINTS[i], COLORS[i], 28);
      [-72, 72].forEach(offset => {
        lines += `<path d="M ${far} ${y} L ${leaf} ${y + offset}" fill="none" stroke="${COLORS[i]}" stroke-width="4" stroke-linecap="round"/>`;
        boxes += box(side > 0 ? leaf : leaf - 270, y + offset - 48, 270, 96, '#ffffff', COLORS[i], 20, 3);
      });
    }));
    return lines + boxes
      + `<ellipse cx="${cx}" cy="${cy}" rx="230" ry="125" fill="#ffffff" stroke="${INK}" stroke-width="6"/>`
      + text(cx, cy + 16, '中心主題', 46, INK);
  }

  function grid(size) {
    // 格數取 5 的倍數，粗線剛好落在外框
    const columns = Math.floor((W - size) / size / 5) * 5;
    const rows = Math.floor((H - size) / size / 5) * 5;
    const left = (W - columns * size) / 2;
    const top = (H - rows * size) / 2;
    let thin = '';
    let bold = '';
    for (let i = 0; i <= columns; i++) {
      const d = `M ${left + i * size} ${top} V ${top + rows * size} `;
      if (i % 5 === 0) bold += d; else thin += d;
    }
    for (let i = 0; i <= rows; i++) {
      const d = `M ${left} ${top + i * size} H ${left + columns * size} `;
      if (i % 5 === 0) bold += d; else thin += d;
    }
    return `<path d="${thin}" stroke="#bfdbfe" stroke-width="2" fill="none"/><path d="${bold}" stroke="#7fb2f0" stroke-width="3" fill="none"/>`;
  }

  // 國語作業簿樣式：左側方格寫國字，右側窄格寫注音
  function zhuyin(rows) {
    const gap = rows === 6 ? 24 : 16;
    const size = Math.floor((H - 60) / rows);
    const strip = Math.round(size * 0.42);
    const columnWidth = size + strip;
    const columns = Math.floor((W - 40 + gap) / (columnWidth + gap));
    const left = (W - columns * columnWidth - (columns - 1) * gap) / 2;
    const top = (H - rows * size) / 2;
    let frame = '';
    let guide = '';
    for (let c = 0; c < columns; c++) {
      const x = left + c * (columnWidth + gap);
      frame += `M ${x} ${top} h ${columnWidth} v ${rows * size} h ${-columnWidth} Z M ${x + size} ${top} v ${rows * size} `;
      guide += `M ${x + size / 2} ${top} v ${rows * size} `;
      for (let r = 0; r < rows; r++) {
        if (r) frame += `M ${x} ${top + r * size} h ${columnWidth} `;
        guide += `M ${x} ${top + (r + 0.5) * size} h ${size} `;
      }
    }
    return `<path d="${guide}" stroke="#a7d7b8" stroke-width="2" stroke-dasharray="9 8" fill="none"/><path d="${frame}" stroke="#3f9d63" stroke-width="3.5" fill="none"/>`;
  }

  // ===== 可修改的範本物件 =====
  // part：這個物件的名稱；owner：跟著哪個物件一起移動；from、to：連接線兩端所接的物件
  const label = (x, y, width, value, fontSize, color, extra) =>
    ({ type: 'text', x: Math.round(x), y: Math.round(y), width: Math.round(width), text: value, fontSize, color, ...extra });
  const rect = (x, y, width, height, fill, color, radius, strokeWidth, extra) =>
    ({ type: 'rect', x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height), fill, color, radius, strokeWidth, ...extra });
  const center = { align: 'center' };

  function groupObjects(count) {
    const columns = { 2: 2, 3: 3, 4: 2, 6: 3, 8: 4 }[count];
    const rows = count / columns;
    const gap = 28;
    const w = (W - gap * (columns + 1)) / columns;
    const h = (H - gap * (rows + 1)) / rows;
    return Array.from({ length: count }, (_, i) => {
      const x = gap + (i % columns) * (w + gap);
      const y = gap + Math.floor(i / columns) * (h + gap);
      return [
        rect(x, y, w, h, TINTS[i], COLORS[i], 20, 4, { part: `g${i}` }),
        label(x + 20, y + 20, 170, `第 ${i + 1} 組`, 32, '#ffffff', { ...center, bg: COLORS[i], owner: `g${i}` })
      ];
    }).flat();
  }

  function kwlObjects() {
    const gap = 28;
    const w = (W - gap * 4) / 3;
    return [
      ['K', '已經知道', '關於這個主題，我已經知道什麼？'],
      ['W', '想要知道', '我還想知道什麼？'],
      ['L', '學到了', '學完之後，我學到了什麼？']
    ].map(([letter, title, hint], i) => {
      const x = gap + i * (w + gap);
      const owner = { owner: `k${i}` };
      return [
        rect(x, gap, w, H - gap * 2, '#ffffff', COLORS[i], 20, 4, { part: `k${i}` }),
        rect(x, gap, w, 150, TINTS[i], COLORS[i], 20, 4, owner),
        label(x + 28, gap + 34, 84, letter, 54, '#ffffff', { ...center, bg: COLORS[i], ...owner }),
        label(x + 132, gap + 14, w - 150, title, 44, INK, owner),
        label(x + 132, gap + 84, w - 145, hint, 26, SOFT, owner)
      ];
    }).flat();
  }

  function vennObjects(count) {
    const ring = (cx, cy, r, i) => ({ type: 'circle', cx, cy, rx: r, ry: r, fill: COLORS[i] + '14', color: COLORS[i], strokeWidth: 5 });
    const middle = (x, y, value, size, color) => label(x - 160, y - size * 1.1, 320, value, size, color, center);
    if (count === 3) {
      return [ring(770, 385, 335, 0), ring(1150, 385, 335, 1), ring(960, 700, 335, 2),
        middle(330, 150, '主題一', 40, COLORS[0]), middle(1590, 150, '主題二', 40, COLORS[1]), middle(1390, 1000, '主題三', 40, COLORS[2]),
        middle(960, 480, '共同點', 32, SOFT)];
    }
    return [ring(690, 590, 450, 0), ring(1230, 590, 450, 1),
      middle(560, 95, '主題一', 44, COLORS[0]), middle(1360, 95, '主題二', 44, COLORS[1]),
      middle(500, 290, '不同點', 34, SOFT), middle(1420, 290, '不同點', 34, SOFT), middle(960, 330, '共同點', 34, SOFT)];
  }

  function mindObjects() {
    const cx = W / 2;
    const cy = H / 2;
    const lines = [];
    const boxes = [];
    [0, 1, 2].forEach(row => [-1, 1].forEach(side => {
      const i = row * 2 + (side > 0 ? 1 : 0);
      const y = 190 + row * 350;
      const near = cx + side * 330;
      const far = near + side * 250;
      const leaf = far + side * 70;
      const branch = `b${i}`;
      lines.push({ type: 'line', x1: cx, y1: cy, x2: near, y2: y, color: COLORS[i], strokeWidth: 7, from: 'root', to: branch });
      boxes.push(rect(Math.min(near, far), y - 55, 250, 110, TINTS[i], COLORS[i], 28, 4, { part: branch }));
      boxes.push(label(Math.min(near, far) + 10, y - 26, 230, `重點${'一二三四五六'[i]}`, 32, COLORS[i], { ...center, owner: branch }));
      [-72, 72].forEach((offset, n) => {
        const part = `${branch}_${n}`;
        lines.push({ type: 'line', x1: far, y1: y, x2: leaf, y2: y + offset, color: COLORS[i], strokeWidth: 4, from: branch, to: part });
        boxes.push(rect(side > 0 ? leaf : leaf - 270, y + offset - 48, 270, 96, '#ffffff', COLORS[i], 20, 3, { part, owner: branch }));
      });
    }));
    return [...lines, ...boxes,
      { type: 'circle', cx, cy, rx: 230, ry: 125, fill: '#ffffff', color: INK, strokeWidth: 6, part: 'root' },
      label(cx - 200, cy - 36, 400, '中心主題', 46, INK, { ...center, owner: 'root' })];
  }

  const LIST = [
    { type: 'groups', name: '分組區塊', note: '各組在自己的區塊作答', options: [[2, '2 組'], [3, '3 組'], [4, '4 組'], [6, '6 組'], [8, '8 組']], initial: 4, draw: groups, build: groupObjects },
    { type: 'kwl', name: 'KWL 表', note: '已經知道、想要知道、學到了', draw: kwl, build: kwlObjects },
    { type: 'venn', name: '文氏圖', note: '比較共同點與不同點', options: [[2, '兩個圓'], [3, '三個圓']], initial: 2, draw: venn, build: vennObjects },
    { type: 'mind', name: '心智圖', note: '從中心主題向外延伸想法', draw: mindMap, build: mindObjects },
    { type: 'grid', name: '方格紙', note: '數學作圖、長條圖與面積', options: [[80, '大格'], [40, '小格']], initial: 40, draw: grid },
    { type: 'zhuyin', name: '國字注音格', note: '左邊寫國字，右邊寫注音', options: [[6, '大格'], [8, '小格']], initial: 6, draw: zhuyin }
  ];

  // 資料庫內容不正確時回傳 null，不顯示範本
  function normalize(value) {
    const item = value && LIST.find(entry => entry.type === value.type);
    if (!item) return null;
    const result = { type: item.type };
    if (item.options) result.option = item.options.some(([key]) => key === value.option) ? value.option : item.initial;
    if (value.objects) {
      result.objects = true;
      result.editable = value.editable === true;
    }
    return result;
  }

  // 固定底圖類（方格紙、國字注音格）回傳空陣列
  function objects(value, prefix) {
    const template = normalize(value);
    const item = template && LIST.find(entry => entry.type === template.type);
    if (!item || !item.build) return [];
    return item.build(template.option).map((obj, index) => ({ id: prefix + String(index).padStart(3, '0'), tpl: true, ...obj }));
  }

  function svg(value) {
    const template = normalize(value);
    if (!template) return '';
    const item = LIST.find(entry => entry.type === template.type);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="'Microsoft JhengHei','PingFang TC','Noto Sans TC',sans-serif">`
      + `<rect x="1" y="1" width="${W - 2}" height="${H - 2}" fill="#ffffff" stroke="${LINE}" stroke-width="2"/>${template.objects ? '' : item.draw(template.option)}</svg>`;
  }

  window.WhiteboardTemplates = { width: W, height: H, list: LIST, normalize, objects, svg };
})();
