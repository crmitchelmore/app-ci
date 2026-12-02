import test from 'node:test';
import assert from 'node:assert/strict';
import { webEvidence } from '../actions/web-alpha-evidence/verify.mjs';
import { checkProduction } from '../actions/check-production-environment/check.mjs';

const sha = 'a'.repeat(40);
const repo = 'example/app';
const options = { repository: repo, sha, branch: 'main', checks: [{workflow:'ci.yml', jobs:['web']}], devices:['Test Safari on a phone'] };
const run = {status:'completed',id:12, run_attempt:2, event:'push', head_sha:sha, head_branch:'main', path:'.github/workflows/ci.yml',
  repository:{full_name:repo,id:23}, head_repository:{id:23}};
const job = {id:3, run_id:12, run_attempt:2, head_sha:sha, name:'web', status:'completed', conclusion:'success'};
const preview = {id:'dpl_A',projectId:'prj_B',ownerId:'team_C',readyState:'READY',target:null,gitSource:{type:'github',sha,repoId:23}};
const target = {...options,deployment:preview.id,project:preview.projectId,team:preview.ownerId};

function github({ candidate = run, jobs = [job], count = 1, current = candidate } = {}) {
  return async path => {
    if (path.includes('/workflows/ci.yml/runs?')) return { total_count:count, workflow_runs:[candidate] };
    if (path.includes('/attempts/2/jobs?')) return {total_count:jobs.length,jobs};
    if (path.endsWith('/runs/12')) return current;
    throw Error('Unexpected request');
  };
}

test('records the exact job and outstanding device tests without claiming publication', async () => {
  const result = await webEvidence(options, github());
  assert.equal(result.status, 'ci-verified');
  assert.equal(result.publisher, null);
  assert.equal(result.artifact, null);
  assert.equal(result.signing.status, 'not-applicable');
  assert.equal(result.ci[0].attempt, 2);
  assert.deepEqual(result.remainingDeviceTests, options.devices);
});

test('refuses unrelated runs, stale attempts, skipped jobs and incomplete or ambiguous evidence', async () => {
  for (const change of [{candidate:{...run,head_sha:'b'.repeat(40)}},{candidate:{...run,head_repository:{id:99}}},
    {candidate:{...run,event:'pull_request'}},{candidate:{...run,path:'.github/workflows/other.yml'}},{count:2},
    {jobs:[{...job,conclusion:'skipped'}]},{jobs:[{...job,run_attempt:1}]},{jobs:[job,job]},
    {jobs:[]},{current:{...run,run_attempt:3}}]) {
    await assert.rejects(webEvidence(options, github(change)));
  }
});

test('verifies only a ready preview bound to this provider, repository, project and SHA', async () => {
  const r = await webEvidence(target, github(), async path => {
    const url = new URL(path, 'https://api.vercel.com');
    assert.equal(url.pathname, '/v13/deployments/' + preview.id);
    assert.equal(url.searchParams.get('teamId'), preview.ownerId);
    return url.searchParams.get('withGitRepoInfo') === 'true' ? preview : {...preview, gitSource: undefined};
  });
  assert.equal(r.artifact.id, preview.id);
  assert.equal(r.status, 'preview-verified');
  for (const changes of [{target:'production'},{readyState:'BUILDING'},{id:'dpl_other'},{projectId:'prj_other'},
    {ownerId:'team_other'},{customEnvironmentId:'env_other'},{customEnvironment:{id:'env_other'}},{gitSource:null},{gitSource:{...preview.gitSource,repoId:45}},
    {gitSource:{...preview.gitSource,sha:'b'.repeat(40)}}]) {
    await assert.rejects(webEvidence(target, github(), async () => ({...preview,...changes})));
  }
});

const promotion = { repository:repo,event:'workflow_dispatch',ref:'refs/heads/main',sha,candidate:sha,reviewerIds:[42] };
const reviewer = {type:'User',reviewer:{type:'User',id:42}};
const rule = {type:'required_reviewers',prevent_self_review:true,reviewers:[reviewer]};
const env = {name:'web-production',can_admins_bypass:false,protection_rules:[rule],
  deployment_branch_policy:{protected_branches:false,custom_branch_policies:true}};
const branch = {name:'main',protected:true,commit:{sha}};
const policies = {total_count:1,branch_policies:[{type:'branch',name:'main'}]};
function settings(e = env, p = policies, b = branch) {
  return async path => {
    if (path.endsWith('/environments/web-production')) return e;
    if (path.endsWith('/branches/main')) return b;
    if (path.includes('/deployment-branch-policies?')) return p;
    throw Error('Unexpected request');
  };
}
test('admits only an explicitly dispatched candidate with verified production controls', async () => {
  await checkProduction(promotion, settings());
  for (const change of [{event:'push'},{ref:'refs/tags/main'},{candidate:'b'.repeat(40)},{reviewerIds:[]}]) {
    await assert.rejects(checkProduction({...promotion,...change}, settings()));
  }
  for (const e of [{...env,can_admins_bypass:true},{...env,can_admins_bypass:undefined},{...env,protection_rules:[]},
    {...env,protection_rules:[{...rule,prevent_self_review:false}]},{...env,protection_rules:[{...rule,reviewers:[reviewer,{type:'User',reviewer:{type:'Bot',id:42}}]}]},
    {...env,protection_rules:[{...rule,reviewers:[reviewer,{type:'User',reviewer:{type:'User',id:99}}]}]}]) {
    await assert.rejects(checkProduction(promotion,settings(e)));
  }
  for (const p of [{total_count:2,branch_policies:policies.branch_policies},{total_count:1,branch_policies:[{type:'tag',name:'main'}]},
    {total_count:1,branch_policies:[{type:'branch',name:'*'}]}]) {
    await assert.rejects(checkProduction(promotion,settings(env,p)));
  }
  await assert.rejects(checkProduction(promotion,settings(env,policies,{...branch,protected:false})));
  await assert.rejects(checkProduction(promotion,settings(env,policies,{...branch,commit:{sha:'b'.repeat(40)}})));
  await assert.rejects(checkProduction(promotion,async () => { throw Error('HTTP 404'); }));
});

test('early peer workflow completion reports pending without dispatching another build', async () => {
  const absent = await webEvidence(options, async () => ({total_count:0,workflow_runs:[]}));
  assert.equal(absent.status, 'pending-ci');
  const pending = await webEvidence(options, github({candidate:{...run,status:'in_progress'},jobs:[{...job,status:'queued',conclusion:null}]}));
  assert.equal(pending.status, 'pending-ci');
  assert.equal(pending.artifact, null);
});
