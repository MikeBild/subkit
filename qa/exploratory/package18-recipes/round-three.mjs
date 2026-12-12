const stripeTarget = { id: 'ch_qa_selected', amount: 1099, amount_refunded: 199, currency: 'eur',
  created: 1792891800, description: 'München · 東京' };
const stripeDecoy = { ...stripeTarget, id: 'ch_qa_neighbor', amount: 1098, created: 1792888200 };
const owned = { id: 71, full_name: 'fixture-owner/private-owned', private: true };
const visibleRepos = [owned, { id: 72, full_name: 'fixture-owner/public-owned', private: false },
  { id: 73, full_name: 'fixture-org/private-collaborator', private: true }];
const jql = 'project = QA AND summary ~ "München + 東京"';
const jiraTarget = { key: 'QA-17', fields: { summary: 'München + 東京', priority: { name: 'Hoch' } } };
const jiraDecoy = { key: 'QA-18', fields: { summary: 'München + Zürich', priority: { name: 'Hoch' } } };
const active = { success: true, errors: [], result: { id: 'qa-scoped-credential', status: 'active' } };

export const roundThree = {
  'stripe-charge': {
    caseId: 'finance-operator-reopen-exact-stripe-charge-reconciliation',
    template: 'stripe', recipe: 'get-charge', mount: '/v1', auth: 'bearer',
    contract: 'apps/engine/src/connectors/templates.json:15334-15377',
    input: { charge_id: stripeTarget.id }, path: '/v1/charges/' + stripeTarget.id,
    alternative: '/v1/charges/' + stripeDecoy.id, negativeValue: stripeDecoy, expectedResult: stripeTarget,
  },
  'github-owned': {
    caseId: 'repository-owner-reopen-only-private-owned-github-repositories',
    template: 'github', recipe: 'list-my-repos', mount: '', auth: 'bearer',
    contract: 'apps/engine/src/connectors/templates.json:5903-5943',
    input: {}, path: '/user/repos', expectedQuery: { visibility: 'private', affiliation: 'owner', per_page: '100', page: '1' },
    alternative: '/user/repos', negativeValue: visibleRepos, expectedResult: [owned],
  },
  'jira-jql': {
    caseId: 'jira-investigator-reopen-exact-localized-summary-search',
    template: 'jira', recipe: 'search-issues-by-jql', mount: '/rest/api/3', auth: 'bearer',
    contract: 'apps/engine/src/connectors/templates.json:9960-10020',
    input: { jql, fields: 'summary,priority' }, path: '/rest/api/3/search/jql',
    expectedQuery: { jql, fields: 'summary,priority', maxResults: '50' },
    alternative: '/rest/api/3/search/jql', negativeValue: { issues: [jiraTarget, jiraDecoy] }, expectedResult: [jiraTarget],
  },
  'cloudflare-token': {
    caseId: 'dns-operator-distinguish-active-and-revoked-cloudflare-token',
    template: 'cloudflare', recipe: 'verify-token', mount: '/client/v4', auth: 'bearer',
    contract: 'apps/engine/src/connectors/templates.json:5227-5260',
    input: {}, path: '/client/v4/user/tokens/verify', expectedResult: active,
    verifyRevoked: true,
  },
};
export function providerResponse(mode, url) {
  const spec = roundThree[mode];
  if (mode === 'stripe-charge') {
    if (url.pathname === spec.path) return spec.expectedResult;
    if (url.pathname === spec.alternative) return spec.negativeValue;
    return null;
  }
  if (url.pathname !== spec.path) return null;
  if (mode === 'github-owned') {
    return url.searchParams.get('visibility') === 'private' && url.searchParams.get('affiliation') === 'owner' ?
      spec.expectedResult : spec.negativeValue;
  }
  if (mode === 'jira-jql') {
    return url.searchParams.get('jql') === jql && url.searchParams.get('fields') === 'summary,priority' ?
      { issues: spec.expectedResult } : spec.negativeValue;
  }
  return mode === 'cloudflare-token' ? active : null;
}
