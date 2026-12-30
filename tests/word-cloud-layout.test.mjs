import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const window = { addEventListener() {}, localStorage: { getItem: () => null, setItem() {} } };
const document = { addEventListener() {}, getElementById: () => null, querySelectorAll: () => [], readyState: 'loading' };
vm.runInNewContext(fs.readFileSync(new URL('../js/word_cloud.js', import.meta.url), 'utf8'), {
  window, document, console, localStorage: window.localStorage, setTimeout() {}, setInterval() {}
});

const layout = (count, width, height, orientation, shape) => {
  const cloud = Object.create(window.WordCloudManager.prototype);
  cloud.wordOrientation = orientation;
  cloud.cloudShape = shape;
  const plans = Array.from({ length: count }, (_, index) => ({
    item: { isFocused: index === 0 },
    index,
    fontSize: Math.max(24, 78 - index * 4),
    angle: orientation === 'mixed' && index % 2 ? Math.PI / 2 : 0,
    unitWidth: 2 + (index % 4)
  }));
  return cloud.layoutWords(plans, width, height);
};

const overlaps = placed => placed.some((a, i) => placed.slice(0, i).some(b =>
  a.x < b.x + b.box.w && a.x + a.box.w > b.x && a.y < b.y + b.box.h && a.y + a.box.h > b.y));

test('文字雲的詞彙全部顯示、互不重疊，也不超出畫布', () => {
  for (const [width, height] of [[790, 440], [560, 400], [1300, 800]]) {
    for (const count of [5, 13, 30, 60]) {
      for (const shape of ['circle', 'rectangle', 'heart']) {
        const placed = layout(count, width, height, 'mixed', shape);
        assert.equal(placed.length, count);
        assert.equal(overlaps(placed), false, `${width}x${height} ${count} 詞 ${shape}`);
        assert.ok(placed.every(p => p.x >= 0 && p.y >= 0 && p.x + p.box.w <= width && p.y + p.box.h <= height));
        assert.ok(placed.every(p => p.fontSize >= 14));
      }
    }
  }
});

test('詞彙太多放不下時仍會全部保留', () => {
  assert.equal(layout(150, 340, 320, 'mixed', 'circle').length, 150);
});
