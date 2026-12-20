'use client';

import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createSchemaValue,
  deleteSchemaValue,
  listSchemaValues,
  updateSchemaValue,
  type SchemaTable,
  type SchemaTables,
  type SchemaValue,
} from '@lib/api/project-schema';
import { queryKeys } from '@lib/query/keys';

export function useSchemaValues<T extends SchemaTable>(projectKey: string | null, table: T) {
  return useQuery({
    queryKey: queryKeys.projectSchema(projectKey ?? '', table),
    queryFn: () => listSchemaValues(projectKey as string, table).then(r => r.data),
    enabled: projectKey !== null,
    staleTime: 5 * 60_000,
  });
}

/**
 * How far a priority departs from the project's default, which is all the colour it earns (DESIGN § 1):
 * `raised` above the default (a coloured dot), `urgent` two or more steps above it or at the top of
 * the scale (the card's edge too).
 */
export function usePriorityRise(projectKey: string | null, name: string) {
  const priorities = useSchemaValues(projectKey, 'priorities').data;
  const scale = [...(priorities ?? [])].sort((a, b) => a.position - b.position);
  const base = scale.findIndex(p => p.is_default);
  const own = scale.findIndex(p => p.name === name);
  const raised = base >= 0 && own >= 0 && own < base;
  return { raised, urgent: raised && (base - own >= 2 || own === 0) };
}

/** One list per project, for a bulk edit that spans several: names merge, first project's colour wins. */
export function useSchemaValuesMany<T extends SchemaTable>(projectKeys: readonly string[], table: T) {
  return useQueries({
    queries: projectKeys.map(key => ({
      queryKey: queryKeys.projectSchema(key, table),
      queryFn: () => listSchemaValues(key, table).then(r => r.data),
      staleTime: 5 * 60_000,
    })),
    combine: results => ({
      isPending: results.some(r => r.isPending),
      values: results.flatMap(r => r.data ?? []) as SchemaValue<T>[],
    }),
  });
}

function useSchemaMutation<T extends SchemaTable, TInput>(
  projectKey: string,
  table: T,
  fn: (input: TInput) => Promise<SchemaValue<T>>,
  optimistic?: (rows: SchemaValue<T>[], input: TInput) => SchemaValue<T>[],
  confirmed?: (rows: SchemaValue<T>[], input: TInput, result: SchemaValue<T>) => SchemaValue<T>[],
) {
  const client = useQueryClient();
  const key = queryKeys.projectSchema(projectKey, table);
  return useMutation({
    mutationFn: fn,
    onMutate: async (input: TInput) => {
      await client.cancelQueries({ queryKey: key });
      const previous = client.getQueryData<SchemaValue<T>[]>(key);
      if (previous && optimistic) client.setQueryData(key, optimistic(previous, input));
      return { previous };
    },
    onError: (_error, _input, context) => {
      if (context?.previous) client.setQueryData(key, context.previous);
    },
    onSuccess: (result, input) => {
      const rows = client.getQueryData<SchemaValue<T>[]>(key);
      if (rows && confirmed) client.setQueryData(key, confirmed(rows, input, result));
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: key });
      // Renames, merges and recolours change what every issue in the project shows.
      void client.invalidateQueries({ queryKey: ['issues'] });
      if (table === 'statuses') {
        void client.invalidateQueries({ queryKey: queryKeys.issueFlowSetup(projectKey) });
        void client.invalidateQueries({ queryKey: ['reports'] });
      }
    },
  });
}

export const useCreateSchemaValue = <T extends SchemaTable>(projectKey: string, table: T) =>
  useSchemaMutation(
    projectKey,
    table,
    (body: SchemaTables[T]['create']) => createSchemaValue(projectKey, table, body).then(r => r.data),
    undefined,
    (rows, _input, created) => [...rows, created],
  );

export interface SchemaUpdateInput<T extends SchemaTable> {
  name: string;
  body: SchemaTables[T]['update'];
}

export const useUpdateSchemaValue = <T extends SchemaTable>(projectKey: string, table: T) =>
  useSchemaMutation(
    projectKey,
    table,
    ({ name, body }: SchemaUpdateInput<T>) => updateSchemaValue(projectKey, table, name, body).then(r => r.data),
    (rows, { name, body }) => {
      let next = rows.map(r => (r.name === name ? { ...r, ...body } : r));
      if ('is_default' in body && body.is_default) {
        next = next.map(r => ('is_default' in r ? { ...r, is_default: r.name === (body.name ?? name) } : r));
      }
      if (body.position !== undefined) {
        const moving = next.find(r => r.name === (body.name ?? name));
        if (moving) {
          const rest = next.filter(r => r !== moving);
          rest.splice(body.position, 0, moving);
          next = rest.map((r, position) => ({ ...r, position }));
        }
      }
      return next as SchemaValue<T>[];
    },
  );

// Not optimistic: a refused rename keeps its editor open, which a row renamed ahead of the answer would remount.
export const useRenameSchemaValue = <T extends SchemaTable>(projectKey: string, table: T) =>
  useSchemaMutation(
    projectKey,
    table,
    ({ name, to }: { name: string; to: string }) =>
      updateSchemaValue(projectKey, table, name, { name: to } as SchemaTables[T]['update']).then(r => r.data),
    undefined,
    (rows, { name }, renamed) => rows.map(r => (r.name === name ? renamed : r)),
  );

export const useDeleteSchemaValue = <T extends SchemaTable>(projectKey: string, table: T) =>
  useSchemaMutation(
    projectKey,
    table,
    ({ name, moveTo }: { name: string; moveTo?: string }) =>
      deleteSchemaValue(projectKey, table, name, moveTo).then(r => r.data),
    undefined,
    (rows, { name }) => rows.filter(r => r.name !== name),
  );
