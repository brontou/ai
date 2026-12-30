import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GLOBAL_SLOTS,
  SLOT_HOURS_UTC,
  computeGlobalSlots,
  extractKickClipId,
  filterEligibleMainClips,
  getAudienceSlotMeta,
  isQuotaExceededError,
  isYassplaystvSource,
} from '../autoschedule-rules';

test('global slots expose 3 daily peak windows (13, 17, 21 UTC)', () => {
  assert.deepEqual(SLOT_HOURS_UTC, [13, 17, 21]);
  assert.equal(GLOBAL_SLOTS.length, 3);
  assert.equal(getAudienceSlotMeta(13)?.shortTag, 'MENA/EU');
  assert.equal(getAudienceSlotMeta(17)?.shortTag, 'Prime');
  assert.equal(getAudienceSlotMeta(21)?.shortTag, 'US/MENA');
  assert.equal(getAudienceSlotMeta(8), null);
});

test('isYassplaystvSource strictly checks creator provenance', () => {
  assert.equal(isYassplaystvSource('https://kick.com/yassplaystv/clips/clip_01M8MBW51EBEQW3A58A1ZNGY3S', 'clip.mp4'), true);
  assert.equal(isYassplaystvSource('https://kick.com/yassplaystv/videos/01a23d54-17b8-74d8-a79a-b97503e3713c', 'vod.mp4'), true);
  assert.equal(isYassplaystvSource('https://kick.com/davyjones/clips/clip_01M8MBW51EBEQW3A58A1ZNGY3S', 'clip.mp4'), false);
  assert.equal(isYassplaystvSource(null, 'other_creator.mp4'), false);
  assert.equal(isYassplaystvSource('https://youtube.com/watch?v=abc', 'random.mp4'), false);
});

test('extractKickClipId extracts Kick clip identifiers cleanly', () => {
  assert.equal(
    extractKickClipId('https://kick.com/yassplaystv/clips/clip_01M8CZ94K45C80BVY7QV9B277S'),
    'clip_01M8CZ94K45C80BVY7QV9B277S'
  );
  assert.equal(extractKickClipId('kick_clip_01M8MPSJMW98DBEV7N45N0XVRY.mp4'), 'clip_01M8MPSJMW98DBEV7N45N0XVRY');
  assert.equal(extractKickClipId('https://kick.com/yassplaystv/videos/01a23d54-17b8'), null);
});

test('computeGlobalSlots skips past/lead slots and prevents double-booking', () => {
  const now = Date.parse('2026-12-26T12:55:00.000Z'); // 13:00 is only 5m away (<10m lead)
  const booked = Date.parse('2026-12-26T17:00:00.000Z');
  const slots = computeGlobalSlots({
    count: 4,
    takenMs: [booked],
    nowMs: now,
    horizonDays: 4,
    minLeadMinutes: 10,
  });
  assert.deepEqual(
    slots.map((d) => d.toISOString()),
    [
      '2026-12-26T21:00:00.000Z',
      '2026-12-27T13:00:00.000Z',
      '2026-12-27T17:00:00.000Z',
      '2026-12-27T21:00:00.000Z',
    ]
  );
});

test('computeGlobalSlots caps at horizonDays * 3 slots', () => {
  const now = Date.parse('2026-12-26T00:00:00.000Z');
  const slots = computeGlobalSlots({ count: 20, takenMs: [], nowMs: now, horizonDays: 4 });
  assert.equal(slots.length, 12);
});

test('filterEligibleMainClips enforces yassplaystv, excludes published, rejected, censored, and duplicates', () => {
  const candidates = [
    {
      id: 'ok1',
      videoId: 'v1',
      startSec: 0,
      score: 95,
      status: 'approved',
      youtubeId: null,
      scheduledAt: null,
      video: { sourceUrl: 'https://kick.com/yassplaystv/clips/clip_01M8CZ94K45C80BVY7QV9B277S', filename: 'a.mp4' },
    },
    {
      id: 'dup_kick_in_batch',
      videoId: 'v2',
      startSec: 0,
      score: 94,
      status: 'approved',
      youtubeId: null,
      scheduledAt: null,
      video: { sourceUrl: 'https://kick.com/yassplaystv/clips/clip_01M8CZ94K45C80BVY7QV9B277S', filename: 'a2.mp4' },
    },
    {
      id: 'other_creator',
      videoId: 'v3',
      startSec: 0,
      score: 99,
      status: 'approved',
      youtubeId: null,
      scheduledAt: null,
      video: { sourceUrl: 'https://kick.com/davyjones/clips/clip_01M999999999999999999999', filename: 'dj.mp4' },
    },
    {
      id: 'censored',
      videoId: 'v4',
      startSec: 0,
      score: 88,
      status: 'approved',
      youtubeId: null,
      scheduledAt: null,
      video: { sourceUrl: 'https://kick.com/yassplaystv/clips/clip_01M8HZW999SPPEATQ0MGVQSBH9', filename: 'nsfw.mp4' },
    },
    {
      id: 'already_pub_kick',
      videoId: 'v5',
      startSec: 0,
      score: 98,
      status: 'approved',
      youtubeId: null,
      scheduledAt: null,
      video: { sourceUrl: 'https://kick.com/yassplaystv/clips/clip_01M8AC67SX4V5S5X30P6M79YX8', filename: 'long.mp4' },
    },
    {
      id: 'dup_stamp',
      videoId: 'v_vod',
      startSec: 121,
      score: 92,
      status: 'approved',
      youtubeId: null,
      scheduledAt: null,
      video: { sourceUrl: 'https://kick.com/yassplaystv/videos/01a23d54', filename: 'vod.mp4' },
    },
    {
      id: 'ok2',
      videoId: 'v6',
      startSec: 0,
      score: 90,
      status: 'approved',
      youtubeId: null,
      scheduledAt: null,
      video: { sourceUrl: 'https://kick.com/yassplaystv/clips/clip_01M8MBW51EBEQW3A58A1ZNGY3S', filename: 'yess.mp4' },
    },
    {
      id: 'rejected',
      videoId: 'v7',
      startSec: 0,
      score: 97,
      status: 'rejected',
      youtubeId: null,
      scheduledAt: null,
      video: { sourceUrl: 'https://kick.com/yassplaystv/clips/clip_01M8CYSW89KX45SKN5VWJTV35B', filename: '12.mp4' },
    },
  ];

  const published = [
    { videoId: 'v_vod', startSec: 120, sourceUrl: 'https://kick.com/yassplaystv/videos/01a23d54', filename: 'vod.mp4' },
  ];

  const filtered = filterEligibleMainClips(candidates, published);
  assert.deepEqual(
    filtered.map((c) => c.id),
    ['ok1', 'ok2']
  );
});

test('isQuotaExceededError matches known YouTube daily upload limit messages', () => {
  assert.equal(isQuotaExceededError('The user has exceeded the number of videos they may upload.'), true);
  assert.equal(isQuotaExceededError('uploadLimitExceeded: daily limit reached'), true);
  assert.equal(isQuotaExceededError('Network timeout'), false);
});
