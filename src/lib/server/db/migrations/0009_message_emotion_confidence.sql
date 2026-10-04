ALTER TABLE "messages" ADD COLUMN "emotion_confidence" real;
-- rollback (only after the previous app release is live; it ignores this column):
--   ALTER TABLE "messages" DROP COLUMN IF EXISTS "emotion_confidence";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1791108432199;
