// 互動白板範本：以一張 1920×1080 的紙張墊在書寫內容下方，資料庫只存範本種類，不存圖形。
// 畫面、選單縮圖與匯出圖片都使用同一份 SVG。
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
      lines += `<path d="M ${cx + side * 120} ${cy} C ${cx + side * 260} ${cy}, ${cx + side * 220} ${y}, ${near} ${y}" fill="none" stroke="${COLORS[i]}" stroke-width="7" stroke-linecap="round"/>`;
      boxes += box(Math.min(near, far), y - 55, 250, 110, TINTS[i], COLORS[i], 28);
      [-72, 72].forEach(offset => {
        lines += `<path d="M ${far} ${y} C ${far + side * 40} ${y}, ${far + side * 30} ${y + offset}, ${leaf} ${y + offset}" fill="none" stroke="${COLORS[i]}" stroke-width="4" stroke-linecap="round"/>`;
        boxes += box(side > 0 ? leaf : leaf - 270, y + offset - 48, 270, 96, '#ffffff', COLORS[i], 20, 3);
      });
    }));
    return lines + boxes
      + `<ellipse cx="${cx}" cy="${cy}" rx="230" ry="125" fill="#ffffff" stroke="${INK}" stroke-width="6"/>`
      + text(cx, cy - 72, '中心主題', 28, SOFT);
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

  const LIST = [
    { type: 'groups', name: '分組區塊', note: '各組在自己的區塊作答', options: [[2, '2 組'], [3, '3 組'], [4, '4 組'], [6, '6 組'], [8, '8 組']], initial: 4, draw: groups },
    { type: 'kwl', name: 'KWL 表', note: '已經知道、想要知道、學到了', draw: kwl },
    { type: 'venn', name: '文氏圖', note: '比較共同點與不同點', options: [[2, '兩個圓'], [3, '三個圓']], initial: 2, draw: venn },
    { type: 'mind', name: '心智圖', note: '從中心主題向外延伸想法', draw: mindMap },
    { type: 'grid', name: '方格紙', note: '數學作圖、長條圖與面積', options: [[80, '大格'], [40, '小格']], initial: 40, draw: grid },
    { type: 'zhuyin', name: '國字注音格', note: '左邊寫國字，右邊寫注音', options: [[6, '大格'], [8, '小格']], initial: 6, draw: zhuyin }
  ];

  // 資料庫內容不正確時回傳 null，不顯示範本
  function normalize(value) {
    const item = value && LIST.find(entry => entry.type === value.type);
    if (!item) return null;
    if (!item.options) return { type: item.type };
    const option = item.options.some(([key]) => key === value.option) ? value.option : item.initial;
    return { type: item.type, option };
  }

  function svg(value) {
    const template = normalize(value);
    if (!template) return '';
    const item = LIST.find(entry => entry.type === template.type);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="'Microsoft JhengHei','PingFang TC','Noto Sans TC',sans-serif">`
      + `<rect x="1" y="1" width="${W - 2}" height="${H - 2}" fill="#ffffff" stroke="${LINE}" stroke-width="2"/>${item.draw(template.option)}</svg>`;
  }

  window.WhiteboardTemplates = { width: W, height: H, list: LIST, normalize, svg };
})();
