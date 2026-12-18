import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { intersectionOverUnion, matchDetections, runBenchmark } from '../scripts/benchmark-detector.mjs';

const box = (x, y, w, h) => ({ bbox: [x, y, w, h] });

test('detector benchmark uses IoU and one-to-one maximum matching', () => {
  assert.equal(intersectionOverUnion([0, 0, 10, 10], [0, 0, 10, 10]), 1);
  assert.equal(intersectionOverUnion([0, 0, 10, 10], [10, 0, 10, 10]), 0);
  // The first truth can match either prediction; the second can only match p0.
  // Augmenting-path matching must reassign the first truth so both are TP.
  const truths = [box(0, 0, 10, 10), box(2, 0, 10, 10)];
  const predictions = [box(1, 0, 10, 10), box(0, 0, 10, 10)];
  assert.deepEqual(matchDetections(truths, predictions, 0.8), {
    truePositives: 2, falsePositives: 0, falseNegatives: 0,
  });
});

test('benchmark reports per-class false positives and false negatives, including empty images', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'toolsai-detector-benchmark-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(path.join(root, 'images'));
  for (const name of ['known.jpg', 'negative.jpg']) writeFileSync(path.join(root, 'images', name), 'fixture');
  const benchmarkPath = path.join(root, 'benchmark.json');
  writeFileSync(benchmarkPath, JSON.stringify({ images: [
    { file: 'images/known.jpg', annotations: [
      { class: 'face', bbox: [0, 0, 10, 10] },
      { class: 'face', bbox: [20, 20, 10, 10] },
      { class: 'plate', bbox: [0, 30, 20, 10] },
    ] },
    { file: 'images/negative.jpg', annotations: [] },
  ] }));
  const report = await runBenchmark({
    benchmarkPath,
    iouThreshold: 0.5,
    detect: async (imagePath) => path.basename(imagePath) === 'known.jpg'
      ? [
          { class: 'face', bbox: [0, 0, 10, 10], score: 0.99 },
          { class: 'face', bbox: [0, 0, 10, 10], score: 0.80 }, // duplicate = FP
          { class: 'plate', bbox: [0, 30, 20, 10], score: 0.95 },
        ]
      : [{ class: 'face', bbox: [4, 4, 5, 5], score: 0.6 }], // negative-image FP
  });
  assert.equal(report.images, 2);
  assert.deepEqual(report.byClass.face, {
    truePositives: 1, falsePositives: 2, falseNegatives: 1,
    precision: 1 / 3, recall: 0.5, f1: 0.4,
  });
  assert.deepEqual(report.byClass.plate, {
    truePositives: 1, falsePositives: 0, falseNegatives: 0,
    precision: 1, recall: 1, f1: 1,
  });
  assert.deepEqual({
    truePositives: report.combined.truePositives,
    falsePositives: report.combined.falsePositives,
    falseNegatives: report.combined.falseNegatives,
  }, { truePositives: 2, falsePositives: 2, falseNegatives: 1 });
  assert.equal(report.combined.precision, 0.5);
  assert.equal(report.combined.recall, 2 / 3);
  assert.ok(Math.abs(report.combined.f1 - 4 / 7) < Number.EPSILON * 2);
});

test('benchmark rejects malformed annotations and unreviewed class names', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'toolsai-detector-invalid-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(path.join(root, 'fixture.jpg'), 'fixture');
  const benchmarkPath = path.join(root, 'benchmark.json');
  writeFileSync(benchmarkPath, JSON.stringify({ images: [{
    file: 'fixture.jpg', annotations: [{ class: 'person', bbox: [0, 0, 10, 10] }],
  }] }));
  await assert.rejects(() => runBenchmark({ benchmarkPath, detect: async () => [] }), /class must be 'face' or 'plate'/);
  writeFileSync(benchmarkPath, JSON.stringify({ images: [{
    file: 'fixture.jpg', annotations: [{ class: 'face', bbox: [0, 0, 0, 10] }],
  }] }));
  await assert.rejects(() => runBenchmark({ benchmarkPath, detect: async () => [] }), /positive size/);
});
