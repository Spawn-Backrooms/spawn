import assert from "node:assert/strict";
import test from "node:test";
import { PMREMGenerator } from "three";
import { createHoloStage } from "../lib/orbit_hologram_scenes.js";

test("each core thread carries a continuous pulse across its segments", t => {
  // Capture the scene before rasterization. The reflection map needs no pixels here.
  t.mock.method(PMREMGenerator.prototype, "fromScene", () => ({ texture: null }));
  const bounds = () => ({ left: 0, top: 0, width: 400, height: 400, right: 400, bottom: 400 });
  const core = { dataset: { holo: "core" }, getBoundingClientRect: bounds, closest: () => null };
  const frame = {
    getBoundingClientRect: bounds, querySelector: () => core,
    querySelectorAll: selector => selector === "[data-holo]" ? [core] : [],
  };
  const threads = 10, segments = 26, vertices = 4;
  let joins = 0;
  const renderer = {
    getPixelRatio: () => 1, getRenderTarget: () => null, getClearAlpha: () => 0,
    getClearColor: color => color, getSize: size => size.set(400, 400), getViewport: port => port,
    compile() {}, setClearColor() {}, setRenderTarget() {}, setViewport() {}, clear() {},
    render(scene, camera) {
      if (!camera.isPerspectiveCamera) return;
      scene.traverse(part => {
        const info = part.geometry?.attributes.info;
        if (info?.count !== threads * segments * vertices) return;
        for (let i = vertices; i < info.count; i += vertices) {
          if (i % (segments * vertices) === 0) continue;
          assert.equal(info.getZ(i - 1), info.getZ(i), "phase at a shared endpoint");
          assert.ok(info.getZ(i + 2) > info.getZ(i), "phase advances along the wire");
          joins++;
        }
      });
    },
  };
  createHoloStage().render(renderer, frame, { now: 0, phase: 1, amber: false });
  assert.equal(joins, threads * (segments - 1));
});
