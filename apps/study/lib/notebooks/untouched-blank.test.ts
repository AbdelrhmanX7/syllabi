import type { WhiteboardDocument } from '@repo/whiteboard-core';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isUntouchedBlank } from './sync';

const doc = (pages: Array<Record<string, unknown>>) => ({ id: 'p', title: 't', pages }) as unknown as WhiteboardDocument;

test('a PDF page saved as empty paper counts as untouched (it gets its PDF again)', () => {
  assert.equal(isUntouchedBlank(null), true);
  assert.equal(isUntouchedBlank(doc([{ canvasJSON: '' }])), true);
  assert.equal(isUntouchedBlank(doc([{ canvasJSON: '{"objects":[]}' }])), true);
});

test('ink or a PDF page means the board is kept as it is', () => {
  assert.equal(isUntouchedBlank(doc([{ canvasJSON: '{"objects":[{"type":"path"}]}' }])), false);
  assert.equal(isUntouchedBlank(doc([{ canvasJSON: '', pdfAssetId: 'a1' }])), false);
  assert.equal(isUntouchedBlank(doc([{ canvasJSON: '', pdfImageUrl: 'x' }])), false);
  assert.equal(isUntouchedBlank(doc([{ canvasJSON: 'not json' }])), false);
});
