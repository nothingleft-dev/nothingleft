'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { IssueFlowMeasure, IssueFlowSetup, PutIssueFlowSetup } from '@nothingleft/types';
import { getIssueFlowSetup, putIssueFlowSetup, resetIssueFlowSetup } from '@lib/api/issue-flow';
import { POLL } from '@lib/query/poll';
import { queryKeys } from '@lib/query/keys';

export function useIssueFlowSetup(projectKey: string) {
  return useQuery({
    queryKey: queryKeys.issueFlowSetup(projectKey),
    refetchInterval: POLL.admin,
    queryFn: () => getIssueFlowSetup(projectKey).then(r => r.data),
    staleTime: 60_000,
  });
}

function drawn(setup: IssueFlowSetup, body: PutIssueFlowSetup): IssueFlowSetup {
  const fieldName = new Map(setup.person_fields.map(f => [f.slug, f.name]));
  const measures: IssueFlowMeasure[] = body.measures.map(m => ({
    name: m.name,
    color: m.color,
    event: m.event,
    into: m.into,
    from: m.from ?? null,
    credit: {
      kind: m.credit.kind,
      field: m.credit.field ? { slug: m.credit.field, name: fieldName.get(m.credit.field) ?? m.credit.field } : null,
    },
    show_rate: m.show_rate,
  }));
  return { ...setup, is_default: false, measures };
}

function useSetupWrite<TInput>(
  projectKey: string,
  fn: (input: TInput) => Promise<IssueFlowSetup>,
  draw?: (setup: IssueFlowSetup, input: TInput) => IssueFlowSetup,
) {
  const client = useQueryClient();
  const key = queryKeys.issueFlowSetup(projectKey);
  return useMutation({
    mutationFn: fn,
    onMutate: async (input: TInput) => {
      await client.cancelQueries({ queryKey: key });
      const previous = client.getQueryData<IssueFlowSetup>(key);
      if (previous && draw) client.setQueryData(key, draw(previous, input));
      return { previous };
    },
    onError: (_error, _input, context) => {
      if (context?.previous) client.setQueryData(key, context.previous);
    },
    onSuccess: result => client.setQueryData(key, result),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: key });
      void client.invalidateQueries({ queryKey: ['reports', 'issue-flow'] });
    },
  });
}

// `drawEarly: false` for the measure editor: a drawn rename would unmount it, and a refusal would remount it without the draft.
export const useSaveIssueFlowSetup = (projectKey: string, { drawEarly = true }: { drawEarly?: boolean } = {}) =>
  useSetupWrite(
    projectKey,
    (body: PutIssueFlowSetup) => putIssueFlowSetup(projectKey, body).then(r => r.data),
    drawEarly ? drawn : undefined,
  );

// The defaults resolve from the project's statuses on the server, so nothing is drawn early.
export const useResetIssueFlowSetup = (projectKey: string) =>
  useSetupWrite(projectKey, () => resetIssueFlowSetup(projectKey).then(r => r.data));
