import {ProductDiscrepancy} from '../../lib/recipe-approval.mjs';

export const goals = {
  'plan-selected-team-cycle-and-open-queue':
    'Select Operations from the available teams, read its cycle dates and open issue queue, and exclude completed and other team records.',
  'move-linear-issue-through-team-states':
    'Move OPS-10 from Todo through In Progress to Done using approved mutations. Independently reopen exact provider ID after each change and leave neighboring issues unchanged.',
};
const text = error => String(error.message).split('\n').slice(0, 8).join('\n');

// `failed` is a measured product result. `not-met` is an early stop and stays inconclusive in the receipt.
export function stopped(error) {
  return {status:error instanceof ProductDiscrepancy ? 'failed' : 'not-met', actual_error:text(error)};
}

export function missingGoals(rows, error) {
  return Object.entries(goals).filter(([id]) => !rows.some(row => row.id === id))
    .map(([id, expected]) => ({id, expected, recipes:[], status:'not-met', actual_error:'setup: ' + text(error)}));
}

export const mutations = journal => journal.filter(call => /^\s*mutation\b/.test(call.request?.query ?? ''));
