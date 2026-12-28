'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, box, askPermission } = require('./helpers');

const MSG = 'Could not push branch main: the remote rejected the update because it contains commits that are not in your local branch. Pull the latest changes, then try again. '.repeat(2);

test('TC-9: Toast does not overlap the stack', { timeout: 120000 }, () => withApp({ tasks: [['Plan the work', 'todo']] }, async ({ page, pid, shot }) => {
  await askPermission(page, pid);
  await page.evaluate((m) => toast(m, true), MSG);
  await page.locator('#toast.on.err').waitFor();
  await page.waitForTimeout(250);
  const t = await box(page, '#toast'), s = await box(page, '#banners');
  assert.ok(t.width >= 590, `toast reaches its max width (${t.width})`);
  const overlap = t.left < s.right && s.left < t.right && t.top < s.bottom && s.top < t.bottom;
  assert.equal(overlap, false, `toast ${JSON.stringify(t)} overlaps stack ${JSON.stringify(s)}`);
  await shot('tc-9-toast-above-stack');
}));
