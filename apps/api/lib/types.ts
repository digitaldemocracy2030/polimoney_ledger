/**
 * Ledger API の Hono 型定義
 */

import type { SupabaseClient, User } from "@supabase/supabase-js";

/**
 * 認証済みユーザー（アクセストークンの claims から作る）。
 * user_metadata はトークンの発行時点の値（変更はトークンの更新後に反映される）
 */
export type AuthUser = Pick<
  User,
  "id" | "email" | "user_metadata" | "app_metadata"
>;

/** 全ルーターで使う Hono の Env 型（new Hono<AppEnv>()） */
export type AppEnv = {
  Variables: {
    /** 認証済みユーザーの ID（auth.users.id） */
    userId: string;
    /** 認証済みユーザー（アクセストークンの claims） */
    user: AuthUser;
    /** リクエストの Bearer トークン（Supabase のアクセストークン） */
    accessToken: string;
    /** ユーザーの JWT 付きクライアント（RLS が効く） */
    supabase: SupabaseClient;
  };
};
