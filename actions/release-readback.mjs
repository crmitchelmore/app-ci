import { pathToFileURL } from 'node:url';

export function repositoryName(value) {
  if (!/^[a-z0-9][a-z0-9-]*\/[a-z0-9_][a-z0-9_.-]*$/i.test(value ?? '')) {
    throw Error('Expected a GitHub owner/repository');
  }
  return value;
}

export function commitSha(value) {
  if (!/^[0-9a-f]{40}$/.test(value ?? '')) throw Error('Expected a full commit SHA');
  return value;
}

export function apiReader(origin, token) {
  return async path => {
    const url = new URL(path, origin);
    if (url.origin !== origin) throw Error('Unexpected API origin');
    const response = await fetch(url, {
      redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { Accept: 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    });
    if (!response.ok) throw Error(url.hostname + url.pathname + ' returned HTTP ' + response.status);
    return response.json();
  };
}

export function runAction(moduleURL, main) {
  if (process.argv[1] && moduleURL === pathToFileURL(process.argv[1]).href) {
    main().catch(error => { console.error(error.message); process.exitCode = 1; });
  }
}
