export async function submitLateApproval(id) {
  const bootstrap = await fetch('/v1/cockpit/bootstrap', { cache: 'no-store' });
  const token = bootstrap.ok && (await bootstrap.json()).csrf_token;
  if (typeof token !== 'string' || !token) throw new Error('Owner session bootstrap unavailable');
  const response = await fetch('/v1/vault/payments/' + id + '/approve', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-subkit-csrf': token }, body: JSON.stringify({ cvv: '123' }),
  });
  const body = await response.json().catch(() => ({}));
  return { http_status: response.status, code: body?.error?.code ?? body?.code ?? null };
}
