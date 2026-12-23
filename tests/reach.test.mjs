import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hubLeads, reachOf } from '../src/reach.mjs';
import { readProject, scan } from '../src/scan.mjs';

const asFiles = (files) => Object.entries(files).map(([path, text]) => ({ path, text }));
/** { path: [files it calls into, files that call into it] } */
const reach = (files) => Object.fromEntries(reachOf(readProject(asFiles(files)).source).map((r) => [r.path, [r.out, r.into]]));

test('who calls whom is told by the names that only one file has', () => {
  const python = {
    'shop/prices.py': 'def total_of(cart):\n    return 1\n',
    'shop/pages.py': 'from . import prices\ndef show(cart):\n    return prices.total_of(cart)\n',
    'shop/mail.py': 'from .prices import total_of\ndef send(cart):\n    return total_of(cart)\n',
  };
  assert.deepEqual(reach(python), { 'shop/prices.py': [0, 2], 'shop/pages.py': [1, 0], 'shop/mail.py': [1, 0] });
  const other = { ...python, 'shop/pages.py': 'def show(cart):\n    return cart.total_of()\n' };
  assert.deepEqual(reach(other)['shop/pages.py'], [0, 0], "somebody else's total_of");
  const twice = { ...python, 'shop/old.py': 'def total_of(cart):\n    return 2\n' };
  assert.deepEqual(reach(twice)['shop/mail.py'], [0, 0], 'two files have it, so nobody can tell');
});

test('a type counts wherever its name stands, also a nested or a reopened one', () => {
  const java = { 'src/Cart.java': 'class Cart {\n}\n', 'src/Page.java': 'class Page {\n  void show(Cart cart) {\n  }\n}\n' };
  assert.deepEqual(reach(java), { 'src/Cart.java': [0, 1], 'src/Page.java': [1, 0] });
  const ruby = {
    'lib/shop.rb': 'x = 1\n',
    'lib/cart.rb': 'class Shop::Cart\nend\n',
    'lib/page.rb': 'Shop.new\nShop::Cart.new\n',
    'lib/mail.rb': 'Shop.send_all\n',
  };
  assert.deepEqual(
    [reach(ruby)['lib/cart.rb'], reach(ruby)['lib/mail.rb']],
    [
      [0, 1],
      [0, 0],
    ],
    'Shop::Cart declares Cart, not Shop',
  );
  const short = { 'src/a.py': 'def run(a):\n    return a\n', 'src/b.py': 'run(1)\n' };
  assert.deepEqual(reach(short)['src/a.py'], [0, 0], 'a short name says too little');
  const go = { 'a/a.go': 'package a\n\nvar run = func() {\n}\n', 'b/b.go': 'package b\n\nvar stop = func() {\n}\n\nvar go = func(func()) {\n}\n' };
  assert.deepEqual(Object.values(reach(go)).flat(), [0, 0, 0, 0], 'func is a word of the language');
});

test('a file with many on both sides is a lead', () => {
  const at = (path, out, into) => ({ path, out, into });
  const leads = hubLeads([at('main.py', 30, 2), at('hub.py', 8, 8), at('base.py', 1, 40), at('big.py', 9, 12), at('near.py', 7, 20)]);
  assert.deepEqual(
    leads.map((l) => `${l.path}:${l.n}`),
    ['big.py:1', 'hub.py:1'],
    'a main file and a shared base are as they should be',
  );
  assert.match(leads[0].means, /calls into 9 other files, and 12 call into it/);
});

test('a grader gets the counts of the structure, and a small project has none', () => {
  const names = ['one', 'two', 'six', 'ten', 'red'];
  const base = `${names.map((n) => `def make_${n}(a):\n    return a\n`).join('')}`;
  const files = { 'src/base.py': base, ...Object.fromEntries(names.map((n) => [`src/${n}.py`, `from base import make_${n}\nmake_${n}(1)\n`])) };
  const commit = (...changed) => ({ message: 'Work', files: changed, date: '2026-12-01T00:00:00Z', author: 'Ana' });
  const all = Object.keys(files);
  const structure = (list, more = files) => scan(asFiles(more), { commits: list }).structure;
  const small = Array(17).fill(commit('src/one.py', 'README.md'));
  assert.deepEqual(structure([...small, ...Array(3).fill(commit(...all))]), {
    files: 6,
    callers: [],
    called: [{ path: 'src/base.py', out: 0, into: 5 }],
    spread: { changes: 20, usual: 1, wide: 15 },
  });
  assert.equal(structure([...small, commit(...all), commit(...all)]).spread, null, 'nineteen changes are too few to say');
  assert.equal(structure([...Array(20).fill(commit(...all.slice(1)))]).spread.wide, 0, 'five files are not many');
  const four = { ...files, 'src/red.py': 'x = 1\n' };
  assert.deepEqual(structure(small, four).called, [{ path: 'src/base.py', out: 0, into: 4 }]);
  assert.deepEqual(structure(small, { ...four, 'src/ten.py': 'x = 1\n' }).called, [], 'three say nothing yet');
  const { 'src/red.py': _, ...five } = files;
  assert.equal(structure(small, five), null);
});
