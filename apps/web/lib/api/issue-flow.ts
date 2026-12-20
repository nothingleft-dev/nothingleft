import type { IssueFlowSetup, PutIssueFlowSetup } from '@nothingleft/types';
import { api } from '@lib/api/client';

const base = (key: string) => `/v1/projects/${encodeURIComponent(key)}/issue-flow`;

export const getIssueFlowSetup = (key: string) => api.get<IssueFlowSetup>(base(key));

export const putIssueFlowSetup = (key: string, body: PutIssueFlowSetup) => api.put<IssueFlowSetup>(base(key), { body });

export const resetIssueFlowSetup = (key: string) => api.delete<IssueFlowSetup>(base(key));
