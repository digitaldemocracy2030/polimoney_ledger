import { AppShellLayout } from '@/components/layout/AppShell';

/** ログイン後の画面の共通レイアウト（ヘッダーと左のメニュー） */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppShellLayout>{children}</AppShellLayout>;
}
