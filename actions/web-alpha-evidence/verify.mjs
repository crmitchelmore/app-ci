import { appendFileSync } from 'node:fs';
import { apiReader, commitSha, repositoryName, runAction } from '../release-readback.mjs';

function textList(list, emptyAllowed = false) {
  if (!Array.isArray(list) || (!emptyAllowed && !list.length) ||
      list.some(value => typeof value !== 'string' || !value.trim() || /[\x00-\x1f]/.test(value)) ||
      new Set(list).size !== list.length) throw Error('Expected distinct nonempty names');
  return list;
}

async function workflowEvidence(base, repository, branch, sha, spec, get) {
  if (!/^[\w-]+\.ya?ml$/.test(spec.workflow ?? '')) throw Error('Invalid workflow filename');
  const requiredJobs = textList(spec.jobs);
  const query = new URLSearchParams({ branch, event: 'push', head_sha: sha, per_page: '2' });
  const list = await get(base + '/workflows/' + spec.workflow + '/runs?' + query);
  if (list.total_count === 0 && list.workflow_runs?.length === 0) return { workflow: spec.workflow, pending: true };
  if (list.total_count !== 1 || list.workflow_runs?.length !== 1) throw Error('Expected one matching ' + spec.workflow + ' push run');
  const run = list.workflow_runs[0];
  if (run.repository?.full_name?.toLowerCase() !== repository.toLowerCase() ||
      !Number.isSafeInteger(run.repository.id) || run.repository.id < 1 || run.head_repository?.id !== run.repository.id ||
      run.event !== 'push' || run.head_branch !== branch || run.head_sha !== sha ||
      run.path !== '.github/workflows/' + spec.workflow || !Number.isSafeInteger(run.id) || run.id < 1 ||
      !Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1) throw Error('Run identity does not match the expected candidate');

  const attemptPath = base + '/runs/' + run.id + '/attempts/' + run.run_attempt;
  const jobs = [];
  for (let page = 1; ; page++) {
    const batch = await get(attemptPath + '/jobs?per_page=100&page=' + page);
    if (!Number.isSafeInteger(batch.total_count) || !Array.isArray(batch.jobs)) throw Error('Invalid job list');
    jobs.push(...batch.jobs);
    if (jobs.length === batch.total_count) break;
    if (jobs.length > batch.total_count || batch.jobs.length !== 100) throw Error('Incomplete job list');
  }
  const verified = requiredJobs.map(name => {
    const found = jobs.filter(job => job.name === name);
    const job = found[0];
    if (found.length === 0 && run.status !== 'completed') return null;
    if (found.length !== 1 || job.run_id !== run.id || job.run_attempt !== run.run_attempt ||
        job.head_sha !== sha ||
        !Number.isSafeInteger(job.id) || job.id < 1) throw Error('Missing successful job: ' + name);
    if (job.status !== 'completed' && run.status !== 'completed') return null;
    if (job.status !== 'completed' || job.conclusion !== 'success') throw Error('Required job did not succeed: ' + name);
    return { name, id: job.id, url: 'https://github.com/' + repository + '/actions/runs/' + run.id + '/job/' + job.id };
  });
  // Reruns can start during pagination. Recheck the current attempt before emitting the snapshot.
  const current = await get(base + '/runs/' + run.id);
  if (current.run_attempt !== run.run_attempt || current.head_sha !== sha) throw Error('CI run changed during verification');
  return { workflow: spec.workflow, runId: run.id, attempt: run.run_attempt, repositoryId: run.repository.id, pending: verified.includes(null), jobs: verified.filter(Boolean) };
}

export async function webEvidence({ repository, branch, sha, checks, devices, deployment, team, project }, github, vercel) {
  repositoryName(repository);
  commitSha(sha);
  if (!branch || !Array.isArray(checks) || !checks.length) throw Error('Expected a trusted branch and required workflow jobs');
  textList(checks.map(check => check.workflow));
  textList(devices, true);
  const ci = await Promise.all(checks.map(check => workflowEvidence('/repos/' + repository + '/actions', repository, branch, sha, check, github)));
  const ids = new Set(ci.filter(row => row.repositoryId).map(row => row.repositoryId));
  if (ids.size > 1) throw Error('Inconsistent repository identity');
  const receipt = { schema: 'web-alpha/v1', repository, commit: sha, branch, ci,
    artifact: null, publisher: null, signing: { status: 'not-applicable', reason: 'web deployment' },
    remainingDeviceTests: devices, status: 'ci-verified' };
  if (ci.some(row => row.pending)) return { ...receipt, status: 'pending-ci' };
  if (!deployment) return receipt;
  if (!/^dpl_[a-zA-Z0-9]+$/.test(deployment) || !/^team_[a-zA-Z0-9]+$/.test(team ?? '') ||
      !/^prj_[a-zA-Z0-9]+$/.test(project ?? '')) throw Error('Expected immutable Vercel deployment, team and project IDs');
  const result = await vercel('/v13/deployments/' + deployment + '?teamId=' + team + '&withGitRepoInfo=true');
  const git = result.gitSource;
  if (result.id !== deployment || result.projectId !== project || result.ownerId !== team ||
      result.readyState !== 'READY' || result.target !== null || result.customEnvironment || result.customEnvironmentId ||
      git?.type !== 'github' || git.sha !== sha || String(git.repoId) !== String(ci[0].repositoryId)) {
    throw Error('Vercel did not verify this candidate as a ready preview for the expected project and repository');
  }
  receipt.artifact = { type: 'vercel-deployment', id: deployment };
  receipt.publisher = { provider: 'vercel', team, project, deployment, target: 'preview', state: 'READY' };
  receipt.status = 'preview-verified';
  return receipt;
}

runAction(import.meta.url, async () => {
  const input = key => process.env['INPUT_' + key.toUpperCase()];
  const receipt = await webEvidence({ repository: input('repository'), branch: input('branch'), sha: input('candidate'),
    checks: JSON.parse(input('checks')), devices: JSON.parse(input('device-checks')), deployment: input('vercel-deployment-id'),
    team: input('vercel-team-id'), project: input('vercel-project-id') },
    apiReader('https://api.github.com', input('github-token')), apiReader('https://api.vercel.com', process.env.VERCEL_READ_TOKEN));
  const json = JSON.stringify(receipt);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'receipt=' + json + '\n');
  console.log(json);
});
