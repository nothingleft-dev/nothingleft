import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { systemContext, usersRepository } from '@nothingleft/db';
import { issueWorld, type IssueWorld } from './issue-world.ts';
import { origin, password, uniqueStamp } from './people.ts';

setDefaultTimeout(120_000);

let w: IssueWorld;
const KEY = 'LTZ';
const ctx = systemContext('test: a legacy timezone stored before canonicalisation');

beforeAll(async () => {
  w = await issueWorld(KEY);
  const users = usersRepository(w.db);
  const admin = await users.findByEmail(ctx, w.admin.email);
  await users.update(ctx, admin!.id, { timezone: 'Asia/Calcutta' });
  const created = await w.call(w.admin, 'POST', '/v1/issues', { project: KEY, title: 'Today', type: 'Bug' });
  if (created.statusCode !== 201) throw new Error(created.body);
});

afterAll(async () => {
  await w.close();
});

describe('a stored legacy timezone name', () => {
  test('date-bounded issue and article searches answer', async () => {
    const issues = await w.call(w.admin, 'GET', `/v1/issues?project=${KEY}&q=${encodeURIComponent('created: today')}`);
    expect(issues.statusCode).toBe(200);
    expect(issues.json().data).toHaveLength(1);

    const articles = await w.call(w.admin, 'GET', `/v1/articles?q=${encodeURIComponent('updated: today')}`);
    expect(articles.statusCode).toBe(200);
  });

  test('the issue flow report answers', async () => {
    const res = await w.call(
      w.admin,
      'GET',
      `/v1/reports/issue-flow?${new URLSearchParams({ projects: KEY, period: 'today' })}`,
    );
    expect(res.statusCode).toBe(200);
    expect(res.json().data.totals.counts[0]).toBe(1);
  });
});

describe('a legacy timezone name sent by the browser', () => {
  test('is stored under its current name', async () => {
    const res = await w.call(w.contributor, 'PATCH', '/v1/me', { timezone: 'Europe/Kiev' });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.timezone).toBe('Europe/Kyiv');
  });

  test('on sign-up and on sign-in', async () => {
    const email = `ltz-${uniqueStamp()}@test.local`;
    const signUp = await w.app.inject({
      method: 'POST',
      url: '/v1/auth/sign-up',
      headers: origin,
      body: { email, password, name: 'Ltz', timezone: 'Asia/Calcutta' },
    });
    expect(signUp.statusCode).toBe(201);
    const users = usersRepository(w.db);
    expect((await users.findByEmail(ctx, email))?.timezone).toBe('Asia/Kolkata');

    const signIn = await w.app.inject({
      method: 'POST',
      url: '/v1/auth/sign-in',
      headers: origin,
      body: { email, password, timezone: 'Asia/Saigon' },
    });
    expect(signIn.statusCode).toBe(200);
    expect((await users.findByEmail(ctx, email))?.timezone).toBe('Asia/Ho_Chi_Minh');
  });

  test('a current name is kept as sent', async () => {
    const res = await w.call(w.contributor, 'PATCH', '/v1/me', { timezone: 'Asia/Kolkata' });
    expect(res.json().data.timezone).toBe('Asia/Kolkata');
  });
});
