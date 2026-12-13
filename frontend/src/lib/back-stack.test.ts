import assert from "node:assert/strict";
import test from "node:test";
import { createBackStack } from "./back-stack.ts";

function setup(initialState: unknown = null) {
  const listeners = new Set<() => void>();
  const calls: string[] = [];
  const history = {
    state: initialState as unknown,
    pushState(data: unknown) {
      calls.push("push");
      history.state = data;
    },
    replaceState(data: unknown) {
      calls.push("replace");
      history.state = data;
    },
    go(delta: number) {
      calls.push(`go${delta}`);
    },
  };
  const win = {
    addEventListener(_type: "popstate", listener: () => void) {
      listeners.add(listener);
    },
    removeEventListener(_type: "popstate", listener: () => void) {
      listeners.delete(listener);
    },
  };
  let backCount = 0;
  const stack = createBackStack(history, win, () => {
    backCount += 1;
  });
  const firePop = () => listeners.forEach((listener) => listener());
  return { stack, calls, firePop, getBackCount: () => backCount, listeners };
}

test("opening layers pushes one history entry per layer", () => {
  const { stack, calls } = setup();
  stack.sync(1);
  stack.sync(3);
  assert.deepEqual(calls, ["push", "push", "push"]);
});

test("Back button pop calls onBack and does not touch history again", () => {
  const { stack, calls, firePop, getBackCount } = setup();
  stack.sync(2);
  firePop();
  assert.equal(getBackCount(), 1);
  stack.sync(1);
  assert.deepEqual(calls, ["push", "push"]);
});

test("closing a layer from the UI removes its entry and ignores the next pop", () => {
  const { stack, calls, firePop, getBackCount } = setup();
  stack.sync(1);
  stack.sync(0);
  assert.deepEqual(calls, ["push", "go-1"]);
  firePop();
  assert.equal(getBackCount(), 0);
});

test("closing several layers at once uses one history.go", () => {
  const { stack, calls, firePop, getBackCount } = setup();
  stack.sync(3);
  stack.sync(1);
  assert.deepEqual(calls, ["push", "push", "push", "go-2"]);
  firePop();
  assert.equal(getBackCount(), 0);
});

test("same depth after a swap makes no history calls", () => {
  const { stack, calls } = setup();
  stack.sync(2);
  stack.sync(2);
  assert.deepEqual(calls, ["push", "push"]);
});

test("Back at depth 0 does nothing", () => {
  const { firePop, getBackCount, calls } = setup();
  firePop();
  assert.equal(getBackCount(), 0);
  assert.deepEqual(calls, []);
});

test("stale pulseBack state on load is cleared with replaceState", () => {
  const { calls } = setup({ pulseBack: true });
  assert.deepEqual(calls, ["replace"]);
});

test("dispose removes the popstate listener", () => {
  const { stack, listeners } = setup();
  assert.equal(listeners.size, 1);
  stack.dispose();
  assert.equal(listeners.size, 0);
});
