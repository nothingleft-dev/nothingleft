'use client';

import { Layers, Users } from 'lucide-react';
import { ProjectMark } from '@components/projects/project-mark';
import { MemberAvatar } from '@components/issues/member-avatar';
import { ReportMultiPicker, ReportPicker } from '@components/reports/report-picker';
import { useMembers } from '@hooks/use-members';
import { useProjects } from '@hooks/use-projects';
import { useSavedViews } from '@hooks/use-saved-views';
import { useSession } from '@hooks/use-session';

const splitList = (value: string) => (value ? value.split(',').filter(Boolean) : []);

export function ProjectsPicker({ value, onChange }: { value: string; onChange: (value: string | null) => void }) {
  const projects = useProjects();
  const options = (projects.data ?? []).map(p => ({
    value: p.key,
    label: p.name,
    hint: p.key,
    mark: <ProjectMark project={p} size="xs" />,
  }));
  return (
    <ReportMultiPicker
      label="Projects"
      values={splitList(value)}
      options={options}
      loading={projects.isPending}
      searchable={options.length > 8}
      onChange={keys => onChange(keys.length ? keys.join(',') : null)}
      none="All projects"
      many={n => `${n} projects`}
      clearLabel="All projects"
      clearMark={<Layers aria-hidden className="size-4 flex-none text-text-secondary" />}
    />
  );
}

export function ProjectPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const projects = useProjects();
  return (
    <ReportPicker
      label="Project"
      value={value}
      fallback={value || (projects.data?.length === 0 ? 'None' : 'Choose one')}
      options={(projects.data ?? []).map(p => ({
        value: p.key,
        label: p.name,
        hint: p.key,
        mark: <ProjectMark project={p} size="xs" />,
      }))}
      loading={projects.isPending}
      searchable={(projects.data?.length ?? 0) > 8}
      disabled={projects.data?.length === 0}
      onChange={onChange}
    />
  );
}

const VISIBILITY_GROUP = { private: 'Only you', project: 'Project', org: 'Organisation' } as const;

export function ViewPicker({
  value,
  project,
  onChange,
}: {
  value: string;
  project?: string;
  onChange: (value: string | null) => void;
}) {
  const views = useSavedViews();
  const options = [
    { value: '', label: 'None' },
    ...(views.data ?? [])
      .filter(v => !project || v.project === null || v.project.key === project)
      .map(v => ({ value: v.name, label: v.name, group: VISIBILITY_GROUP[v.visibility] })),
  ];
  return (
    <ReportPicker
      label="Saved view"
      value={value}
      fallback={value || 'None'}
      options={options}
      loading={views.isPending}
      searchable={options.length > 8}
      onChange={v => onChange(v || null)}
    />
  );
}

const PickerAvatar = ({ name, avatarUrl }: { name: string; avatarUrl: string | null }) => (
  <MemberAvatar member={{ name, avatar_url: avatarUrl }} className="size-5 flex-none" />
);

/** Usernames, `me` among them; none chosen is everyone. Each report says what its address means by none. */
export function PeoplePicker({
  values,
  onChange,
}: {
  values: readonly string[];
  onChange: (values: string[]) => void;
}) {
  const session = useSession();
  const slug = session.status === 'signed-in' ? session.user.current_organization_slug : null;
  const members = useMembers(slug, { limit: 200 });
  const me = session.status === 'signed-in' ? session.user : null;
  const options = [
    {
      value: 'me',
      label: 'Me',
      ...(me ? { mark: <PickerAvatar name={me.name} avatarUrl={me.avatar_url} /> } : {}),
    },
    ...(members.data ?? [])
      .filter(m => m.email === null || m.email !== me?.email)
      .map(m => ({
        value: m.username,
        label: m.name,
        group: 'People',
        mark: <PickerAvatar name={m.name} avatarUrl={m.avatar_url} />,
      })),
  ];
  return (
    <ReportMultiPicker
      label="People"
      values={values}
      options={options}
      loading={members.isPending}
      searchable
      onChange={onChange}
      none="Everyone"
      many={n => `${n} people`}
      clearLabel="Everyone"
      clearMark={<Users aria-hidden className="size-5 flex-none p-0.5 text-text-secondary" />}
      filterPlaceholder="Filter people…"
    />
  );
}
