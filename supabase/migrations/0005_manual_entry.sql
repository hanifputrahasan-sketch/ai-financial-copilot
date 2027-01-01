-- 0005_manual_entry.sql
-- Extends raw_documents.source_type CHECK constraint to allow 'manual_entry'
-- so manual sales/expense forms still anchor to raw_documents and flow through
-- staging_transactions (PENDING_REVIEW) before ever touching ledger_entries.
-- Idempotent: safe to re-run.

DO $$
DECLARE
    con_name text;
BEGIN
    FOR con_name IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = 'public'
          AND t.relname = 'raw_documents'
          AND c.contype = 'c'
          AND pg_get_constraintdef(c.oid) ILIKE '%source_type%'
    LOOP
        EXECUTE format('ALTER TABLE public.raw_documents DROP CONSTRAINT IF EXISTS %I', con_name);
    END LOOP;
END $$;

ALTER TABLE public.raw_documents
    DROP CONSTRAINT IF EXISTS raw_documents_source_type_check;

ALTER TABLE public.raw_documents
    ADD CONSTRAINT raw_documents_source_type_check
    CHECK (source_type IN ('receipt_photo', 'chat_screenshot', 'csv_mutation', 'manual_entry'));
