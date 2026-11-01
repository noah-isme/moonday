ALTER TABLE "user_profiles" ADD COLUMN IF NOT EXISTS "preferences" jsonb DEFAULT '{}'::jsonb NOT NULL;
-- rollback (only after the previous app release is live; it ignores this column):
--   ALTER TABLE "user_profiles" DROP COLUMN IF EXISTS "preferences";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1793517820839;
