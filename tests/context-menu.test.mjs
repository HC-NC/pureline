import test from 'node:test';
import assert from 'node:assert/strict';
import { clampPointPosition, positionNearRect, touchActivationTarget } from '../src/js/ui/context-menu.js';

test('point position centers horizontally and clamps inside the viewport', () => {
  const centered = clampPointPosition({
    x: 200, y: 150, menuWidth: 200, menuHeight: 40, viewportWidth: 500, viewportHeight: 400,
  });
  assert.deepEqual(centered, { left: 100, top: 150 });

  const edge = clampPointPosition({
    x: 2, y: 2, menuWidth: 200, menuHeight: 40, viewportWidth: 300, viewportHeight: 200,
  });
  assert.deepEqual(edge, { left: 8, top: 8 });

  const far = clampPointPosition({
    x: 500, y: 500, menuWidth: 200, menuHeight: 40, viewportWidth: 300, viewportHeight: 200,
  });
  assert.deepEqual(far, { left: 92, top: 152 });
});

test('rect position prefers above and flips below when there is no room', () => {
  const above = positionNearRect({
    rect: { left: 200, right: 260, top: 240, bottom: 260, width: 60, height: 20 },
    menuWidth: 120, menuHeight: 44, viewportWidth: 500, viewportHeight: 600,
  });
  assert.equal(above.placement, 'above');
  assert.equal(above.left, 170);
  assert.equal(above.top, 186);

  const below = positionNearRect({
    rect: { left: 200, right: 260, top: 10, bottom: 30, width: 60, height: 20 },
    menuWidth: 120, menuHeight: 44, viewportWidth: 500, viewportHeight: 600,
  });
  assert.equal(below.placement, 'below');
  assert.equal(below.top, 40);
});

test('touch activation requires the pointerup to land on the pressed button', () => {
  const button = { id: 'bold' };
  assert.equal(touchActivationTarget({ pressButton: button, upTarget: button, pointerId: 3, pressPointerId: 3 }), true);
  assert.equal(touchActivationTarget({ pressButton: button, upTarget: { id: 'other' }, pointerId: 3, pressPointerId: 3 }), false);
  assert.equal(touchActivationTarget({ pressButton: button, upTarget: button, pointerId: 4, pressPointerId: 3 }), false);
  assert.equal(touchActivationTarget({ pressButton: null, upTarget: button }), false);
  const parent = { contains: (node) => node === button };
  assert.equal(touchActivationTarget({ pressButton: parent, upTarget: button, pointerId: 1, pressPointerId: 1 }), true);
});

test('rect position keeps the menu within side margins', () => {
  const left = positionNearRect({
    rect: { left: 0, right: 20, top: 240, bottom: 260, width: 20, height: 20 },
    menuWidth: 200, menuHeight: 44, viewportWidth: 500, viewportHeight: 600,
  });
  assert.equal(left.left, 8);

  const right = positionNearRect({
    rect: { left: 490, right: 500, top: 240, bottom: 260, width: 10, height: 20 },
    menuWidth: 200, menuHeight: 44, viewportWidth: 500, viewportHeight: 600,
  });
  assert.equal(right.left, 292);
});
