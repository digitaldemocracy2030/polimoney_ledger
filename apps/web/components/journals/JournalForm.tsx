'use client';

import { apiFetch } from '@/lib/api-client';

import { useEffect, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  FileInput,
  Group,
  NativeSelect,
  NumberInput,
  Radio,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Textarea,
  Title,
} from '@mantine/core';
import { IconAlertTriangle, IconInfoCircle, IconUserPlus } from '@tabler/icons-react';
import { useRouter } from 'next/navigation';
import { AddContactModal } from '@/components/contacts/AddContactModal';
import { RECEIPT_MAX_SIZE, RECEIPT_MIME_EXTENSIONS } from '@polimoney-ledger/shared/receipts.ts';

export interface AccountCode {
  code: string;
  name: string;
  type: string;
  report_category: string;
  ledger_type: string;
  is_public_subsidy_eligible?: boolean;
}

export interface Contact {
  id: string;
  name: string;
  contact_type: string;
  address?: string | null;
  occupation?: string | null;
  hub_organization_id?: string | null;
}

export interface SubAccount {
  id: string;
  name: string;
  parent_account_code: string;
}

type EntryType = 'expense' | 'revenue' | 'transfer';

/** 編集する仕訳（GET /v1/journals/:id の journal） */
export interface EditableJournal {
  id: string;
  journal_date: string;
  description: string;
  status: 'draft' | 'approved';
  contact_id: string | null;
  classification: string | null;
  non_monetary_basis: string | null;
  notes: string | null;
  amount_political_grant: number | null;
  amount_political_fund: number | null;
  amount_public_subsidy: number | null;
  is_receipt_hard_to_collect: boolean;
  receipt_hard_to_collect_reason: string | null;
  is_asset_acquisition: boolean;
  asset_type: string | null;
  journal_entries: {
    account_code: string;
    sub_account_id: string | null;
    debit_amount: number;
    credit_amount: number;
  }[];
}

/**
 * フォームで編集できない仕訳なら、その理由を返す（編集できれば null）。
 * 借方 1 行・貸方 1 行で、どちらの科目もフォームの選択肢にある仕訳だけ編集できる
 * （選択肢に無い科目は画面に出ないまま保存されてしまうため）
 */
export function getFormEditError(journal: EditableJournal, accountCodes: AccountCode[]): string | null {
  const entries = journal.journal_entries;
  const debit = entries.filter((e) => e.debit_amount > 0);
  const credit = entries.filter((e) => e.credit_amount > 0);
  if (entries.length !== 2 || debit.length !== 1 || credit.length !== 1) {
    return '明細が 3 行以上ある仕訳は、この画面では編集できません';
  }
  const options = accountOptions(inferEntryType(journal, accountCodes), accountCodes);
  const ok =
    options.debit.some((a) => a.code === debit[0].account_code) &&
    (options.credit.some((a) => a.code === credit[0].account_code) ||
      credit[0].account_code === PUBLIC_SUBSIDY_ACCOUNT_CODE);
  return ok ? null : 'この仕訳の勘定科目は、この画面では編集できません';
}

/** 支出・収入・振替ごとの、借方・貸方の科目の選択肢（フォームの表示と同じ） */
function accountOptions(entryType: EntryType, accountCodes: AccountCode[]) {
  const assets = accountCodes.filter((a) => a.type === 'asset');
  if (entryType === 'expense') {
    return { debit: accountCodes.filter((a) => a.type === 'expense'), credit: assets };
  }
  if (entryType === 'revenue') {
    return {
      debit: assets,
      credit: accountCodes.filter((a) => a.type === 'revenue' || a.type === 'equity'),
    };
  }
  return { debit: assets, credit: assets };
}

/** 仕訳の明細から、フォームの支出・収入・振替のどれかを決める */
function inferEntryType(journal: EditableJournal, accountCodes: AccountCode[]): EntryType {
  const typeOf = (code?: string) =>
    accountCodes.find((a) => a.code === code)?.type ??
    (code?.startsWith('EXP_') ? 'expense' : code?.startsWith('REV_') ? 'revenue' : undefined);
  const debit = journal.journal_entries.find((e) => e.debit_amount > 0);
  const credit = journal.journal_entries.find((e) => e.credit_amount > 0);
  if (typeOf(debit?.account_code) === 'expense') return 'expense';
  const creditType = typeOf(credit?.account_code);
  if (creditType === 'revenue' || creditType === 'equity' || credit?.account_code.startsWith('SUBSIDY_')) {
    return 'revenue';
  }
  return 'transfer';
}

/** 0 や null は空欄にする（数値の入力欄の初期値） */
function amountText(value: number | null | undefined): string {
  return value ? String(value) : '';
}

interface JournalFormProps {
  ledgerType: 'organization' | 'election';
  ledgerId: string;
  accountCodes: AccountCode[];
  contacts: Contact[];
  subAccounts: SubAccount[];
  selectedYear?: number;
  /**
   * 即時登録（registerJournal 権限）できるか。false の場合は「承認申請」として
   * 下書き（draft）で登録する（SPEC 3.4）。ロールは GET /v1/me の ledgers[].role から決める
   */
  canRegister?: boolean;
  /** 関係者を追加できるか（manageContacts 権限）。true なら台帳に紐付けて関係者を登録できる */
  canManageContacts?: boolean;
  /** 渡すと編集モード（PUT /v1/journals/:id）。状態（下書き・承認済）は変えない */
  journal?: EditableJournal;
  onSuccess?: () => void;
  onCancel?: () => void;
}

const PUBLIC_SUBSIDY_ELIGIBLE_CODES = ['EXP_PRINTING_ELEC', 'EXP_ADVERTISING_ELEC'];
const THRESHOLD_AMOUNT = 50000;
const PUBLIC_SUBSIDY_ACCOUNT_CODE = 'SUBSIDY_PUBLIC';

/** 証憑ファイルを検証し、問題があればエラーメッセージを返す */
function validateReceiptFile(file: File): string | null {
  if (!Object.hasOwn(RECEIPT_MIME_EXTENSIONS, file.type)) {
    return '証憑ファイルは JPEG・PNG・GIF・PDF のいずれかを選択してください';
  }
  if (file.size > RECEIPT_MAX_SIZE) {
    return '証憑ファイルのサイズは5MB以下にしてください';
  }
  return null;
}

function getDefaultDate(selectedYear?: number): string {
  const now = new Date();
  const currentYear = now.getFullYear();
  if (!selectedYear || selectedYear === currentYear) return now.toISOString().split('T')[0];
  return `${selectedYear}-01-01`;
}

export function JournalForm({
  ledgerType,
  ledgerId,
  accountCodes,
  contacts: initialContacts,
  subAccounts,
  selectedYear,
  canRegister = true,
  canManageContacts = false,
  journal,
  onSuccess,
  onCancel,
}: JournalFormProps) {
  const router = useRouter();
  const isEdit = !!journal;
  // 関係者が未設定のまま登録された仕訳は、編集でも未設定のまま保存できる（新規登録では必須）
  const isContactRequired = !(isEdit && !journal?.contact_id);
  const initialDebit = journal?.journal_entries.find((e) => e.debit_amount > 0);
  const initialCredit = journal?.journal_entries.find((e) => e.credit_amount > 0);
  const [entryType, setEntryType] = useState<EntryType>(() =>
    journal ? inferEntryType(journal, accountCodes) : 'expense',
  );
  const [date, setDate] = useState(journal?.journal_date ?? getDefaultDate(selectedYear));
  const [description, setDescription] = useState(journal?.description ?? '');
  const [amount, setAmount] = useState(amountText(initialDebit?.debit_amount));
  const [contactsList, setContactsList] = useState<Contact[]>(initialContacts);
  const [contactId, setContactId] = useState(journal?.contact_id ?? '');
  const [debitAccountCode, setDebitAccountCode] = useState(initialDebit?.account_code ?? '');
  const [creditAccountCode, setCreditAccountCode] = useState(initialCredit?.account_code ?? '');
  const [debitSubAccountId, setDebitSubAccountId] = useState(initialDebit?.sub_account_id ?? '');
  const [creditSubAccountId, setCreditSubAccountId] = useState(initialCredit?.sub_account_id ?? '');
  // 編集では元の値（未設定なら未選択）のままにする。新規は「選挙運動」
  const [classification, setClassification] = useState<'' | 'pre-campaign' | 'campaign'>(() =>
    !journal
      ? 'campaign'
      : journal.classification === 'pre-campaign' || journal.classification === 'campaign'
        ? journal.classification
        : '',
  );
  const [politicalGrantAmount, setPoliticalGrantAmount] = useState(amountText(journal?.amount_political_grant));
  const [politicalFundAmount, setPoliticalFundAmount] = useState(amountText(journal?.amount_political_fund));
  const [publicSubsidyAmount, setPublicSubsidyAmount] = useState(amountText(journal?.amount_public_subsidy));
  const [isFullPublicSubsidy, setIsFullPublicSubsidy] = useState(
    initialCredit?.account_code === PUBLIC_SUBSIDY_ACCOUNT_CODE,
  );
  const [nonMonetaryBasis, setNonMonetaryBasis] = useState(journal?.non_monetary_basis ?? '');
  const [notes, setNotes] = useState(journal?.notes ?? '');
  const [isReceiptHardToCollect, setIsReceiptHardToCollect] = useState(
    journal?.is_receipt_hard_to_collect ?? false,
  );
  const [receiptHardToCollectReason, setReceiptHardToCollectReason] = useState(
    journal?.receipt_hard_to_collect_reason ?? '',
  );
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [isAssetAcquisition, setIsAssetAcquisition] = useState(journal?.is_asset_acquisition ?? false);
  const [assetType, setAssetType] = useState(journal?.asset_type ?? '');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showAddContactModal, setShowAddContactModal] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const assetAccounts = accountCodes.filter((a) => a.type === 'asset');
  const expenseAccounts = accountCodes.filter((a) => a.type === 'expense');
  const revenueAccounts = accountCodes.filter((a) => a.type === 'revenue' || a.type === 'equity');

  // 支出・収入・振替を切り替えたら勘定科目を選び直す（編集の初期値を消さないよう、切り替えたときだけ）
  const changeEntryType = (next: EntryType) => {
    if (next === entryType) return;
    setEntryType(next);
    setDebitAccountCode('');
    setCreditAccountCode('');
    setDebitSubAccountId('');
    setCreditSubAccountId('');
  };

  const getSubAccountsFor = (accountCode: string) =>
    subAccounts.filter((s) => s.parent_account_code === accountCode);

  const showPublicSubsidyField =
    ledgerType === 'election' &&
    entryType === 'expense' &&
    PUBLIC_SUBSIDY_ELIGIBLE_CODES.includes(debitAccountCode);

  useEffect(() => {
    if (isFullPublicSubsidy && publicSubsidyAmount) {
      setAmount(publicSubsidyAmount);
      setCreditAccountCode(PUBLIC_SUBSIDY_ACCOUNT_CODE);
    }
  }, [isFullPublicSubsidy, publicSubsidyAmount]);

  useEffect(() => {
    if (!showPublicSubsidyField) setIsFullPublicSubsidy(false);
  }, [showPublicSubsidyField]);

  useEffect(() => {
    if (!isAssetAcquisition) setAssetType('');
  }, [isAssetAcquisition]);

  const selectedContact = contactsList.find((c) => c.id === contactId);
  const amountNum = Number(amount) || 0;
  const isOver50k = amountNum > THRESHOLD_AMOUNT;
  const showAddressWarning =
    isOver50k && entryType !== 'transfer' && selectedContact && !selectedContact.address;
  const showOccupationWarning =
    isOver50k &&
    entryType === 'revenue' &&
    selectedContact?.contact_type === 'person' &&
    !selectedContact.occupation;

  const assetTypes = [
    { value: 'land', label: '土地' },
    { value: 'building', label: '建物' },
    { value: 'vehicle', label: '車両・動産' },
    { value: 'securities', label: '有価証券' },
    { value: 'facility_rights', label: '施設利用権' },
    { value: 'deposit', label: '敷金・保証金' },
  ];

  const handleSubmitWithStatus = async (status: 'draft' | 'approved') => {
    setIsSubmitting(true);
    setMessage(null);

    if (!date) {
      setMessage({ type: 'error', text: '日付を入力してください' });
      setIsSubmitting(false);
      return;
    }
    if (!debitAccountCode || !creditAccountCode) {
      setMessage({ type: 'error', text: '勘定科目を選択してください' });
      setIsSubmitting(false);
      return;
    }
    if (entryType !== 'transfer' && isContactRequired && !contactId) {
      setMessage({ type: 'error', text: '関係者を選択してください' });
      setIsSubmitting(false);
      return;
    }
    if (isAssetAcquisition && !assetType) {
      setMessage({ type: 'error', text: '資産種別を選択してください' });
      setIsSubmitting(false);
      return;
    }
    if (isReceiptHardToCollect && !receiptHardToCollectReason.trim()) {
      setMessage({ type: 'error', text: '証憑を添付できない理由を入力してください' });
      setIsSubmitting(false);
      return;
    }
    // 編集では、証憑は登録済みのものがあるので新しいファイルは任意
    if (!isEdit && status === 'approved' && !isReceiptHardToCollect && !receiptFile) {
      setMessage({ type: 'error', text: '証憑ファイルを選択してください' });
      setIsSubmitting(false);
      return;
    }
    const uploadFile = !isReceiptHardToCollect ? receiptFile : null;
    if (uploadFile) {
      const fileError = validateReceiptFile(uploadFile);
      if (fileError) {
        setMessage({ type: 'error', text: fileError });
        setIsSubmitting(false);
        return;
      }
    }

    try {
      const payload = {
          journal_date: date,
          description,
          // 振替は関係者の欄を出さないので、編集では元の関係者をそのまま残す
          contact_id:
            entryType !== 'transfer' ? contactId || null : (journal?.contact_id ?? null),
          classification: ledgerType === 'election' ? classification || null : null,
          non_monetary_basis: nonMonetaryBasis || null,
          notes: notes || null,
          amount_political_grant: politicalGrantAmount ? Number(politicalGrantAmount) : 0,
          amount_political_fund: politicalFundAmount ? Number(politicalFundAmount) : 0,
          amount_public_subsidy: publicSubsidyAmount ? Number(publicSubsidyAmount) : 0,
          is_receipt_hard_to_collect: isReceiptHardToCollect,
          receipt_hard_to_collect_reason: isReceiptHardToCollect ? receiptHardToCollectReason : null,
          is_asset_acquisition: isAssetAcquisition,
          asset_type: isAssetAcquisition ? assetType : null,
          entries: [
            {
              account_code: debitAccountCode,
              sub_account_id: debitSubAccountId || null,
              debit_amount: Number(amount),
              credit_amount: 0,
            },
            {
              account_code: creditAccountCode,
              sub_account_id: creditSubAccountId || null,
              debit_amount: 0,
              credit_amount: Number(amount),
            },
          ],
      };
      const response = journal
        ? await apiFetch(`/v1/journals/${journal.id}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          })
        : await apiFetch('/v1/journals', {
            method: 'POST',
            body: JSON.stringify({ ...payload, ledger_id: ledgerId, status }),
          });

      if (!response.ok) {
        const json = await response.json().catch(() => ({}));
        throw new Error(json.error || (isEdit ? '保存に失敗しました' : '登録に失敗しました'));
      }

      const result = await response.json();
      const journalId = journal?.id ?? result.data?.id;

      const savedText = isEdit
        ? '仕訳を保存しました'
        : status === 'draft'
          ? '下書きを保存しました'
          : '仕訳を登録しました';

      if (uploadFile && journalId) {
        const formData = new FormData();
        formData.append('file', uploadFile);
        formData.append('journal_id', journalId);
        let uploadError: string | null = null;
        try {
          const uploadRes = await apiFetch('/v1/receipts', { method: 'POST', body: formData });
          if (!uploadRes.ok) {
            const json = await uploadRes.json().catch(() => ({}));
            uploadError = json.error || `HTTP ${uploadRes.status}`;
          }
        } catch (err) {
          uploadError = err instanceof Error ? err.message : 'ネットワークエラー';
        }
        if (uploadError) {
          // 仕訳自体は登録済みなので、二重登録を避けるため通常の完了処理（フォームのリセット・
          // 一覧の再取得）は続ける。ドロワーが閉じても失敗に気付けるようダイアログで伝える
          window.alert(
            `${savedText}が、証憑のアップロードに失敗しました: ${uploadError}`,
          );
        }
      }

      setMessage({ type: 'success', text: savedText });

      if (isEdit) {
        setReceiptFile(null);
        onSuccess?.();
        return;
      }

      setDescription('');
      setAmount('');
      setContactId('');
      setDebitAccountCode('');
      setCreditAccountCode('');
      setDebitSubAccountId('');
      setCreditSubAccountId('');
      setNonMonetaryBasis('');
      setNotes('');
      setPoliticalGrantAmount('');
      setPoliticalFundAmount('');
      setPublicSubsidyAmount('');
      setIsFullPublicSubsidy(false);
      setIsReceiptHardToCollect(false);
      setReceiptHardToCollectReason('');
      setReceiptFile(null);
      setIsAssetAcquisition(false);
      setAssetType('');

      if (onSuccess) {
        onSuccess();
      } else {
        setTimeout(() => router.refresh(), 1000);
      }
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : isEdit ? '保存に失敗しました' : '登録に失敗しました',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // 編集では状態を変えない。新規で即時登録できないロールは承認申請（下書き）として登録する
    await handleSubmitWithStatus(journal ? journal.status : canRegister ? 'approved' : 'draft');
  };

  const renderAccountSelect = (
    label: string,
    accounts: AccountCode[],
    value: string,
    onChange: (v: string) => void,
    subValue: string,
    onSubChange: (v: string) => void,
  ) => (
    <Stack gap="xs">
      <NativeSelect
        label={label}
        required
        value={value}
        onChange={(e) => {
          onChange(e.currentTarget.value);
          onSubChange('');
        }}
        data={[{ value: '', label: '選択してください' }, ...accounts.map((a) => ({ value: a.code, label: a.name }))]}
      />
      {value && getSubAccountsFor(value).length > 0 && (
        <NativeSelect
          label="補助科目"
          size="sm"
          value={subValue}
          onChange={(e) => onSubChange(e.currentTarget.value)}
          data={[
            { value: '', label: '（なし）' },
            ...getSubAccountsFor(value).map((s) => ({ value: s.id, label: s.name })),
          ]}
        />
      )}
    </Stack>
  );

  return (
    <>
      <form onSubmit={handleSubmit}>
        <Stack>
          <Group>
            <Button
              variant={entryType === 'expense' ? 'filled' : 'outline'}
              color="red"
              onClick={() => changeEntryType('expense')}
            >
              支出
            </Button>
            <Button
              variant={entryType === 'revenue' ? 'filled' : 'outline'}
              onClick={() => changeEntryType('revenue')}
            >
              収入
            </Button>
            <Button
              variant={entryType === 'transfer' ? 'filled' : 'outline'}
              color="violet"
              onClick={() => changeEntryType('transfer')}
            >
              振替
            </Button>
          </Group>

          <Card withBorder>
            <Stack>
              <Title order={5}>基本情報</Title>
              <SimpleGrid cols={{ base: 1, md: 2 }}>
                <TextInput
                  label="日付"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.currentTarget.value)}
                  required
                />
                <TextInput
                  label="金額"
                  type="number"
                  required
                  placeholder="0"
                  min={0}
                  value={amount}
                  onChange={(e) => setAmount(e.currentTarget.value)}
                  disabled={isFullPublicSubsidy}
                  description={isFullPublicSubsidy ? '公費負担額から自動設定' : undefined}
                />
              </SimpleGrid>
              <TextInput
                label="摘要"
                required
                placeholder="例: 事務所家賃 5月分"
                value={description}
                onChange={(e) => setDescription(e.currentTarget.value)}
              />
              {entryType !== 'transfer' && (
                <div>
                  {canManageContacts && (
                    <Group justify="flex-end" mb={-4}>
                      <Button
                        variant="subtle"
                        size="compact-xs"
                        leftSection={<IconUserPlus size={14} />}
                        onClick={() => setShowAddContactModal(true)}
                      >
                        関係者を追加
                      </Button>
                    </Group>
                  )}
                  <NativeSelect
                    label="関係者（支払先・寄付者など）"
                    required={isContactRequired}
                    value={contactId}
                    onChange={(e) => setContactId(e.currentTarget.value)}
                    data={[
                      { value: '', label: '選択してください' },
                      ...contactsList.map((c) => ({
                        value: c.id,
                        label: `${c.name}${c.contact_type === 'corporation' ? '（法人）' : ''}`,
                      })),
                    ]}
                  />
                  {showAddressWarning && (
                    <Alert color="yellow" icon={<IconAlertTriangle size={16} />} mt="xs">
                      <Text size="sm">
                        5万円超の{entryType === 'expense' ? '支出' : '寄附'}には<strong>住所</strong>の記載が必要です。
                      </Text>
                    </Alert>
                  )}
                  {showOccupationWarning && (
                    <Alert color="yellow" icon={<IconAlertTriangle size={16} />} mt="xs">
                      <Text size="sm">
                        5万円超の個人からの寄附には<strong>職業</strong>の記載が必要です。
                      </Text>
                    </Alert>
                  )}
                </div>
              )}
            </Stack>
          </Card>

          <Card withBorder>
            <Stack>
              <Title order={5}>勘定科目</Title>
              {entryType === 'expense' && (
                <SimpleGrid cols={{ base: 1, md: 2 }}>
                  {renderAccountSelect(
                    '支出科目（何に使ったか）',
                    expenseAccounts,
                    debitAccountCode,
                    setDebitAccountCode,
                    debitSubAccountId,
                    setDebitSubAccountId,
                  )}
                  {isFullPublicSubsidy ? (
                    <TextInput label="支払元" value="公費負担（自動設定）" disabled description="全額公費負担のため、候補者の資産からの支出はありません" />
                  ) : (
                    renderAccountSelect(
                      '支払元（どの資産から払ったか）',
                      assetAccounts,
                      creditAccountCode,
                      setCreditAccountCode,
                      creditSubAccountId,
                      setCreditSubAccountId,
                    )
                  )}
                </SimpleGrid>
              )}
              {entryType === 'revenue' && (
                <SimpleGrid cols={{ base: 1, md: 2 }}>
                  {renderAccountSelect(
                    '入金先（どの資産が増えたか）',
                    assetAccounts,
                    debitAccountCode,
                    setDebitAccountCode,
                    debitSubAccountId,
                    setDebitSubAccountId,
                  )}
                  {renderAccountSelect(
                    '収入科目（何による収入か）',
                    revenueAccounts,
                    creditAccountCode,
                    setCreditAccountCode,
                    creditSubAccountId,
                    setCreditSubAccountId,
                  )}
                </SimpleGrid>
              )}
              {entryType === 'transfer' && (
                <SimpleGrid cols={{ base: 1, md: 2 }}>
                  {renderAccountSelect(
                    '振替元（どの資産から）',
                    assetAccounts,
                    creditAccountCode,
                    setCreditAccountCode,
                    creditSubAccountId,
                    setCreditSubAccountId,
                  )}
                  {renderAccountSelect(
                    '振替先（どの資産へ）',
                    assetAccounts,
                    debitAccountCode,
                    setDebitAccountCode,
                    debitSubAccountId,
                    setDebitSubAccountId,
                  )}
                </SimpleGrid>
              )}
            </Stack>
          </Card>

          <Card withBorder>
            <Stack>
              <Title order={5}>追加情報</Title>

              {ledgerType === 'election' && (
                <Radio.Group label="活動区分" value={classification} onChange={(v) => setClassification(v as 'pre-campaign' | 'campaign')}>
                  <Group>
                    <Radio value="pre-campaign" label="立候補準備" />
                    <Radio value="campaign" label="選挙運動" />
                  </Group>
                </Radio.Group>
              )}

              {showPublicSubsidyField && (
                <Stack>
                  <TextInput
                    label={<>公費負担額 <Badge size="xs" color="blue">公費対象科目</Badge></>}
                    type="number"
                    placeholder="0"
                    min={0}
                    value={publicSubsidyAmount}
                    onChange={(e) => setPublicSubsidyAmount(e.currentTarget.value)}
                    required={isFullPublicSubsidy}
                  />
                  <Checkbox
                    label="全額公費負担（業者直接請求）"
                    description="候補者を介さず業者が直接請求する場合"
                    checked={isFullPublicSubsidy}
                    onChange={(e) => setIsFullPublicSubsidy(e.currentTarget.checked)}
                  />
                  {isFullPublicSubsidy && (
                    <Alert color="blue" icon={<IconInfoCircle size={16} />}>
                      <Text fw={500}>全額公費負担モード</Text>
                      <ul style={{ margin: '4px 0 0', paddingLeft: 20, fontSize: '0.85rem' }}>
                        <li>日付は任意（不明な場合は空欄可）</li>
                        <li>金額は公費負担額から自動設定</li>
                        <li>支払元は「公費負担」に自動設定</li>
                      </ul>
                    </Alert>
                  )}
                </Stack>
              )}

              {ledgerType === 'organization' && (
                <SimpleGrid cols={{ base: 1, md: 2 }}>
                  <TextInput
                    label="政党交付金充当額"
                    type="number"
                    placeholder="0"
                    min={0}
                    value={politicalGrantAmount}
                    onChange={(e) => setPoliticalGrantAmount(e.currentTarget.value)}
                  />
                  <TextInput
                    label="政党基金充当額"
                    type="number"
                    placeholder="0"
                    min={0}
                    value={politicalFundAmount}
                    onChange={(e) => setPoliticalFundAmount(e.currentTarget.value)}
                  />
                </SimpleGrid>
              )}

              {entryType === 'expense' && (
                <Checkbox
                  label="資産取得"
                  description="土地・建物・車両等の資産を取得した場合にチェック"
                  checked={isAssetAcquisition}
                  onChange={(e) => setIsAssetAcquisition(e.currentTarget.checked)}
                />
              )}

              {isAssetAcquisition && (
                <NativeSelect
                  label="資産種別"
                  required
                  value={assetType}
                  onChange={(e) => setAssetType(e.currentTarget.value)}
                  data={[{ value: '', label: '選択してください' }, ...assetTypes]}
                  description="収支報告書の「資産等」に記載されます"
                />
              )}

              <TextInput
                label="金銭以外の見積の根拠"
                placeholder="現物寄付等の場合に記入"
                value={nonMonetaryBasis}
                onChange={(e) => setNonMonetaryBasis(e.currentTarget.value)}
              />

              <Textarea
                label="備考"
                placeholder="任意入力"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.currentTarget.value)}
              />

              <Radio.Group
                label="証憑"
                value={isReceiptHardToCollect ? 'hard' : 'attach'}
                onChange={(v) => setIsReceiptHardToCollect(v === 'hard')}
              >
                <Stack gap="xs">
                  <Radio value="attach" label="証憑を添付する" description="領収書、契約書、利用明細書など" />
                  <Radio value="hard" label="証憑を添付できない" description="自動販売機、交通費など" />
                </Stack>
              </Radio.Group>

              {!isReceiptHardToCollect && (
                <div>
                  <FileInput
                    label={isEdit ? '証憑ファイルを追加' : '証憑ファイル'}
                    required={!isEdit}
                    accept={Object.keys(RECEIPT_MIME_EXTENSIONS).join(',')}
                    value={receiptFile}
                    onChange={setReceiptFile}
                    placeholder="ファイルを選択"
                  />
                  {!receiptFile && !isEdit && (
                    <Text size="xs" c="yellow" mt={4}>
                      証憑のスキャン画像（JPEG・PNG・GIF）またはPDFを選択してください（5MB以下）
                    </Text>
                  )}
                  {receiptFile && validateReceiptFile(receiptFile) && (
                    <Text size="xs" c="red" mt={4}>
                      {validateReceiptFile(receiptFile)}
                    </Text>
                  )}
                </div>
              )}

              {isReceiptHardToCollect && (
                <TextInput
                  label="添付できない理由"
                  required
                  placeholder="例: 自動販売機での購入のため"
                  value={receiptHardToCollectReason}
                  onChange={(e) => setReceiptHardToCollectReason(e.currentTarget.value)}
                  description="理由は収支報告書に記載されます"
                />
              )}
            </Stack>
          </Card>

          {message && (
            <Alert color={message.type === 'success' ? 'green' : 'red'}>{message.text}</Alert>
          )}

          <Group justify="flex-end">
            {onCancel && (
              <Button variant="subtle" onClick={onCancel}>
                キャンセル
              </Button>
            )}
            {!isEdit && (
              <Button
                variant="outline"
                loading={isSubmitting}
                disabled={isSubmitting}
                onClick={() => handleSubmitWithStatus('draft')}
              >
                下書き保存
              </Button>
            )}
            <Button type="submit" loading={isSubmitting} disabled={isSubmitting}>
              {isEdit ? '保存' : canRegister ? '仕訳を登録' : '承認申請'}
            </Button>
          </Group>
        </Stack>
      </form>

      {/* フォームの外に置く（portal でも React の submit イベントは親 form に伝播するため） */}
      {canManageContacts && (
        <AddContactModal
          isOpen={showAddContactModal}
          ledgerId={ledgerId}
          onClose={() => setShowAddContactModal(false)}
          onSuccess={(contact) => {
            setContactsList((prev) =>
              [...prev, contact].sort((a, b) => a.name.localeCompare(b.name, 'ja')),
            );
            setContactId(contact.id);
          }}
        />
      )}
    </>
  );
}
