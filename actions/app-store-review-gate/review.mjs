import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { tokenProvider } from '../wait-for-ios-build/wait.mjs';

const origin = 'https://api.appstoreconnect.apple.com';
const stages = new Map([
  ['PREPARE_FOR_SUBMISSION', 'editable'], ['READY_FOR_REVIEW', 'editable'],
  ['IN_REVIEW', 'submitted'], ['WAITING_FOR_REVIEW', 'submitted'],
  ['PENDING_APPLE_RELEASE', 'approved'], ['PENDING_DEVELOPER_RELEASE', 'approved'],
  ['PROCESSING_FOR_DISTRIBUTION', 'approved'], ['PROCESSING_FOR_APP_STORE', 'approved'],
  ['READY_FOR_DISTRIBUTION', 'released'], ['READY_FOR_SALE', 'released'],
]);
const historical = new Set(['REPLACED_WITH_NEW_VERSION', 'DEVELOPER_REMOVED_FROM_SALE', 'REMOVED_FROM_SALE']);
const rejected = new Set(['REJECTED', 'METADATA_REJECTED', 'DEVELOPER_REJECTED', 'INVALID_BINARY']);
const number = /^\d+(?:\.\d+){0,2}$/;

export async function reviewGate({ app, platform, version, build, require: requirement, recoverDraft = false }, get) {
  if (!/^\d+$/.test(app) || !['IOS', 'MAC_OS', 'TV_OS', 'VISION_OS'].includes(platform) ||
      !number.test(version) || !number.test(build) || !['preflight', 'submitted', 'approved'].includes(requirement)) {
    throw Error('Expected an app ID, platform, numeric version and build, and a review gate requirement');
  }
  const path = `/v1/apps/${app}/appStoreVersions`;
  const query = new URLSearchParams({ 'filter[platform]': platform, limit: 200 });
  let next = new URL(`${path}?${query}`, origin);
  const seen = new Set(), versions = [];
  while (next) {
    if (next.origin !== origin || next.pathname !== path || seen.has(next.href)) throw Error('Invalid Apple version pagination');
    seen.add(next.href);
    const page = await get(next);
    if (!Array.isArray(page.data)) throw Error('Missing Apple version collection');
    for (const row of page.data) {
      const a = row.attributes;
      if (row.type !== 'appStoreVersions' || !/^[a-zA-Z0-9-]+$/.test(row.id ?? '') ||
          a?.platform !== platform || !number.test(a?.versionString) || !(a.appVersionState || a.appStoreState)) {
        throw Error('Invalid Apple version identity or state');
      }
      versions.push({ id: row.id, version: a.versionString, state: a.appVersionState || a.appStoreState });
    }
    next = page.links?.next ? new URL(page.links.next, origin) : null;
  }
  const matches = versions.filter(row => row.version === version);
  if (matches.length > 1) throw Error(`Ambiguous ${platform} ${version} records`);
  const target = matches[0], stage = target && stages.get(target.state);
  const canRecover = recoverDraft === true && requirement === 'preflight';
  if (target && !stage && !(canRecover && rejected.has(target.state))) {
    throw Error(`${platform} ${version}: ${target.state}; reconcile in App Store Connect before retrying`);
  }

  if (!target || stage === 'editable' || rejected.has(target.state)) {
    if (requirement !== 'preflight') throw Error(`${platform} ${version} (${build}): ${target?.state ?? 'no version'}; no submission verified`);
    const others = versions.filter(row => row !== target && stages.get(row.state) !== 'released' && !historical.has(row.state));
    const other = others[0];
    if (other && !(canRecover && !target && others.length === 1 &&
        (other.state === 'PREPARE_FOR_SUBMISSION' || rejected.has(other.state)))) {
      throw Error(`${platform} ${version} (${build}) blocked by ${other.version}: ${other.state}; leave that version in place`);
    }
    const draft = target ?? other;
    if (draft && rejected.has(draft.state)) {
      const old = (await get(new URL(`/v1/appStoreVersions/${draft.id}/build`, origin))).data;
      if (old?.type !== 'builds' || !old.id || !number.test(old.attributes?.version) || old.attributes.version === build) {
        throw Error(`${draft.version}: ${draft.state}; cannot verify a different corrected build`);
      }
    }
    return { stage: 'editable', state: draft?.state ?? 'NO_VERSION' };
  }
  const attached = (await get(new URL(`/v1/appStoreVersions/${target.id}/build`, origin))).data;
  if (attached?.type !== 'builds' || attached.attributes?.version !== build || !attached.id) {
    throw Error(`${platform} ${version}: ${target.state}, but attached build is ${attached?.attributes?.version ?? 'unverified'}, not ${build}`);
  }
  if (requirement === 'approved' && stage === 'submitted') {
    throw Error(`${platform} ${version} (${build}): ${target.state}; Apple has not approved this build`);
  }
  return { stage, state: target.state, buildId: attached.id };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const env = process.env, token = tokenProvider(env);
    const target = { app: env['INPUT_APP-ID'], platform: env.INPUT_PLATFORM, version: env.INPUT_VERSION,
      build: env.INPUT_BUILD, require: env.INPUT_REQUIRE, recoverDraft: env['INPUT_RECOVER-DRAFT'] === 'true' };
    const result = await reviewGate(target, async url => {
      const response = await fetch(url, { headers: { Authorization: `Bearer ${token()}` },
        signal: AbortSignal.timeout(30000), redirect: 'error' });
      if (!response.ok) throw Error(`Apple review lookup HTTP ${response.status}`);
      return response.json();
    });
    console.log(`${target.platform} ${target.version} (${target.build}): ${result.state} [${result.stage}]${result.buildId ? `; Apple build ${result.buildId}` : ''}`);
    appendFileSync(env.GITHUB_OUTPUT, `stage=${result.stage}\n`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
