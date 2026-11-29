'use client';

import { useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Group,
  SegmentedControl,
  Stack,
  Table,
  Text,
  Title,
} from '@mantine/core';
import Link from 'next/link';
import { JournalRowActions } from '@/components/journals/JournalRowActions';
import type { JournalEditContext } from '@/components/journals/JournalRowActions';

interface AccountCode {
  code: string;
  name: string;
  type: string;
}

interface JournalEntry {
  id: string;
  account_code: string;
  debit_amount: number;
  credit_amount: number;
}

interface Journal {
  id: string;
  journal_date: string;
  description: string;
  status: 'draft' | 'approved';
  contact_id: string | null;
  submitted_by_user_id?: string | null;
  created_at: string;
  journal_entries: JournalEntry[];
  /** 仕訳 → 関係者は多対一なので PostgREST はオブジェクトで返す */
  contacts: { name: string } | null;
}

interface JournalListProps {
  journals: Journal[];
  basePath: string;
  accountCodes?: AccountCode[];
  /** 渡すと各行に「編集」「削除」を出す（権限が無い行には出さない） */
  editContext?: JournalEditContext;
}

function createAccountNameGetter(accountCodes?: AccountCode[]): (code: string) => string {
  const accountMap = new Map<string, string>();
  if (accountCodes) {
    for (const ac of accountCodes) {
      accountMap.set(ac.code, ac.name);
    }
  }
  return (code: string) => accountMap.get(code) || code;
}

function formatAmount(amount: number): string {
  return new Intl.NumberFormat('ja-JP').format(amount);
}

function formatDate(dateStr: string): string {
  const date = new Date(dateStr);
  return date.toLocaleDateString('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

/** 仕訳の金額（借方の合計。貸借が一致する仕訳では貸方の合計と同じ） */
function calculateTotal(entries: JournalEntry[]): number {
  return entries.reduce((sum, entry) => sum + entry.debit_amount, 0);
}

type JournalKind = 'income' | 'expense' | 'transfer';

const KIND_LABELS: Record<JournalKind, { label: string; color: string }> = {
  income: { label: '収入', color: 'blue' },
  expense: { label: '支出', color: 'red' },
  transfer: { label: '振替', color: 'gray' },
};

/** 勘定科目の種類（Hub の勘定科目。無ければコードの接頭辞から推定する） */
function createAccountTypeGetter(accountCodes?: AccountCode[]): (code: string) => string | undefined {
  const typeMap = new Map<string, string>();
  for (const ac of accountCodes ?? []) typeMap.set(ac.code, ac.type);
  return (code: string) => {
    const type = typeMap.get(code);
    if (type) return type;
    if (code.startsWith('EXP_')) return 'expense';
    if (code.startsWith('REV_')) return 'revenue';
    if (code.startsWith('SUBSIDY_')) return 'subsidy';
    if (code.startsWith('EQUITY_')) return 'equity';
    return undefined;
  };
}

/**
 * 収入・支出・振替のどれか。借方に費用があれば支出、貸方に収入（公費負担・元入金などの純資産を含む。
 * 登録フォームの「収入」と同じ）があれば収入、どちらも無ければ（資産どうしの移動など）振替
 */
function getJournalKind(
  entries: JournalEntry[],
  getAccountType: (code: string) => string | undefined,
): JournalKind {
  if (entries.some((e) => e.debit_amount > 0 && getAccountType(e.account_code) === 'expense')) {
    return 'expense';
  }
  if (
    entries.some((e) => {
      const type = getAccountType(e.account_code);
      return e.credit_amount > 0 && (type === 'revenue' || type === 'subsidy' || type === 'equity');
    })
  ) {
    return 'income';
  }
  return 'transfer';
}

export function JournalList({ journals, basePath, accountCodes, editContext }: JournalListProps) {
  const [filter, setFilter] = useState<string>('all');
  const getAccountName = useMemo(() => createAccountNameGetter(accountCodes), [accountCodes]);
  const getAccountType = useMemo(() => createAccountTypeGetter(accountCodes), [accountCodes]);

  const filteredJournals = useMemo(() => {
    return journals.filter((j) => {
      if (filter === 'all') return true;
      return j.status === filter;
    });
  }, [journals, filter]);

  const draftCount = journals.filter((j) => j.status === 'draft').length;
  const approvedCount = journals.filter((j) => j.status === 'approved').length;

  const totals = useMemo(() => {
    return filteredJournals.reduce(
      (acc, j) => {
        const kind = getJournalKind(j.journal_entries, getAccountType);
        const amount = calculateTotal(j.journal_entries);
        if (kind === 'income') acc.income += amount;
        else if (kind === 'expense') acc.expense += amount;
        return acc;
      },
      { income: 0, expense: 0 },
    );
  }, [filteredJournals, getAccountType]);

  return (
    <div>
      <Group justify="space-between" wrap="wrap" mb="md">
        <SegmentedControl
          value={filter}
          onChange={setFilter}
          data={[
            { label: `すべて (${journals.length})`, value: 'all' },
            { label: `下書き ${draftCount}`, value: 'draft' },
            { label: `承認済 ${approvedCount}`, value: 'approved' },
          ]}
        />
        <Group gap="sm">
          <Text size="sm" c="blue" fw={500}>
            収入: ¥{formatAmount(totals.income)}
          </Text>
          <Text size="sm" c="dimmed">|</Text>
          <Text size="sm" c="red" fw={500}>
            支出: ¥{formatAmount(totals.expense)}
          </Text>
        </Group>
      </Group>

      {filteredJournals.length === 0 ? (
        <Stack align="center" py="xl">
          <Text size="3rem">📋</Text>
          <Text c="dimmed">仕訳がありません</Text>
        </Stack>
      ) : (
        <Table.ScrollContainer minWidth={editContext ? 860 : 700}>
          <Table striped highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>収支</Table.Th>
                <Table.Th>日付</Table.Th>
                <Table.Th>借方</Table.Th>
                <Table.Th>貸方</Table.Th>
                <Table.Th>摘要</Table.Th>
                <Table.Th>取引先</Table.Th>
                <Table.Th ta="right">金額</Table.Th>
                <Table.Th>ステータス</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {filteredJournals.map((journal) => {
                const kind = getJournalKind(journal.journal_entries, getAccountType);
                const amount = calculateTotal(journal.journal_entries);
                const debitEntries = journal.journal_entries.filter((e) => e.debit_amount > 0);
                const creditEntries = journal.journal_entries.filter((e) => e.credit_amount > 0);

                return (
                  <Table.Tr key={journal.id}>
                    <Table.Td>
                      <Badge color={KIND_LABELS[kind].color} size="sm">
                        {KIND_LABELS[kind].label}
                      </Badge>
                    </Table.Td>
                    <Table.Td style={{ whiteSpace: 'nowrap' }}>
                      {journal.journal_date ? formatDate(journal.journal_date) : (
                        <Text c="dimmed">-</Text>
                      )}
                    </Table.Td>
                    <Table.Td>
                      {debitEntries.map((e, i) => (
                        <Text key={i} size="sm" c="blue">{getAccountName(e.account_code)}</Text>
                      ))}
                    </Table.Td>
                    <Table.Td>
                      {creditEntries.map((e, i) => (
                        <Text key={i} size="sm" c="violet">{getAccountName(e.account_code)}</Text>
                      ))}
                    </Table.Td>
                    <Table.Td>
                      <Text truncate="end" maw={200}>{journal.description}</Text>
                    </Table.Td>
                    <Table.Td>
                      {journal.contacts?.name || <Text c="dimmed">-</Text>}
                    </Table.Td>
                    <Table.Td ta="right" ff="monospace">
                      ¥{formatAmount(amount)}
                    </Table.Td>
                    <Table.Td>
                      <Badge color={journal.status === 'approved' ? 'green' : 'yellow'} size="sm">
                        {journal.status === 'approved' ? '承認済' : '下書き'}
                      </Badge>
                    </Table.Td>
                    <Table.Td>
                      <Group gap={4} wrap="nowrap">
                        <Button
                          component={Link}
                          href={`/journals/${journal.id}`}
                          variant="subtle"
                          size="xs"
                        >
                          詳細
                        </Button>
                        {editContext && (
                          <JournalRowActions journal={journal} context={editContext} />
                        )}
                      </Group>
                    </Table.Td>
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      )}
    </div>
  );
}
