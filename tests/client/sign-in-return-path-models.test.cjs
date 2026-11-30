'use strict';
// The sign-in return path (routes.safeReturnPath) keeps the Models section the address named, so a
// person who signs in on /models?section=routing lands on that section, not on the default one.
// Every other query (an invite or recovery token) is still dropped.
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./spaces-load.cjs');

const routes = load('routes.ts');

test('/models?section= round-trips through the sign-in return path', () => {
  assert.equal(routes.safeReturnPath('/models?section=routing'), '/models?section=routing');
  assert.equal(routes.safeReturnPath('/models?section=x'), '/models?section=x');
  assert.equal(routes.safeReturnPath('/models'), '/models');
});

test('the return path drops every query except the Models section', () => {
  assert.equal(routes.safeReturnPath('/models?section=x&invite=secret'), '/models?section=x');
  assert.equal(routes.safeReturnPath('/models?section=x&section=y'), '/models?section=x');
  assert.equal(routes.safeReturnPath('/models?section=a%20b'), '/models');
  assert.equal(routes.safeReturnPath('/?invite=secret'), '/');
  assert.equal(routes.safeReturnPath('/settings/appearance?section=x'), '/settings/appearance');
  assert.equal(routes.safeReturnPath('/models?recovery=secret'), '/models');
});
