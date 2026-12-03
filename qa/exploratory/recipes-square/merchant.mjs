import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

export function merchantFixture() {
  const token = randomUUID();
  const requests = [];
  const locations = [{ id: 'LOC-UP', name: 'Harbor Market Uptown' }, { id: 'LOC-DN', name: 'Harbor Market Downtown' }];
  const amount = n => ({ amount: n, currency: 'USD' });
  const orders = [
    { id: 'ORD-101', location_id: 'LOC-UP', total_money: amount(1300) },
    { id: 'ORD-102', location_id: 'LOC-DN', total_money: amount(1700) },
  ];
  const payments = orders.map((order, i) => ({
    id: 'PAY-' + (101 + i), order_id: order.id, location_id: order.location_id,
    status: 'COMPLETED', amount_money: order.total_money, refunded_money: amount(0),
  }));
  const customers = [
    { id: 'CUS-1', given_name: 'Ada', family_name: 'Reed', email_address: 'ada.reed@example.test' },
    { id: 'CUS-2', given_name: 'Ava', family_name: 'Reed', email_address: 'ava.reed@example.test' },
  ];
  const objects = [{ type: 'ITEM', id: 'CAT-1', item_data: { name: 'Sea Salt', variations: [
    { type: 'ITEM_VARIATION', id: 'VAR-01', item_variation_data: { sku: 'SEA-SALT-50' } },
  ] } }];
  const counts = [
    { catalog_object_id: 'VAR-01', location_id: 'LOC-UP', quantity: '4', state: 'IN_STOCK' },
    { catalog_object_id: 'VAR-01', location_id: 'LOC-DN', quantity: '9', state: 'IN_STOCK' },
  ];
  const team = [{ id: 'STAFF-1', assigned_locations: { location_ids: ['LOC-UP'] } },
    { id: 'STAFF-2', assigned_locations: { location_ids: ['LOC-DN'] } }];
  const refunds = [];
  const book = () => structuredClone({ locations, payments, orders, customers, objects, counts, team, refunds });
  const fixture = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const query = Object.fromEntries(url.searchParams);
    const authenticated = req.headers.authorization === 'Bearer ' + token;
    const version = req.headers['square-version'];
    const method = req.method;
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const input = raw ? JSON.parse(raw) : null;
    let status = 200;
    let body;
    switch (authenticated && version === '2025-01-22' ? method + ' ' + url.pathname : '') {
      case 'GET /v2/merchants': body = { merchant: [{ id: 'MERCHANT-HARBOR', business_name: 'Harbor Market' }] }; break;
      case 'GET /v2/locations': body = { locations }; break;
      case 'GET /v2/payments': body = { payments }; break;
      case 'POST /v2/orders/search':
        if (Array.isArray(input?.location_ids)) body = { orders: orders.filter(r => input.location_ids.includes(r.location_id)) };
        break;
      case 'GET /v2/customers': body = { customers }; break;
      case 'POST /v2/customers':
        if (typeof input?.given_name === 'string' && typeof input?.email_address === 'string') {
          const customer = { ...input, id: 'CUS-3' };
          customers.push(customer);
          body = { customer };
        }
        break;
      case 'GET /v2/catalog/list':
        if (query.types === 'ITEM') body = { objects };
        break;
      case 'POST /v2/inventory/counts/batch-retrieve':
        if (Array.isArray(input?.catalog_object_ids)) body = { counts: counts.filter(r => input.catalog_object_ids.includes(r.catalog_object_id)) };
        break;
      case 'POST /v2/team-members/search': {
        const ids = input?.query?.filter?.location_ids;
        if (Array.isArray(ids)) body = { team_members: team.filter(r => r.assigned_locations.location_ids.some(id => ids.includes(id))) };
        break;
      }
      case 'POST /v2/refunds': {
        const p = payments.find(r => r.id === input?.payment_id);
        const money = input?.amount_money;
        const found = refunds.find(r => r.idempotency_key === input?.idempotency_key);
        if (found) body = { refund: found };
        else if (p?.status === 'COMPLETED' && typeof input.idempotency_key === 'string' &&
          Number.isSafeInteger(money?.amount) && money.currency === 'USD' && money.amount > 0 &&
          money.amount <= p.amount_money.amount - p.refunded_money.amount) {
          p.refunded_money.amount += money.amount;
          const refund = { id: 'REF-101', status: 'COMPLETED', payment_id: p.id,
            amount_money: money, idempotency_key: input.idempotency_key };
          refunds.push(refund);
          body = { refund };
        }
        break;
      }
    }
    if (!body) {
      status = authenticated ? 400 : 401;
      body = { errors: [{ code: authenticated ? 'BAD_REQUEST' : 'UNAUTHORIZED' }] };
    }
    requests.push(structuredClone({ method, path: url.pathname, query, input, version, authenticated, status, body }));
    res.writeHead(status, {'content-type': 'application/json'}).end(JSON.stringify(body));
  });
  return { fixture, requests, book, token };
}
