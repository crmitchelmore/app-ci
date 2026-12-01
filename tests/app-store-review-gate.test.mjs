import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewGate } from '../actions/app-store-review-gate/review.mjs';

const candidate = { app: '123', platform: 'IOS', version: '2.0', build: '12', require: 'preflight' };
const row = (versionString, appVersionState) => ({ type: 'appStoreVersions', id: 'v1',
  attributes: { platform: 'IOS', versionString, appVersionState } });
function lookup(pages, attached = '12') {
  return async url => {
    if (url.pathname === '/v1/appStoreVersions/v1/build') {
      return { data: { type: 'builds', id: 'b1', attributes: { version: attached } } };
    }
    assert.equal(url.pathname, '/v1/apps/123/appStoreVersions');
    return pages.shift();
  };
}
test('never attempts a successor over an in-flight version, including later pages', async () => {
  const get = lookup([{ data: [row('1.0', 'READY_FOR_DISTRIBUTION')], links: { next: '/v1/apps/123/appStoreVersions?cursor=2' } },
    { data: [row('1.1', 'WAITING_FOR_REVIEW')] }]);
  await assert.rejects(reviewGate(candidate, get), /blocked by 1.1: WAITING_FOR_REVIEW/);
});
test('a published predecessor permits preparation, not a submission or approval receipt', async () => {
  const get = () => lookup([{ data: [row('1.0', 'READY_FOR_DISTRIBUTION')] }]);
  assert.equal((await reviewGate(candidate, get())).stage, 'editable');
  await assert.rejects(reviewGate({ ...candidate, require: 'submitted' }, get()), /no submission verified/);
});
test('Apple must attach the exact build to the version even on an idempotent retry', async () => {
  await assert.rejects(reviewGate(candidate, lookup([{ data: [row('2.0', 'IN_REVIEW')] }], '11')), /not 12/);
  const read = () => lookup([{ data: [row('2.0', 'IN_REVIEW')] }]);
  assert.equal((await reviewGate({ ...candidate, require: 'submitted' }, read())).buildId, 'b1');
  await assert.rejects(reviewGate({ ...candidate, require: 'approved' }, read()), /not approved/);
});
test('approved but awaiting release is distinct from released', async () => {
  for (const [state, expected] of [['PENDING_DEVELOPER_RELEASE', 'approved'], ['READY_FOR_DISTRIBUTION', 'released']]) {
    assert.equal((await reviewGate({ ...candidate, require: 'approved' }, lookup([{ data: [row('2.0', state)] }]))).stage, expected);
  }
});
test('a rejection or ambiguous identity cannot pass preflight', async () => {
  await assert.rejects(reviewGate(candidate, lookup([{ data: [row('2.0', 'REJECTED')] }])), /REJECTED/);
  await assert.rejects(reviewGate(candidate, lookup([{ data: Array(2).fill(row('2.0', 'READY_FOR_REVIEW')) }])), /Ambiguous/);
  await assert.rejects(reviewGate(candidate, lookup([{ data: [], links: { next: 'https://example.com' } }])), /pagination/);
});
