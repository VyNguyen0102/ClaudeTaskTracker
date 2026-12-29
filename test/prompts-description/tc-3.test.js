'use strict';
// TC-3: MCP spec schemas hint the Markdown description format.
const test = require('node:test');
const assert = require('node:assert/strict');
const { TOOLS } = require('../../src/core/mcp');

const tool = (name) => TOOLS.find((t) => t.name === name);

function check(hint) {
  assert.equal(typeof hint, 'string', 'hint missing');
  for (const word of ['Markdown', 'Goal', 'Changes', 'Out of scope', 'Notes']) assert.ok(hint.includes(word), `${word} missing`);
}

test('create_tasks description hint', () => {
  check(tool('create_tasks').inputSchema.properties.tasks.items.properties.description.description);
});

test('update_task_spec description hint', () => {
  check(tool('update_task_spec').inputSchema.properties.description.description);
});
