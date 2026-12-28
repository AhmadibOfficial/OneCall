'use strict';
async function managementView(name, content) {
  if (name === 'overview') return ocDashboard(content);
  if (name === 'reports') {
    const d = await api('management/reports');
    content.replaceChildren();
    cards(content, {
      'Bookings created': d.bookings,
      'Completed bookings': d.completed,
      'Assignment conversion':
        d.assignmentConversionRate === null
          ? 'No bookings'
          : (d.assignmentConversionRate * 100).toFixed(1) + '%',
      'Completion rate':
        d.completionRate === null
          ? 'No bookings'
          : (d.completionRate * 100).toFixed(1) + '%',
      'Providers assigned work': d.activeProviders,
      'Repeat booking customers': d.repeatBookingCustomers,
      'Booking customers': d.bookingCustomers,
      'Recognized OneCall revenue': 'Not recorded',
    });
    content.append(
      node('h2', 'Last 30 days'),
      ocCharts(d),
      node('p', d.definitions),
      node('p', 'Window begins ' + new Date(d.since).toLocaleString()),
      table(
        ['Currency', 'Verified live gross collections', 'Payments'],
        d.verifiedLiveCollections.map((r) => [
          r.currency,
          r._sum.amount,
          r._count._all,
        ]),
      ),
    );
    return;
  }
  if (name === 'catalogue') {
    const d = await api('management/catalogue');
    content.replaceChildren(node('p', d.availability), node('details'));
    const locations = content.querySelector('details');
    locations.append(
      node('summary', 'Supported states'),
      node('p', d.states.join(', ')),
    );
    d.services.forEach((s) => {
      const card = node('article');
      card.append(
        node('h2', s.name),
        node('p', s.description),
        node('p', s.enabled ? 'Accepting new requests' : 'New requests paused'),
      );
      if (can('owner')) {
        const description = node('textarea');
        description.value = s.description;
        description.required = true;
        description.maxLength = 500;
        const enabled = selectOptions([
          ['true', 'Accept requests'],
          ['false', 'Pause new requests'],
        ]);
        enabled.value = String(s.enabled);
        operationForm(
          card,
          'Save catalogue',
          [
            ['Description', description],
            ['Availability', enabled],
          ],
          (reason) =>
            api('management/catalogue/' + encodeURIComponent(s.key), {
              description: description.value.trim(),
              enabled: enabled.value === 'true',
              reason,
            }),
          () => view('catalogue'),
        );
      }
      content.append(card);
    });
    return;
  }
  if (name === 'staff') {
    const d = await api('management/staff');
    content.replaceChildren(
      node(
        'p',
        'Only the owner can delegate these responsibilities. Owner authority cannot be granted or removed here. Existing customer and provider accounts are preserved.',
      ),
      table(
        ['OneCall ID', 'Name', 'Status', 'Roles'],
        d.items.map((u) => [
          u.uid,
          u.firstName + ' ' + u.lastName,
          u.status,
          u.roles.join(', '),
        ]),
      ),
    );
    const uid = node('input');
    uid.required = true;
    uid.pattern = '[0-9]{10}';
    uid.maxLength = 10;
    const role = selectOptions(
      Object.keys(d.availableRoles).map((r) => [r, r.replace('ONECALL_', '')]),
    );
    const enabled = selectOptions([
      ['true', 'Grant'],
      ['false', 'Revoke'],
    ]);
    const password = node('input');
    password.type = 'password';
    password.autocomplete = 'current-password';
    password.required = true;
    const details = node('details');
    details.append(
      node('summary', 'Responsibilities for each role'),
      table(
        ['Role', 'Permissions'],
        Object.entries(d.availableRoles).map(([r, p]) => [r, p.join(', ')]),
      ),
    );
    content.append(details);
    operationForm(
      content,
      'Update staff access',
      [
        ['Existing account OneCall ID', uid],
        ['Responsibility', role],
        ['Action', enabled],
        ['Confirm your password', password],
      ],
      async (reason) => {
        try {
          return await api('management/staff', {
            uid: uid.value,
            role: role.value,
            enabled: enabled.value === 'true',
            password: password.value,
            reason,
          });
        } finally {
          password.value = '';
        }
      },
      () => view('staff'),
    );
    return;
  }
  const filters = node('form'),
    search = node('input');
  search.maxLength = 120;
  search.placeholder =
    name === 'customers'
      ? 'OneCall ID, name or email'
      : name === 'support'
        ? 'Subject, OneCall ID or case status'
        : 'Action name';
  filters.append(field('Search', search), node('button', 'Search'));
  content.replaceChildren();
  if (name !== 'finance') content.append(filters);
  const list = node('div'),
    pager = node('div');
  content.append(list, pager);
  let page = 1,
    loading = false;
  async function load() {
    if (loading) return;
    loading = true;
    try {
      const d = await api(
        'management/' +
          name +
          '?' +
          new URLSearchParams({ q: search.value.trim(), page: String(page) }),
      );
      list.replaceChildren();
      pager.replaceChildren();
      if (name === 'customers')
        d.items.forEach((u) => {
          const card = node('article');
          card.append(
            node('h2', u.firstName + ' ' + u.lastName),
            node('p', u.uid + ' · ' + u.email + ' · ' + u.status),
            button('Account history', async () => {
              const h = await api('management/customers/' + u.id);
              const history = node('section');
              history.append(
                node('h3', 'Latest bookings'),
                table(
                  ['Booking', 'Service', 'Status', 'Created'],
                  h.bookings.map((b) => [
                    b.id,
                    b.serviceName,
                    b.status,
                    b.createdAt,
                  ]),
                ),
                node('h3', 'Support and privacy requests'),
                table(
                  ['Case', 'Subject', 'Status'],
                  h.cases.map((c) => [c.id, c.subject, c.status]),
                ),
                node(
                  'p',
                  'Latest ' +
                    h.limitPerHistory +
                    ' records in each history. Privacy responses do not certify data deletion.',
                ),
              );
              card.querySelector('section')?.remove();
              card.append(history);
            }),
          );
          list.append(card);
        });
      else if (name === 'support')
        d.items.forEach((t) => {
          const card = node('article');
          card.append(
            node('h2', t.subject),
            node('p', t.user.uid + ' · ' + t.status + ' · ' + t.priority),
            node('p', t.message),
            node('p', t.response || 'No response yet'),
            node(
              'p',
              'Deadline: ' +
                (t.dueAt ? new Date(t.dueAt).toLocaleString() : 'Not set'),
            ),
          );
          if (can('support.write')) {
            const status = selectOptions(
              ['OPEN', 'IN_REVIEW', 'ESCALATED', 'RESOLVED'].map((s) => [s, s]),
            );
            status.value = t.status;
            const priority = selectOptions(
              ['NORMAL', 'HIGH', 'URGENT'].map((s) => [s, s]),
            );
            priority.value = t.priority;
            const owner = selectOptions([
              ['', 'Unassigned'],
              ...d.staff.map((u) => [u.id, u.firstName + ' · ' + u.uid]),
            ]);
            owner.value = t.assignedToId || '';
            const due = node('input');
            due.type = 'datetime-local';
            if (t.dueAt) {
              const date = new Date(t.dueAt);
              due.value = new Date(
                date.getTime() - date.getTimezoneOffset() * 60000,
              )
                .toISOString()
                .slice(0, 16);
            }
            const response = node('textarea');
            response.maxLength = 2000;
            response.value = t.response || '';
            operationForm(
              card,
              'Save case',
              [
                ['Status', status],
                ['Priority', priority],
                ['Case owner', owner],
                ['Response deadline', due],
                ['Customer response', response],
              ],
              (reason) =>
                api('management/support/' + t.id, {
                  status: status.value,
                  priority: priority.value,
                  ...(owner.value ? { assignedToId: owner.value } : {}),
                  ...(due.value
                    ? { dueAt: new Date(due.value).toISOString() }
                    : {}),
                  ...(response.value.trim()
                    ? { response: response.value.trim() }
                    : {}),
                  reason,
                }),
              load,
            );
          }
          list.append(card);
        });
      else if (name === 'finance') {
        list.append(
          node(
            'p',
            'Payment mode: ' + d.mode + ' · Live approval: ' + d.liveApproved,
          ),
          node(
            'p',
            'Review references against the payment provider. This workspace cannot execute refunds or payouts. Commission revenue is not recorded.',
          ),
          table(
            [
              'Payment',
              'Booking',
              'Amount',
              'Currency',
              'Mode',
              'Status',
              'Provider reference',
            ],
            d.items.map((p) => [
              p.id,
              p.orderId,
              p.amount,
              p.currency,
              p.providerMode,
              p.status,
              p.providerReference,
            ]),
          ),
        );
      } else if (name === 'audit')
        list.append(
          table(
            ['Time', 'Action', 'Actor record', 'Resource', 'Reason'],
            d.items.map((a) => [
              new Date(a.createdAt).toLocaleString(),
              a.action,
              a.actorId,
              a.resourceId,
              a.reason,
            ]),
          ),
        );
      if (!d.items.length) list.append(node('p', 'No matching records.'));
      pager.append(node('p', d.total + ' records · Page ' + page));
      if (page > 1)
        pager.append(
          button('Previous', () => {
            page--;
            return load();
          }),
        );
      if (page * 25 < d.total)
        pager.append(
          button('Next', () => {
            page++;
            return load();
          }),
        );
    } finally {
      loading = false;
    }
  }
  filters.onsubmit = (e) => {
    e.preventDefault();
    page = 1;
    load().catch((e) => message(e.message));
  };
  await load();
}

function ocBox(cls, ...children) {
  const el = node('div');
  el.className = 'oc-' + cls;
  el.append(...children);
  return el;
}

function ocSvg(tag, attrs) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  return el;
}

function ocIcon(path) {
  const svg = ocSvg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  svg.append(ocSvg('path', {
    d: path, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round',
  }));
  return svg;
}

function ocLabel(value) {
  return value.toLowerCase().replace(/[_.-]+/g, ' ').replace(/^./, c => c.toUpperCase());
}

function ocCharts(d) {
  const fmt = n => n.toLocaleString('en-NG');
  const bars = ocBox('panel', node('h2', 'Booking performance'));
  const status = ocBox('panel', node('h2', 'Booking status'));
  const charts = ocBox('pair', bars, status);
  if (!d.bookings) {
    return ocBox('panel', node('h2', 'Booking performance'),
      node('p', 'No bookings created in the last 30 days.'));
  }
  for (const [label, count, color] of [
    ['Created', d.bookings, '#2469ed'],
    ['Assigned', d.assignedBookings, '#8751df'],
    ['Completed', d.completed, '#009c71'],
  ]) {
    const track = ocSvg('svg', { width: '100%', height: 10, 'aria-hidden': 'true' });
    track.append(ocSvg('rect', { width: count / d.bookings * 100 + '%', height: 10, rx: 5, fill: color }));
    bars.append(ocBox('bar', ocBox('line', node('span', label),
      node('strong', fmt(count) + ' · ' + (100 * count / d.bookings).toFixed(1) + '%')), track));
  }
  const ring = ocSvg('svg', { viewBox: '0 0 120 120', 'aria-hidden': 'true' });
  const legend = ocBox('legend');
  let offset = 0;
  const colors = new Map([
    ['COMPLETED', '#009c71'], ['CANCELLED', '#df4656'], ['PENDING', '#f3aa16'],
    ['IN_PROGRESS', '#2469ed'], ['ACCEPTED', '#8751df'], ['REQUESTED', '#f3aa16'],
  ]);
  for (const row of [...d.statuses].sort((a,b) => b._count._all - a._count._all)) {
    const n = row._count._all;
    const pct = 100 * n / d.bookings;
    const color = colors.get(row.status) || '#687e99';
    ring.append(ocSvg('circle', {
      cx: 60, cy: 60, r: 51, fill: 'none', stroke: color, 'stroke-width': 15,
      pathLength: 100, 'stroke-dasharray': pct + ' 100', 'stroke-dashoffset': -offset,
      transform: 'rotate(-90 60 60)',
    }));
    offset += pct;
    const dot = ocSvg('svg', { width: 10, height: 10, 'aria-hidden': 'true' });
    dot.append(ocSvg('circle', { cx: 5, cy: 5, r: 5, fill: color }));
    legend.append(ocBox('line', dot, node('span', ocLabel(row.status)), node('strong', fmt(n))));
  }
  status.append(ocBox('split', ocBox('ring', ring,
    ocBox('total', node('strong', fmt(d.bookings)), node('small', 'Bookings'))), legend));
  return charts;
}

async function ocLoad(slot, path, render) {
  slot.setAttribute('aria-busy', 'true');
  slot.replaceChildren(ocBox('placeholder', node('span', 'Loading…')));
  try {
    const data = await api(path);
    if (!slot.isConnected) return;
    slot.replaceChildren(render(data));
  } catch {
    slot.replaceChildren(ocBox('panel', node('p', 'Could not load this section.'),
      button('Retry', () => ocLoad(slot, path, render))));
  } finally {
    slot.setAttribute('aria-busy', 'false');
  }
}

function ocDashboard(content) {
  const queues = ocBox('queues');
  content.replaceChildren(queues);
  const tasks = [ocLoad(queues, 'management/overview', d => {
    const grid = ocBox('metrics');
    for (const [area, title, value, note, icon] of [
      ['bookings', 'Unassigned bookings', d.unassigned, 'Awaiting dispatch',
        'M4 5h16v16H4z M8 3v4m8-4v4M4 10h16M8 15h3'],
      ['providers', 'Provider applications', d.pendingProviders, 'Awaiting review',
        'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-2a8 5 0 0 1 16 0v2'],
      ['support', 'Unresolved cases', d.unresolved, d.overdueCases + ' overdue',
        'M3 4h18v13H9l-6 4zM8 9h8m-8 4h5'],
      ['parcels', 'Parcel approvals', d.pendingAgents + d.pendingRoutes,
        'Agents: ' + d.pendingAgents + ' · Routes: ' + d.pendingRoutes,
        'M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5'],
    ]) {
      const card = can(areas.find(a => a[0] === area)[2])
        ? button('', () => view(area)) : node('div');
      card.className = 'oc-metric oc-' + area;
      card.append(ocBox('icon', ocIcon(icon)), ocBox('info', node('span', title),
        node('strong', value.toLocaleString('en-NG')), node('small', note)));
      grid.append(card);
    }
    return ocBox('snapshot', ocBox('line', node('small', 'Updated ' +
      new Date(d.asOf).toLocaleString('en-GB')), button('Refresh', () => view('overview'))),
      grid, node('small', 'Past scheduled time: ' + d.overdue +
        ' · A requested arrival time is not a service guarantee.'));
  })];
  if (can('reports')) {
    const charts = ocBox('charts');
    content.append(ocBox('line', node('h2', 'Last 30 days'),
      button('Business reports', () => view('reports'))), charts);
    tasks.push(ocLoad(charts, 'management/reports', ocCharts));
  }
  if (can('audit')) {
    const log = ocBox('log');
    content.append(ocBox('panel oc-history', ocBox('line', node('h2', 'Recent activity'),
      button('View all', () => view('audit'))), log));
    tasks.push(ocLoad(log, 'management/audit?page=1', d => {
      const rows = ocBox('rows');
      for (const a of d.items.slice(0, 5)) {
        rows.append(ocBox('line', node('span', ocLabel(a.action)),
          node('small', new Date(a.createdAt).toLocaleString('en-GB', {
            day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
          }))));
      }
      if (!rows.childElementCount) rows.append(node('p', 'No activity recorded yet.'));
      return rows;
    }));
  }
  return Promise.all(tasks);
}
