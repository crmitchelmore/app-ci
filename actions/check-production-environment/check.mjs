import { apiReader, commitSha, repositoryName, runAction } from '../release-readback.mjs';

export async function checkProduction({ repository, event, ref, sha, candidate, reviewerIds }, get) {
  repositoryName(repository);
  commitSha(candidate);
  if (event !== 'workflow_dispatch' || ref !== 'refs/heads/main' || sha !== candidate) {
    throw Error('Promotion requires an explicit dispatch on main for its exact commit');
  }
  if (!Array.isArray(reviewerIds) || !reviewerIds.length ||
      reviewerIds.some(id => !Number.isSafeInteger(id) || id < 1) || new Set(reviewerIds).size !== reviewerIds.length) {
    throw Error('Expected vetted human reviewer IDs in trusted workflow configuration');
  }
  const base = '/repos/' + repository;
  const envPath = base + '/environments/web-production';
  const [environment, branch] = await Promise.all([get(envPath), get(base + '/branches/main')]);
  if (branch.name !== 'main' || branch.protected !== true || branch.commit?.sha !== candidate) throw Error('Protected main must still match the candidate');
  if (environment.name !== 'web-production' || environment.can_admins_bypass !== false) throw Error('Production must disallow administrator bypass');
  const rules = environment.protection_rules;
  if (!Array.isArray(rules)) throw Error('Missing environment protections');
  const reviewers = rules.filter(rule => rule.type === 'required_reviewers');
  if (reviewers.length !== 1 || reviewers[0].prevent_self_review !== true) throw Error('Independent deployment review is required');
  const eligible = reviewers[0].reviewers;
  if (!Array.isArray(eligible) || !eligible.length || eligible.some(({type, reviewer}) =>
    type !== 'User' || reviewer?.type !== 'User' || !reviewerIds.includes(reviewer.id))) {
    throw Error('Every eligible reviewer must be a vetted human account');
  }
  if (environment.deployment_branch_policy?.custom_branch_policies !== true ||
      environment.deployment_branch_policy?.protected_branches !== false) throw Error('Production must select main explicitly');
  const policies = await get(envPath + '/deployment-branch-policies?per_page=100');
  const [policy] = policies.branch_policies ?? [];
  if (policies.total_count !== 1 || policies.branch_policies?.length !== 1 ||
      policy.type !== 'branch' || policy.name !== 'main') throw Error('Production must allow only the main branch');
}

runAction(import.meta.url, async () => {
  const e = process.env;
  await checkProduction({ repository: e.GITHUB_REPOSITORY, event: e.GITHUB_EVENT_NAME, ref: e.GITHUB_REF,
    sha: e.GITHUB_SHA, candidate: e.INPUT_CANDIDATE, reviewerIds: JSON.parse(e['INPUT_REVIEWER-IDS']) },
    apiReader('https://api.github.com', e['INPUT_GITHUB-TOKEN']));
  console.log('Production environment configuration verified. Independent approval happens on the environment job.');
});
