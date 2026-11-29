import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectUpload, resolveApp, uploadURL, waitForBuild } from '../actions/wait-for-ios-build/wait.mjs';

const target = { app: '123', version: '1.2.3', build: '47' };
function document(state = 'COMPLETE', processingState = 'VALID') {
  return {
    data: [{ type: 'buildUploads', attributes: {
      platform: 'IOS', cfBundleShortVersionString: '1.2.3', cfBundleVersion: '47',
      state: { state, errors: [{ code: 'ITMS-00000' }] },
    }, relationships: { build: { data: { type: 'builds', id: 'example-id' } } } }],
    included: [{ type: 'builds', id: 'example-id', attributes: { version: '47', processingState } }],
  };
}

test('asks for the exact app, version, build and platform, and its linked build', () => {
  const url = uploadURL(target);
  assert.equal(url.origin + url.pathname, 'https://api.appstoreconnect.apple.com/v1/apps/123/buildUploads');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    'filter[platform]': 'IOS', 'filter[cfBundleShortVersionString]': '1.2.3',
    'filter[cfBundleVersion]': '47', sort: '-uploadedDate', limit: '1', include: 'build',
  });
});

test('only a complete upload and its own valid build can reach distribution', () => {
  assert.equal(inspectUpload(document(), target).id, 'example-id');
  for (const input of [{ data: [] }, document('AWAITING_UPLOAD'), document('PROCESSING'), document('COMPLETE', 'PROCESSING')]) {
    assert.equal(inspectUpload(input, target).id, undefined);
  }
  const stale = document();
  stale.included[0].id = 'other-id';
  assert.equal(inspectUpload(stale, target).id, undefined);
  assert.throws(() => inspectUpload(document(), { ...target, build: '48' }), /different upload/);
  assert.throws(() => inspectUpload(document('FAILED'), target), /ITMS-00000/);
  assert.throws(() => inspectUpload(document('COMPLETE', 'INVALID'), target), /INVALID/);
  assert.throws(() => inspectUpload(document('UNKNOWN'), target), /Unknown upload state/);
});

test('retries rate limits, transient failures and pending results with fresh authorization', async () => {
  const response = value => ({ ok: true, json: async () => value });
  const inputs = [new TypeError('offline'), { status: 429 }, { status: 503 }, response({ data: [] }), response(document())];
  let calls = 0;
  const pauses = [];
  const id = await waitForBuild(target, () => String(calls + 1), {
    attempts: inputs.length, pause: async ms => pauses.push(ms), report() {},
    request: async (_url, options) => {
      assert.equal(options.headers.Authorization, `Bearer ${++calls}`);
      const next = inputs[calls - 1];
      if (next instanceof Error) throw next;
      return next;
    },
  });
  assert.equal(id, 'example-id');
  assert.deepEqual(pauses, [60000, 60000, 60000, 60000]);
});

test('fails closed on permission errors, rejected uploads and timeout', async () => {
  for (const [reply, message] of [
    [{ status: 403 }, /403/], [{ ok: true, json: async () => document('FAILED') }, /ITMS-00000/],
    [{ ok: true, json: async () => ({ data: [] }) }, /Timed out/],
  ]) {
    await assert.rejects(waitForBuild(target, () => 'example', {
      request: async () => reply, attempts: 1, report() {},
    }), message);
  }
});

test('resolves exactly one matching bundle and refuses incomplete identity evidence', async () => {
  const row = (id, bundleId) => ({ id, type: 'apps', attributes: { bundleId } });
  const match = row('123', 'example.app');
  const other = row('456', 'example.app.alpha');
  const response = data => async () => ({ ok: true, json: async () => data });
  const resolve = data => resolveApp('', 'example.app', () => 'example', response(data));
  assert.equal(await resolve({ data: [other, match] }), '123');
  for (const data of [{ data: [other] }, { data: [match, match] }, { data: [match], links: { next: 'more' } }]) {
    await assert.rejects(resolve(data), /one exact/);
  }
  await assert.rejects(resolveApp('123', 'example.app'), /exactly one/);
  await assert.rejects(resolveApp('', ''), /exactly one/);
});
