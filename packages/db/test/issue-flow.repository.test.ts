import { describe, expect, test } from 'bun:test';
import { customFieldsRepository } from '../src/repositories/custom-fields.repository.ts';
import { issueFlowRepository, type IssueFlowMeasureInsert } from '../src/repositories/issue-flow.repository.ts';
import { projectSchemaRepository } from '../src/repositories/project-schema.repository.ts';
import type { Queryable } from '../src/client.ts';
import type { TenantContext } from '../src/tenant-context.ts';
import { failsInSavepoint, inRolledBackTx, seedIssueWorld } from './fixtures.ts';

async function statusIds(tx: Queryable, ctx: TenantContext, projectId: number) {
  const rows = await projectSchemaRepository(tx).list(ctx, 'statuses', projectId);
  return (name: string) => rows.find(r => r.name === name)!.id;
}

const measure = (over: Partial<IssueFlowMeasureInsert> & Pick<IssueFlowMeasureInsert, 'name'>) => ({
  color: 'gray',
  event: 'status' as const,
  credit: 'actor' as const,
  credit_field_id: null,
  show_rate: false,
  into: [],
  from: [],
  ...over,
});

describe('issueFlowRepository', () => {
  test("measures are read and written only in the caller's organisation", async () => {
    await inRolledBackTx(async tx => {
      const repo = issueFlowRepository(tx);
      const { ctxA, ctxB, projectA, projectB, alice, bob } = await seedIssueWorld(tx);
      const a = await statusIds(tx, ctxA, projectA);
      const b = await statusIds(tx, ctxB, projectB);
      await repo.replace(ctxA, projectA, alice, [measure({ name: 'Closed', into: [a('Closed')] })]);
      await repo.replace(ctxB, projectB, bob, [measure({ name: 'Done', into: [b('Fixed')] })]);

      const mine = await repo.listMeasures(ctxA, [projectA, projectB]);
      expect(mine.map(m => m.name)).toEqual(['Closed']);
      expect(await repo.listMeasureStatuses(ctxB, [mine[0]!.id])).toEqual([]);
      expect((await repo.listMeasureStatuses(ctxA, [mine[0]!.id])).map(s => s.status_id)).toEqual([a('Closed')]);

      expect(await repo.reset(ctxB, projectA)).toBe(0);
      expect(await repo.listMeasures(ctxA, [projectA])).toHaveLength(1);
      expect(
        await failsInSavepoint(tx, sp =>
          issueFlowRepository(sp).replace(ctxB, projectA, bob, [measure({ name: 'X' })]),
        ),
      ).toBe(true);
    });
  });

  test('replace swaps the whole list in order, and reset empties it', async () => {
    await inRolledBackTx(async tx => {
      const repo = issueFlowRepository(tx);
      const { ctxA, projectA, alice } = await seedIssueWorld(tx);
      const a = await statusIds(tx, ctxA, projectA);
      await repo.replace(ctxA, projectA, alice, [
        measure({ name: 'Opened', event: 'created', credit: 'created_by' }),
        measure({ name: 'Closed', into: [a('Fixed'), a('Closed'), a('Fixed')] }),
      ]);
      await repo.replace(ctxA, projectA, alice, [
        measure({ name: 'Test failed', into: [a('Reopened')], from: [a('Fixed'), a('Closed')] }),
        measure({ name: 'Filed', event: 'created', credit: 'created_by' }),
      ]);
      const rows = await repo.listMeasures(ctxA, [projectA]);
      expect(rows.map(r => [r.name, r.position, r.created_by])).toEqual([
        ['Test failed', 0, alice],
        ['Filed', 1, alice],
      ]);
      const links = await repo.listMeasureStatuses(
        ctxA,
        rows.map(r => r.id),
      );
      expect(links.map(l => [l.side, l.status_id]).sort()).toEqual(
        [
          ['from', a('Closed')],
          ['from', a('Fixed')],
          ['into', a('Reopened')],
        ].sort(),
      );

      expect(await repo.reset(ctxA, projectA)).toBe(2);
      expect(await repo.listMeasures(ctxA, [projectA])).toEqual([]);
    });
  });

  test('deleting a status drops it from measures', async () => {
    await inRolledBackTx(async tx => {
      const repo = issueFlowRepository(tx);
      const { ctxA, projectA, alice } = await seedIssueWorld(tx);
      const a = await statusIds(tx, ctxA, projectA);
      await repo.replace(ctxA, projectA, alice, [measure({ name: 'Closed', into: [a('Fixed'), a('Closed')] })]);
      await projectSchemaRepository(tx).remove(ctxA, 'statuses', a('Fixed'));
      const [row] = await repo.listMeasures(ctxA, [projectA]);
      expect((await repo.listMeasureStatuses(ctxA, [row!.id])).map(l => l.status_id)).toEqual([a('Closed')]);
    });
  });

  test('a measure losing its last from status loses its into too; others keep theirs', async () => {
    await inRolledBackTx(async tx => {
      const repo = issueFlowRepository(tx);
      const { ctxA, ctxB, projectA, alice } = await seedIssueWorld(tx);
      const a = await statusIds(tx, ctxA, projectA);
      await repo.replace(ctxA, projectA, alice, [
        measure({ name: 'Only fixed', into: [a('Reopened')], from: [a('Fixed')] }),
        measure({ name: 'Fixed or closed', into: [a('Reopened')], from: [a('Fixed'), a('Closed')] }),
        measure({ name: 'Any origin', into: [a('Reopened')] }),
      ]);
      expect(await repo.emptyMeasuresLosingLastFrom(ctxB, a('Fixed'))).toBe(0);
      expect(await repo.emptyMeasuresLosingLastFrom(ctxA, a('Fixed'))).toBe(1);
      await projectSchemaRepository(tx).remove(ctxA, 'statuses', a('Fixed'));
      const rows = await repo.listMeasures(ctxA, [projectA]);
      const links = await repo.listMeasureStatuses(
        ctxA,
        rows.map(r => r.id),
      );
      const of = (name: string) =>
        links
          .filter(l => l.measure_id === rows.find(r => r.name === name)!.id)
          .map(l => [l.side, l.status_id])
          .sort();
      expect(of('Only fixed')).toEqual([]);
      expect(of('Fixed or closed')).toEqual(
        [
          ['from', a('Closed')],
          ['into', a('Reopened')],
        ].sort(),
      );
      expect(of('Any origin')).toEqual([['into', a('Reopened')]]);
    });
  });

  test('measureCreditingField names the measure crediting a field, in the caller organisation only', async () => {
    await inRolledBackTx(async tx => {
      const repo = issueFlowRepository(tx);
      const { ctxA, ctxB, projectA, alice } = await seedIssueWorld(tx);
      const field = await customFieldsRepository(tx).insert(ctxA, projectA, {
        name: 'QA',
        slug: 'qa',
        type: 'user',
        config: {},
        position: 0,
        created_by: alice,
      });
      expect(await repo.measureCreditingField(ctxA, field.id)).toBeNull();
      await repo.replace(ctxA, projectA, alice, [
        measure({ name: 'Verified', into: [], credit: 'field', credit_field_id: field.id }),
      ]);
      expect(await repo.measureCreditingField(ctxA, field.id)).toEqual({ name: 'Verified' });
      expect(await repo.measureCreditingField(ctxB, field.id)).toBeNull();
    });
  });
});
