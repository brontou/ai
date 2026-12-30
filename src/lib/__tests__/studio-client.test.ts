import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  fmt,
  formatMinutes,
  hasPayloadChanged,
  jsonSignature,
  parseStages,
  termColor,
} from '../studio-client.ts';

describe('studio-client helpers', () => {
  it('parseStages handles JSON strings, arrays, string items, and garbage safely', () => {
    assert.deepEqual(parseStages('invalid-json'), []);
    assert.deepEqual(parseStages(null), []);
    assert.deepEqual(parseStages(['booting']), [
      { stage: '', message: 'booting', ts: '', progress: 0 },
    ]);
    assert.deepEqual(
      parseStages(JSON.stringify([{ stage: 'scan', message: 'ok', ts: '12:00', progress: 55 }])),
      [{ stage: 'scan', message: 'ok', ts: '12:00', progress: 55 }]
    );
  });

  it('fmt formats seconds as m:ss and clamps invalid or negative values', () => {
    assert.equal(fmt(0), '0:00');
    assert.equal(fmt(-15), '0:00');
    assert.equal(fmt(Number.NaN), '0:00');
    assert.equal(fmt(65), '1:05');
    assert.equal(fmt(125.4), '2:05');
  });

  it('formatMinutes produces clean LTR grouped minutes strings', () => {
    assert.equal(formatMinutes(5502), '5,502 min');
    assert.equal(formatMinutes(0), '0 min');
    assert.equal(formatMinutes(-10), '0 min');
    assert.equal(formatMinutes(12.6), '13 min');
  });

  it('hasPayloadChanged detects identical vs changed polling payloads', () => {
    const first = hasPayloadChanged(null, { count: 3, active: false });
    assert.equal(first.changed, true);

    const same = hasPayloadChanged(first.sig, { count: 3, active: false });
    assert.equal(same.changed, false);
    assert.equal(same.sig, first.sig);

    const updated = hasPayloadChanged(first.sig, { count: 4, active: false });
    assert.equal(updated.changed, true);
    assert.notEqual(updated.sig, jsonSignature({ count: 3, active: false }));
  });

  it('termColor maps line kinds and Gemini/error keywords accurately', () => {
    const base = { id: '1', ts: '12:00', stage: '', msg: 'idle' };
    assert.equal(termColor({ ...base, kind: 'err' }), 'text-red-400');
    assert.equal(termColor({ ...base, kind: 'ok' }), 'text-emerald-400');
    assert.equal(termColor({ ...base, kind: 'cmd' }), 'text-[#ff2d78] font-bold');
    assert.equal(termColor({ ...base, msg: 'Gemini highlight ready' }), 'text-[#ff5fa2]');
    assert.equal(termColor({ ...base, msg: 'Download started via yt-dlp' }), 'text-yellow-400');
  });
});
