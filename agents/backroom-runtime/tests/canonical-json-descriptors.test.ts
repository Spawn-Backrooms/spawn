import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalJson } from '../src/contracts.ts';

test('canonicalJson rejects array element getters without invoking them', () => {
  let called = false;
  const arr: unknown[] = [];
  Object.defineProperty(arr, '0', {
    enumerable: true,
    get() {
      called = true;
      return 'evil';
    },
  });
  assert.throws(() => canonicalJson(arr), /NATIVE_JSON_ACCESSOR/);
  assert.equal(called, false);
});

test('canonicalJson rejects arrays with extra own properties or non-enumerable elements', () => {
  const withExtra = [1, 2] as unknown[] & { extra?: string };
  withExtra.extra = 'hidden';
  assert.throws(() => canonicalJson(withExtra), /NATIVE_JSON_OBJECT/);

  const nonEnum: unknown[] = [];
  Object.defineProperty(nonEnum, '0', { value: 1, enumerable: false });
  assert.throws(() => canonicalJson(nonEnum), /NATIVE_JSON_OBJECT/);
});

test('canonicalJson rejects non-enumerable object properties and symbol keys without invoking symbol getters', () => {
  const hidden = Object.defineProperty({ visible: 1 }, 'secret', {
    value: 'leaked',
    enumerable: false,
  });
  assert.throws(() => canonicalJson(hidden), /NATIVE_JSON_OBJECT/);

  let symCalled = false;
  const sym = Symbol('trap');
  const withSymbol = Object.defineProperty({ a: 1 }, sym, {
    enumerable: true,
    get() {
      symCalled = true;
      return 'evil';
    },
  });
  assert.throws(() => canonicalJson(withSymbol), /NATIVE_JSON_OBJECT/);
  assert.equal(symCalled, false);
});

test('canonicalJson normalises negative zero to zero', () => {
  // JSON.stringify(-0) is "0": on the wire -0 and 0 are the same request,
  // so they correctly share canonical arguments and request_key. Refusing
  // -0 would instead break replay of model tool calls whose arguments
  // contain -0 (JSON.parse('{"x":-0}')). Normalise it explicitly; ordinary
  // floats stay valid and non-finite numbers still refuse.
  assert.equal(canonicalJson({ x: -0 }), '{"x":0}');
  assert.equal(canonicalJson([-0]), '[0]');
  assert.equal(canonicalJson({ x: -0 }), canonicalJson({ x: 0 }));
  assert.equal(canonicalJson({ x: 0.5 }), '{"x":0.5}');
  assert.throws(() => canonicalJson({ x: Number.NaN }), /NATIVE_JSON_NUMBER/);
});
