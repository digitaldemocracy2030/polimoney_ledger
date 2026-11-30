'use client';

import { useState } from 'react';
import { Alert, Button, Drawer, Group, Loader, Modal, Stack, Text } from '@mantine/core';
import { apiFetch } from '@/lib/api-client';
import { JournalForm, getFormEditError } from '@/components/journals/JournalForm';
import type {
  AccountCode,
  Contact,
  EditableJournal,
  SubAccount,
} from '@/components/journals/JournalForm';

/** 仕訳の編集・削除に要る台帳の情報（台帳画面から渡す） */
export interface JournalEditContext {
  ledgerType: 'organization' | 'election';
  ledgerId: string;
  accountCodes: AccountCode[];
  contacts: Contact[];
  subAccounts: SubAccount[];
  canManageContacts: boolean;
  /** ログイン中のユーザー ID */
  currentUserId: string;
  /** 自分が起票した下書きを変更できるか（submitJournal） */
  canEditDraft: boolean;
  /** 他のメンバーが起票した下書きを変更できるか（approveJournal） */
  canEditOthersDraft: boolean;
  /** 承認済みの仕訳を変更できるか（registerJournal） */
  canEditApproved: boolean;
  /** 締め済みの年度なら変更しない */
  isReadOnly?: boolean;
  /** 変更・削除の後に呼ぶ（一覧の再取得） */
  onChanged: () => void;
}

interface JournalRowActionsProps {
  journal: {
    id: string;
    description: string;
    status: 'draft' | 'approved';
    submitted_by_user_id?: string | null;
  };
  context: JournalEditContext;
}

/** 仕訳一覧の行の「編集」「削除」 */
export function JournalRowActions({ journal, context }: JournalRowActionsProps) {
  const [editOpened, setEditOpened] = useState(false);
  const [editing, setEditing] = useState<EditableJournal | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [deleteOpened, setDeleteOpened] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // API の assertCanModify と同じ条件（ボタンを押してから 403 にならないように）
  const isSubmitter = !!context.currentUserId && journal.submitted_by_user_id === context.currentUserId;
  const canModify =
    !context.isReadOnly &&
    (journal.status === 'approved'
      ? context.canEditApproved
      : (isSubmitter && context.canEditDraft) || context.canEditOthersDraft);
  if (!canModify) return null;

  const openEdit = async () => {
    setEditOpened(true);
    setEditing(null);
    setEditError(null);
    try {
      const res = await apiFetch(`/v1/journals/${journal.id}`);
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error || '仕訳の取得に失敗しました');
      const data = (body?.journal ?? body) as EditableJournal;
      const editError = getFormEditError(data, context.accountCodes);
      if (editError) throw new Error(editError);
      setEditing(data);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : '仕訳の取得に失敗しました');
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await apiFetch(`/v1/journals/${journal.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error || '削除に失敗しました');
      }
      setDeleteOpened(false);
      context.onChanged();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : '削除に失敗しました');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <Group gap={4} wrap="nowrap">
        <Button variant="subtle" size="xs" onClick={openEdit}>
          編集
        </Button>
        <Button
          variant="subtle"
          size="xs"
          color="red"
          onClick={() => {
            setDeleteError(null);
            setDeleteOpened(true);
          }}
        >
          削除
        </Button>
      </Group>

      <Drawer
        opened={editOpened}
        onClose={() => setEditOpened(false)}
        title={<Text fw={700} size="lg">仕訳を編集</Text>}
        position="right"
        size="85%"
        padding="md"
      >
        {editError ? (
          <Alert color="red">{editError}</Alert>
        ) : editing ? (
          <JournalForm
            ledgerType={context.ledgerType}
            ledgerId={context.ledgerId}
            accountCodes={context.accountCodes}
            contacts={context.contacts}
            subAccounts={context.subAccounts}
            canManageContacts={context.canManageContacts}
            journal={editing}
            onSuccess={() => {
              setEditOpened(false);
              context.onChanged();
            }}
            onCancel={() => setEditOpened(false)}
          />
        ) : (
          <Stack align="center" py="xl">
            <Loader />
          </Stack>
        )}
      </Drawer>

      <Modal
        opened={deleteOpened}
        onClose={() => setDeleteOpened(false)}
        title={<Text fw={700}>仕訳を削除</Text>}
        centered
      >
        <Stack>
          <Text size="sm">
            「{journal.description}」を削除します。添付した証憑も消え、元に戻せません。
          </Text>
          {journal.status === 'approved' && (
            <Text size="sm" c="dimmed">
              承認済みの仕訳なので、公開データ（Polimoney）からも消します。
            </Text>
          )}
          {deleteError && <Alert color="red">{deleteError}</Alert>}
          <Group justify="flex-end">
            <Button variant="subtle" onClick={() => setDeleteOpened(false)} disabled={deleting}>
              キャンセル
            </Button>
            <Button color="red" onClick={handleDelete} loading={deleting}>
              削除する
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}
