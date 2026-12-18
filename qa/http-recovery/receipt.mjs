export function receipt(id, observation, error) {
  const row = observation?.journeys?.find(item => item.id === id);
  if (row?.status === 'failed') return {cases:[row]};
  if (error) return {cases:[{id, status:'failed', expected:'Journey completes all HTTP and independent readback assertions', actual:error}]};
  if (row?.status === 'passed' && row.actual && Array.isArray(observation.missing) && observation.missing.length === 0)
    return {cases:[row]};
  return {cases:[{id, status:'inconclusive', actual:'Complete independent readback and HTTP log correlation were not recorded'}]};
}
