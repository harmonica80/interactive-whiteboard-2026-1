// 測驗選項拖曳排序：選擇題出題、題庫編輯、影片出題、專注力題庫與同步簡報自訂選擇題共用。
// 只調整畫面上各列的先後，儲存時仍由各編輯器依列順序讀取；正解標記在列上，會跟著移動。
(function (global) {
  'use strict';

  const ROW = '[data-sort-row], .option-input, .option-matching-pair, .vq-option-row-item';
  const HINT = '拖曳調整順序，也可以按上下鍵移動';
  const rowsOf = list => [...list.children].filter(child => child.matches(ROW));

  function createHandle() {
    const handle = document.createElement('div');
    handle.className = 'option-drag-handle';
    handle.setAttribute('role', 'button');
    handle.tabIndex = 0;
    handle.title = HINT;
    handle.textContent = '⠿';
    return handle;
  }

  function setText(element, text) {
    if (element && element.textContent !== text) element.textContent = text;
  }

  // 補上拖曳把手，並依目前順序更新編號與提示文字
  function refresh(list) {
    if (!list) return;
    rowsOf(list).forEach((row, index) => {
      if (!row.querySelector('.option-drag-handle')) {
        (row.querySelector('.matching-left-item') || row).prepend(createHandle());
      }
      row.querySelector('.option-drag-handle').setAttribute('aria-label', `第 ${index + 1} 項，${HINT}`);

      const letter = String.fromCharCode(65 + index);
      setText(row.querySelector(':scope > .option-label'), String(index + 1));
      setText(row.querySelector(':scope > .vq-option-label'), `${letter}.`);
      setText(row.querySelector('.option-sort-no'), `選項 ${index + 1} (${letter})`);
      setText(row.querySelector('.matching-left-item > span'), `左${index + 1}`);
      setText(row.querySelector('.matching-right-item > span'), `右${index + 1}`);
      row.querySelectorAll('.option-field').forEach(field => {
        field.placeholder = field.placeholder.replace(/^(選項|左側題目|右側答案|題目|答案) \d+/, `$1 ${index + 1}`);
      });
      if (list.dataset.idPrefix) {
        const field = row.querySelector('input');
        field.id = list.dataset.idPrefix + index;
        field.placeholder = `選項${letter}`;
      }
    });
  }

  // 移動時搬動其他列，被拖曳的列保持在原節點，觸控事件與輸入內容才不會中斷
  function moveTo(list, row, target) {
    let current = rowsOf(list).indexOf(row);
    if (target < 0 || target >= rowsOf(list).length || target === current) return false;
    while (current < target) {
      list.insertBefore(rowsOf(list)[current + 1], row);
      current++;
    }
    while (current > target) {
      list.insertBefore(rowsOf(list)[current - 1], row.nextSibling);
      current--;
    }
    refresh(list);
    return true;
  }

  // grabTop：按下時游標與該列頂端的距離，用來推算拖曳中的列目前的位置
  function targetIndex(list, row, x, y, grabTop) {
    const rows = rowsOf(list);
    const current = rows.indexOf(row);
    const boxes = rows.map(item => item.getBoundingClientRect());
    if (list.classList.contains('option-sort-grid')) {
      const inside = boxes.findIndex(box => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom);
      return inside < 0 ? current : inside;
    }
    const top = y - grabTop;
    const bottom = top + boxes[current].height;
    let target = current;
    while (target < rows.length - 1 && bottom > boxes[target + 1].top + boxes[target + 1].height / 2) target++;
    if (target === current) {
      while (target > 0 && top < boxes[target - 1].top + boxes[target - 1].height / 2) target--;
    }
    return target;
  }

  function scrollParent(element) {
    for (let node = element.parentElement; node; node = node.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight) return node;
    }
    return document.scrollingElement;
  }

  const notify = list => list.dispatchEvent(new CustomEvent('optionsort', { bubbles: true }));
  let drag = null;

  function step() {
    if (!drag) return;
    const { scroller, y } = drag;
    const box = scroller === document.scrollingElement ? { top: 0, bottom: innerHeight } : scroller.getBoundingClientRect();
    const top = Math.max(0, box.top) + 48;
    const bottom = Math.min(innerHeight, box.bottom) - 48;
    if (y < top) scroller.scrollTop -= 8;
    else if (y > bottom) scroller.scrollTop += 8;
    if (moveTo(drag.list, drag.row, targetIndex(drag.list, drag.row, drag.x, y, drag.grabTop))) drag.moved = true;
    drag.frame = requestAnimationFrame(step);
  }

  function endDrag() {
    if (!drag) return;
    const { row, list, moved, frame } = drag;
    cancelAnimationFrame(frame);
    drag = null;
    row.classList.remove('is-sorting');
    document.body.classList.remove('option-sorting');
    if (moved) notify(list);
  }

  document.addEventListener('pointerdown', event => {
    const handle = event.target.closest?.('.option-drag-handle');
    if (!handle || event.button !== 0 || !event.isPrimary) return;
    const row = handle.closest(ROW);
    if (!row) return;
    event.preventDefault();
    endDrag();
    handle.focus({ preventScroll: true });
    drag = { row, list: row.parentElement, id: event.pointerId, x: event.clientX, y: event.clientY, grabTop: event.clientY - row.getBoundingClientRect().top, scroller: scrollParent(row), moved: false };
    row.classList.add('is-sorting');
    document.body.classList.add('option-sorting');
    drag.frame = requestAnimationFrame(step);
  });
  global.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  ['pointerup', 'pointercancel'].forEach(type => global.addEventListener(type, event => {
    if (drag && event.pointerId === drag.id) endDrag();
  }));
  global.addEventListener('blur', endDrag);

  document.addEventListener('keydown', event => {
    if (!['ArrowUp', 'ArrowDown'].includes(event.key) || !event.target.matches?.('.option-drag-handle')) return;
    const row = event.target.closest(ROW);
    if (!row) return;
    event.preventDefault();
    const list = row.parentElement;
    if (moveTo(list, row, rowsOf(list).indexOf(row) + (event.key === 'ArrowUp' ? -1 : 1))) notify(list);
  });

  // 選項列由各編輯器重新產生，因此在清單內容改變時補上把手
  function watch(list) {
    if (!list || list.__optionSortWatched) return;
    list.__optionSortWatched = true;
    new MutationObserver(() => { if (!drag) refresh(list); }).observe(list, { childList: true });
    refresh(list);
  }

  function init() {
    watch(document.getElementById('optionsContainer'));
    watch(document.getElementById('vqInteractiveOptionsList'));
    // 題庫編輯視窗每次開啟都會複製一份出題表單
    const mount = document.getElementById('quizBankEditorMount');
    if (mount) new MutationObserver(() => watch(mount.querySelector('#optionsContainer'))).observe(mount, { childList: true });
  }

  global.optionSort = { refresh, moveTo };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
