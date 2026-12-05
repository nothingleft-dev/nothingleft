'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Route } from 'next';
import { Maximize2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@components/dialog';
import { DialogBody } from '@components/dialog-body';
import { Tooltip, TooltipContent, TooltipTrigger } from '@components/tooltip';
import { Kbd } from '@components/kbd';
import {
  DraftChips,
  DraftError,
  DraftParentChip,
  DraftProjectPicker,
  DraftText,
  NoWritableProject,
} from '@components/issues/draft-fields';
import { TITLE_INPUT_ID, parkDraft, useIssueDraft, type IssueDraft } from '@components/issues/use-issue-draft';
import { issuePath } from '@lib/issue-path';
import { cn } from '@lib/utils';
import { PendingButton } from '@components/pending-button';

interface CreateIssueDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  routeProject: string | null;
  parent?: string | null;
}

export function CreateIssueDialog({ open, onOpenChange, routeProject, parent = null }: CreateIssueDialogProps) {
  const router = useRouter();
  const [createMore, setCreateMore] = useState(false);
  const draft = useIssueDraft({
    routeProject,
    parent,
    onCreated: issue => {
      toastCreated(issue, () => router.push(issuePath(issue)));
      if (!createMore) onOpenChange(false);
      else requestAnimationFrame(() => document.getElementById(TITLE_INPUT_ID)?.focus());
    },
  });

  const openFullPage = () => {
    parkDraft(draft.park());
    onOpenChange(false);
    const project = draft.project ? `?project=${draft.project.key}` : '';
    router.push(`/new-issue${project}` as Route);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        // Anchored near the top, so a tag row, a field or an error grows the dialog downward and the header stays put.
        className={cn(
          'gap-0 p-0 sm:top-[10dvh] sm:max-h-[86dvh] sm:translate-y-0',
          draft.noWritableProject ? 'sm:max-w-md' : 'sm:max-w-3xl',
        )}
        showCloseButton={!draft.noWritableProject}
        aria-describedby="create-issue-description"
      >
        {/* py-4 centres the row on the close button's line. */}
        <DialogHeader className="flex-row items-center gap-2 border-b py-4 pr-12 pl-4 text-left">
          {draft.noWritableProject ? null : (
            <>
              <DraftProjectPicker draft={draft} />
              <span className="text-text-muted">/</span>
            </>
          )}
          <DialogTitle className="text-sm font-semibold">{draft.parent ? 'New subtask' : 'New issue'}</DialogTitle>
          {draft.parent ? <DraftParentChip draft={draft} /> : null}
          <DialogDescription id="create-issue-description" className="sr-only">
            Only a title is required. Everything else starts at the project&apos;s defaults.
          </DialogDescription>
          {draft.noWritableProject ? null : (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="ml-auto text-text-secondary"
                  aria-label="Open in full page"
                  disabled={draft.uploader.busy}
                  onClick={openFullPage}
                >
                  <Maximize2 />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Open in full page</TooltipContent>
            </Tooltip>
          )}
        </DialogHeader>

        {draft.noWritableProject ? (
          <>
            <div className="p-4">
              <NoWritableProject />
            </div>
            <div className="flex justify-end border-t px-4 py-3">
              <DialogClose asChild>
                <Button variant="outline">Close</Button>
              </DialogClose>
            </div>
          </>
        ) : (
          <form
            noValidate
            className="flex flex-col"
            onSubmit={event => {
              event.preventDefault();
              draft.submit();
            }}
            onKeyDown={event => {
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                draft.submit();
              }
            }}
          >
            <DialogBody className="m-0 p-0" aria-busy={draft.pending}>
              <div className="px-4 pt-4">
                <DraftText draft={draft} />
              </div>
              {draft.project ? (
                <div className="px-4 pt-2 pb-4">
                  <DraftChips draft={draft} project={draft.project} />
                </div>
              ) : null}
            </DialogBody>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t px-4 py-3">
              <DraftError draft={draft} className="basis-full" />
              <CreateMoreToggle on={createMore} onChange={setCreateMore} />
              <CreateButton draft={draft} className="ml-auto" />
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function toastCreated(issue: { key: string }, open: () => void) {
  toast.success(
    <span>
      Created <span className="font-mono text-xs">{issue.key}</span>.
    </span>,
    { action: { label: 'Open', onClick: open } },
  );
}

export function CreateMoreToggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => onChange(!on)}
      className="flex items-center gap-2 rounded-sm px-1 text-xs text-text-secondary hover:text-text"
    >
      <span aria-hidden className={cn('relative h-4 w-7 rounded-full bg-active transition-colors', on && 'bg-ink')}>
        <span
          className={cn(
            'absolute top-0.5 left-0.5 size-3 rounded-full bg-surface transition-transform',
            on && 'translate-x-3',
          )}
        />
      </span>
      Create another
    </button>
  );
}

export function CreateButton({ draft, className }: { draft: IssueDraft; className?: string }) {
  return (
    <PendingButton
      type="submit"
      className={cn('gap-2', className)}
      disabled={!draft.canSubmit}
      pending={draft.pending || draft.uploader.busy}
      pendingLabel={draft.pending ? 'Creating…' : 'Uploading…'}
      after={<ShortcutHint />}
    >
      {draft.faulted ? 'Try again' : 'Create issue'}
    </PendingButton>
  );
}

/** Drawn in the button's own ink, so it dims with the button rather than vanishing on the disabled fill. */
export function ShortcutHint() {
  return <Kbd className="h-4 border-b border-current/35 bg-transparent text-current">⌘↵</Kbd>;
}
