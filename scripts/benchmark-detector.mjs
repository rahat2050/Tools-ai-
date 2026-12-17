#!/usr/bin/env node
/**
 * Evaluate a face/plate detector adapter against an externally supplied,
 * licensed bounding-box benchmark. No image dataset or model is bundled here.
 *
 * Dataset JSON:
 *   {"images":[{"file":"images/a.jpg","annotations":[
 *     {"class":"face","bbox":[x,y,width,height]}
 *   ]}]}
 *
 * Adapter module (ESM): export async function detect(imagePath, entry) {
 *   return [{class:'face'|'plate', bbox:[x,y,width,height], score?:0..1}];
 * }
 *
 * Usage: node scripts/benchmark-detector.mjs --benchmark data.json --adapter detector.mjs
 * Optional release gates: --min-face-recall 0.95 --min-plate-recall 0.90
 * A benchmark run is meaningful only when the dataset's license, provenance,
 * consent/usage rights, population coverage and annotations have been reviewed.
 */
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const CLASSES = ['face', 'plate'];

function fail(message) {
  throw new Error(message);
}

function parseArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) fail(`unexpected argument: ${arg}`);
    const key = arg.slice(2);
    const value = argv[++i];
    if (!value || value.startsWith('--')) fail(`missing value for --${key}`);
    if (key === 'benchmark' || key === 'adapter') options[key] = value;
    else if (key === 'iou' || key === 'min-face-recall' || key === 'min-plate-recall') {
      const n = Number(value);
      if (!Number.isFinite(n) || n < 0 || n > 1) fail(`--${key} must be between 0 and 1`);
      options[key] = n;
    } else fail(`unknown option: --${key}`);
  }
  if (!options.benchmark || !options.adapter) fail('usage: --benchmark DATA.json --adapter detector.mjs');
  options.iou ??= 0.5;
  return options;
}

function validateBox(box, context) {
  if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0) {
    fail(`${context}: bbox must be [x,y,width,height] with finite coordinates and positive size`);
  }
  return box;
}

function validateClass(label, context) {
  if (!CLASSES.includes(label)) fail(`${context}: class must be 'face' or 'plate'`);
  return label;
}

export function intersectionOverUnion(a, b) {
  const left = Math.max(a[0], b[0]);
  const top = Math.max(a[1], b[1]);
  const right = Math.min(a[0] + a[2], b[0] + b[2]);
  const bottom = Math.min(a[1] + a[3], b[1] + b[3]);
  const intersection = Math.max(0, right - left) * Math.max(0, bottom - top);
  const union = a[2] * a[3] + b[2] * b[3] - intersection;
  return union > 0 ? intersection / union : 0;
}

/** Maximum-cardinality one-to-one matching at the configured IoU threshold. */
export function matchDetections(groundTruth, predictions, threshold = 0.5) {
  const edges = groundTruth.map((truth) => predictions
    .map((prediction, index) => ({ index, iou: intersectionOverUnion(truth.bbox, prediction.bbox) }))
    .filter(({ iou }) => iou >= threshold)
    .sort((a, b) => b.iou - a.iou));
  const matchedPrediction = new Array(predictions.length).fill(-1);
  const assign = (truthIndex, seen) => {
    for (const { index } of edges[truthIndex]) {
      if (seen[index]) continue;
      seen[index] = true;
      if (matchedPrediction[index] === -1 || assign(matchedPrediction[index], seen)) {
        matchedPrediction[index] = truthIndex;
        return true;
      }
    }
    return false;
  };
  let truePositives = 0;
  for (let i = 0; i < groundTruth.length; i++) {
    if (assign(i, new Array(predictions.length).fill(false))) truePositives++;
  }
  return { truePositives, falsePositives: predictions.length - truePositives, falseNegatives: groundTruth.length - truePositives };
}

function summarize(counts) {
  const precision = counts.truePositives + counts.falsePositives
    ? counts.truePositives / (counts.truePositives + counts.falsePositives) : 0;
  const recall = counts.truePositives + counts.falseNegatives
    ? counts.truePositives / (counts.truePositives + counts.falseNegatives) : 0;
  return {
    ...counts,
    precision,
    recall,
    f1: precision + recall ? 2 * precision * recall / (precision + recall) : 0,
  };
}

export async function runBenchmark({ benchmarkPath, adapterPath, iouThreshold = 0.5, detect }) {
  const datasetFile = path.resolve(benchmarkPath);
  const dataset = JSON.parse(readFileSync(datasetFile, 'utf8'));
  if (!dataset || !Array.isArray(dataset.images) || dataset.images.length === 0) fail('benchmark must contain a non-empty images array');
  const detector = detect || (await import(pathToFileURL(path.resolve(adapterPath)).href)).detect;
  if (typeof detector !== 'function') fail('detector adapter must export an async or sync detect(imagePath, entry) function');

  const counts = Object.fromEntries(CLASSES.map((label) => [label, { truePositives: 0, falsePositives: 0, falseNegatives: 0 }]));
  for (let i = 0; i < dataset.images.length; i++) {
    const entry = dataset.images[i];
    if (!entry || typeof entry.file !== 'string' || !entry.file.trim()) fail(`images[${i}]: file path is required`);
    if (!Array.isArray(entry.annotations)) fail(`images[${i}]: annotations must be an array (use [] for a negative image)`);
    const imagePath = path.resolve(path.dirname(datasetFile), entry.file);
    try { if (!statSync(imagePath).isFile()) fail(`images[${i}]: not a file: ${entry.file}`); }
    catch (error) { if (error.message.startsWith(`images[${i}]`)) throw error; fail(`images[${i}]: image not found: ${entry.file}`); }

    const truths = Object.fromEntries(CLASSES.map((label) => [label, []]));
    for (let j = 0; j < entry.annotations.length; j++) {
      const annotation = entry.annotations[j];
      const label = validateClass(annotation?.class, `images[${i}].annotations[${j}]`);
      truths[label].push({ bbox: validateBox(annotation.bbox, `images[${i}].annotations[${j}]`) });
    }
    const predictions = await detector(imagePath, entry);
    if (!Array.isArray(predictions)) fail(`detector result for ${entry.file} must be an array`);
    const grouped = Object.fromEntries(CLASSES.map((label) => [label, []]));
    for (let j = 0; j < predictions.length; j++) {
      const prediction = predictions[j];
      const label = validateClass(prediction?.class, `detections for ${entry.file}[${j}]`);
      if (prediction.score !== undefined && (!Number.isFinite(prediction.score) || prediction.score < 0 || prediction.score > 1)) {
        fail(`detections for ${entry.file}[${j}]: score must be between 0 and 1`);
      }
      grouped[label].push({ bbox: validateBox(prediction.bbox, `detections for ${entry.file}[${j}]`) });
    }
    for (const label of CLASSES) {
      const result = matchDetections(truths[label], grouped[label], iouThreshold);
      for (const key of Object.keys(result)) counts[label][key] += result[key];
    }
  }
  const byClass = Object.fromEntries(CLASSES.map((label) => [label, summarize(counts[label])]));
  const combined = summarize(CLASSES.reduce((sum, label) => {
    for (const key of Object.keys(sum)) sum[key] += counts[label][key];
    return sum;
  }, { truePositives: 0, falsePositives: 0, falseNegatives: 0 }));
  return { images: dataset.images.length, iouThreshold, byClass, combined };
}

function formatMetric(metric) {
  const pct = (value) => `${(value * 100).toFixed(2)}%`;
  return `TP ${metric.truePositives} · FP ${metric.falsePositives} · FN ${metric.falseNegatives} · precision ${pct(metric.precision)} · recall ${pct(metric.recall)} · F1 ${pct(metric.f1)}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    if (process.argv.includes('--help') || process.argv.includes('-h')) {
      console.log('Usage: node scripts/benchmark-detector.mjs --benchmark DATA.json --adapter detector.mjs [--iou 0.5] [--min-face-recall 0.95] [--min-plate-recall 0.95]');
      process.exit(0);
    }
    const options = parseArgs(process.argv.slice(2));
    const report = await runBenchmark({
      benchmarkPath: options.benchmark,
      adapterPath: options.adapter,
      iouThreshold: options.iou,
    });
    console.log(`Benchmark: ${report.images} images · IoU threshold ${report.iouThreshold}`);
    for (const label of CLASSES) console.log(`${label}: ${formatMetric(report.byClass[label])}`);
    console.log(`combined: ${formatMetric(report.combined)}`);
    let failed = false;
    for (const [option, label] of [['min-face-recall', 'face'], ['min-plate-recall', 'plate']]) {
      if (options[option] !== undefined && report.byClass[label].recall < options[option]) {
        console.error(`FAIL ${label} recall ${report.byClass[label].recall.toFixed(4)} is below required ${options[option].toFixed(4)}`);
        failed = true;
      }
    }
    if (failed) process.exitCode = 1;
    else console.log('PASS benchmark thresholds');
  } catch (error) {
    console.error(`FAIL benchmark: ${error.message}`);
    process.exitCode = 1;
  }
}
