-- 0001_init.sql
-- Initial schema for AI Financial Co-Pilot UMKM (Supabase PostgreSQL)
-- Strict monetary precision: NUMERIC(14,2) / NUMERIC(14,4) and quantities NUMERIC(12,3).
-- Multi-tenant isolation via business_id + Row Level Security (RLS).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. businesses
-- ---------------------------------------------------------------------------
CREATE TABLE businesses (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name            TEXT NOT NULL,
    logo_url        TEXT,
    opening_balance NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    settings        JSONB NOT NULL DEFAULT '{
        "assume_hpp": true,
        "food_cost_low_pct": 35,
        "food_cost_high_pct": 45,
        "price_spike_threshold_pct": 30,
        "confidence_threshold": 0.85,
        "margin_drop_alert_pp": 5
    }'::jsonb
);

-- ---------------------------------------------------------------------------
-- 2. user_profiles
-- ---------------------------------------------------------------------------
CREATE TABLE user_profiles (
    id          UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    full_name   TEXT NOT NULL DEFAULT '',
    role        TEXT NOT NULL DEFAULT 'owner'
);

CREATE INDEX idx_user_profiles_business_id ON user_profiles(business_id);

-- ---------------------------------------------------------------------------
-- 3. copilot_messages
-- ---------------------------------------------------------------------------
CREATE TABLE copilot_messages (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    role        TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content     TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_copilot_messages_business_created
    ON copilot_messages(business_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 4. ingredients
-- ---------------------------------------------------------------------------
CREATE TABLE ingredients (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id   UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    code          TEXT,
    name          TEXT NOT NULL,
    base_unit     TEXT NOT NULL CHECK (base_unit IN ('gram', 'kilogram', 'ml', 'liter', 'pcs')),
    pack_qty      NUMERIC(12,3) NOT NULL CHECK (pack_qty > 0),
    pack_price    NUMERIC(14,2) NOT NULL CHECK (pack_price >= 0),
    avg_unit_cost NUMERIC(14,4) NOT NULL CHECK (avg_unit_cost >= 0),
    supplier_name TEXT,
    supplier_wa   TEXT,
    is_deleted    BOOLEAN NOT NULL DEFAULT false
);

CREATE INDEX idx_ingredients_business_active
    ON ingredients(business_id)
    WHERE is_deleted = false;

CREATE UNIQUE INDEX uq_ingredients_business_code_active
    ON ingredients(business_id, code)
    WHERE code IS NOT NULL AND is_deleted = false;

-- ---------------------------------------------------------------------------
-- 5. menu_items
-- ---------------------------------------------------------------------------
CREATE TABLE menu_items (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id           UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    name                  TEXT NOT NULL,
    price_offline         NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (price_offline >= 0),
    price_online          NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (price_online >= 0),
    online_commission_pct NUMERIC(5,2) NOT NULL DEFAULT 0.00 CHECK (online_commission_pct >= 0 AND online_commission_pct < 100),
    target_margin_pct     NUMERIC(6,2) NOT NULL DEFAULT 0.00 CHECK (target_margin_pct >= 0 AND target_margin_pct < 100)
);

CREATE INDEX idx_menu_items_business_id ON menu_items(business_id);

-- ---------------------------------------------------------------------------
-- 6. recipe_ingredients
-- ---------------------------------------------------------------------------
CREATE TABLE recipe_ingredients (
    menu_item_id  UUID NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    ingredient_id UUID NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
    qty_required  NUMERIC(12,3) NOT NULL CHECK (qty_required > 0),
    recipe_unit   TEXT NOT NULL CHECK (recipe_unit IN ('gram', 'kilogram', 'ml', 'liter', 'pcs')),
    PRIMARY KEY (menu_item_id, ingredient_id)
);

CREATE INDEX idx_recipe_ingredients_ingredient_id
    ON recipe_ingredients(ingredient_id);

-- ---------------------------------------------------------------------------
-- 7. raw_documents
-- ---------------------------------------------------------------------------
CREATE TABLE raw_documents (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id     UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    source_type     TEXT NOT NULL CHECK (source_type IN ('receipt_photo', 'chat_screenshot', 'csv_mutation')),
    storage_path    TEXT NOT NULL,
    -- Intentionally NOT UNIQUE so duplicate uploads still flow into human review.
    checksum_sha256 TEXT NOT NULL,
    pipeline_status TEXT NOT NULL DEFAULT 'UPLOADED' CHECK (pipeline_status IN (
        'UPLOADED',
        'EXTRACTED',
        'EXTRACTION_FAILED',
        'PENDING_REVIEW',
        'POSTED',
        'ANALYZED',
        'PENDING_APPROVAL',
        'EXECUTED'
    )),
    error_message   TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_raw_documents_business_created
    ON raw_documents(business_id, created_at DESC);

CREATE INDEX idx_raw_documents_business_checksum
    ON raw_documents(business_id, checksum_sha256);

-- ---------------------------------------------------------------------------
-- 8. staging_transactions
-- ---------------------------------------------------------------------------
CREATE TABLE staging_transactions (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id       UUID NOT NULL REFERENCES raw_documents(id) ON DELETE CASCADE,
    business_id       UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    ingredient_id     UUID REFERENCES ingredients(id) ON DELETE SET NULL,
    category          TEXT,
    tx_date           DATE,
    qty               NUMERIC(12,3) CHECK (qty IS NULL OR qty > 0),
    unit_price        NUMERIC(14,4) CHECK (unit_price IS NULL OR unit_price >= 0),
    total_amount      NUMERIC(14,2),
    extracted_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    field_confidences JSONB NOT NULL DEFAULT '{}'::jsonb,
    flag_reasons      JSONB NOT NULL DEFAULT '[]'::jsonb,
    review_status     TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (review_status IN (
        'PENDING_REVIEW',
        'AUTO_APPROVED',
        'APPROVED',
        'REJECTED'
    ))
);

CREATE INDEX idx_staging_business_status
    ON staging_transactions(business_id, review_status);

CREATE INDEX idx_staging_document_id
    ON staging_transactions(document_id);

CREATE INDEX idx_staging_dup_lookup
    ON staging_transactions(business_id, tx_date, total_amount, category)
    WHERE review_status <> 'REJECTED';

-- ---------------------------------------------------------------------------
-- 9. ledger_entries
-- ---------------------------------------------------------------------------
CREATE TABLE ledger_entries (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id       UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    source_staging_id UUID NOT NULL REFERENCES staging_transactions(id) ON DELETE RESTRICT,
    idempotency_key   TEXT NOT NULL UNIQUE,
    category          TEXT NOT NULL,
    tx_date           DATE NOT NULL,
    ingredient_id     UUID REFERENCES ingredients(id) ON DELETE SET NULL,
    qty               NUMERIC(12,3) CHECK (qty IS NULL OR qty > 0),
    unit_cost         NUMERIC(14,4) CHECK (unit_cost IS NULL OR unit_cost >= 0),
    -- Signed cashflow amount: '+' for income, '-' for expenses.
    total_amount      NUMERIC(14,2) NOT NULL,
    recorded_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_ledger_business_tx_date
    ON ledger_entries(business_id, tx_date DESC);

CREATE INDEX idx_ledger_dup_lookup
    ON ledger_entries(business_id, tx_date, total_amount, category);

CREATE INDEX idx_ledger_ingredient_purchase
    ON ledger_entries(business_id, ingredient_id, tx_date)
    WHERE ingredient_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 10. margin_alerts
-- ---------------------------------------------------------------------------
CREATE TABLE margin_alerts (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id    UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    menu_item_id   UUID NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    ledger_id      UUID NOT NULL REFERENCES ledger_entries(id) ON DELETE RESTRICT,
    channel        TEXT NOT NULL CHECK (channel IN ('OFFLINE', 'ONLINE')),
    old_hpp        NUMERIC(14,2) NOT NULL,
    new_hpp        NUMERIC(14,2) NOT NULL,
    old_margin_pct NUMERIC(6,2) NOT NULL,
    new_margin_pct NUMERIC(6,2) NOT NULL,
    narrative      TEXT,
    status         TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'RESOLVED', 'DISMISSED'))
);

CREATE INDEX idx_margin_alerts_business_status
    ON margin_alerts(business_id, status);

CREATE INDEX idx_margin_alerts_menu_item_id
    ON margin_alerts(menu_item_id);

-- ---------------------------------------------------------------------------
-- 11. action_proposals
-- ---------------------------------------------------------------------------
CREATE TABLE action_proposals (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    alert_id           UUID NOT NULL REFERENCES margin_alerts(id) ON DELETE CASCADE,
    strategy_type      TEXT NOT NULL CHECK (strategy_type IN (
        'PRICE_ADJUST',
        'BUNDLING',
        'SUPPLIER_NEGOTIATION'
    )),
    simulation_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    draft_message      TEXT,
    approval_status    TEXT NOT NULL DEFAULT 'PENDING_APPROVAL' CHECK (approval_status IN (
        'PENDING_APPROVAL',
        'APPROVED',
        'OVERRIDDEN',
        'REJECTED'
    )),
    decided_at         TIMESTAMPTZ
);

CREATE INDEX idx_action_proposals_alert_id ON action_proposals(alert_id);

-- ---------------------------------------------------------------------------
-- 12. audit_logs (append-only)
-- ---------------------------------------------------------------------------
CREATE TABLE audit_logs (
    id           BIGSERIAL PRIMARY KEY,
    business_id  UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
    actor_type   TEXT NOT NULL CHECK (actor_type IN ('AGENT', 'HUMAN', 'SYSTEM')),
    entity_type  TEXT NOT NULL,
    entity_id    UUID NOT NULL,
    action       TEXT NOT NULL,
    before_state JSONB,
    after_state  JSONB,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_logs_business_entity
    ON audit_logs(business_id, entity_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_audit_logs_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs is append-only';
END;
$$;

CREATE TRIGGER trg_audit_logs_append_only
    BEFORE UPDATE OR DELETE ON public.audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_audit_logs_mutation();

-- ---------------------------------------------------------------------------
-- Row Level Security (RLS) — Multi-Tenant Isolation
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_business_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT up.business_id
    FROM public.user_profiles AS up
    WHERE up.id = auth.uid()
    LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.current_business_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_business_id() TO authenticated;

ALTER TABLE businesses           ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_profiles        ENABLE ROW LEVEL SECURITY;
ALTER TABLE copilot_messages     ENABLE ROW LEVEL SECURITY;
ALTER TABLE ingredients          ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_items           ENABLE ROW LEVEL SECURITY;
ALTER TABLE recipe_ingredients   ENABLE ROW LEVEL SECURITY;
ALTER TABLE raw_documents        ENABLE ROW LEVEL SECURITY;
ALTER TABLE staging_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_entries       ENABLE ROW LEVEL SECURITY;
ALTER TABLE margin_alerts        ENABLE ROW LEVEL SECURITY;
ALTER TABLE action_proposals     ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs           ENABLE ROW LEVEL SECURITY;

-- businesses: tenant can read and update only their own business (onboarding goes through backend POST /api/onboarding)
CREATE POLICY businesses_select_own ON businesses
    FOR SELECT TO authenticated
    USING (id = public.current_business_id());

CREATE POLICY businesses_update_own ON businesses
    FOR UPDATE TO authenticated
    USING (id = public.current_business_id())
    WITH CHECK (id = public.current_business_id());

-- user_profiles: user can read and update only their own profile (no recursive policy; creation goes through backend POST /api/onboarding)
CREATE POLICY user_profiles_select_own ON user_profiles
    FOR SELECT TO authenticated
    USING (id = auth.uid());

CREATE POLICY user_profiles_update_own ON user_profiles
    FOR UPDATE TO authenticated
    USING (id = auth.uid())
    WITH CHECK (id = auth.uid() AND business_id = public.current_business_id());

-- copilot_messages
CREATE POLICY copilot_messages_tenant_isolation ON copilot_messages
    FOR ALL TO authenticated
    USING (business_id = public.current_business_id())
    WITH CHECK (business_id = public.current_business_id());

-- ingredients
CREATE POLICY ingredients_tenant_isolation ON ingredients
    FOR ALL TO authenticated
    USING (business_id = public.current_business_id())
    WITH CHECK (business_id = public.current_business_id());

-- menu_items
CREATE POLICY menu_items_tenant_isolation ON menu_items
    FOR ALL TO authenticated
    USING (business_id = public.current_business_id())
    WITH CHECK (business_id = public.current_business_id());

-- recipe_ingredients (scoped through menu_items and ingredients ownership)
CREATE POLICY recipe_ingredients_tenant_isolation ON recipe_ingredients
    FOR ALL TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.menu_items m
            WHERE m.id = recipe_ingredients.menu_item_id
              AND m.business_id = public.current_business_id()
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1
            FROM public.menu_items m
            WHERE m.id = recipe_ingredients.menu_item_id
              AND m.business_id = public.current_business_id()
        )
        AND EXISTS (
            SELECT 1
            FROM public.ingredients i
            WHERE i.id = recipe_ingredients.ingredient_id
              AND i.business_id = public.current_business_id()
        )
    );

-- raw_documents
CREATE POLICY raw_documents_tenant_isolation ON raw_documents
    FOR ALL TO authenticated
    USING (business_id = public.current_business_id())
    WITH CHECK (business_id = public.current_business_id());

-- staging_transactions
CREATE POLICY staging_transactions_tenant_isolation ON staging_transactions
    FOR ALL TO authenticated
    USING (business_id = public.current_business_id())
    WITH CHECK (business_id = public.current_business_id());

-- ledger_entries
CREATE POLICY ledger_entries_tenant_isolation ON ledger_entries
    FOR ALL TO authenticated
    USING (business_id = public.current_business_id())
    WITH CHECK (business_id = public.current_business_id());

-- margin_alerts
CREATE POLICY margin_alerts_tenant_isolation ON margin_alerts
    FOR ALL TO authenticated
    USING (business_id = public.current_business_id())
    WITH CHECK (business_id = public.current_business_id());

-- action_proposals (scoped through margin_alerts ownership)
CREATE POLICY action_proposals_tenant_isolation ON action_proposals
    FOR ALL TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.margin_alerts a
            WHERE a.id = action_proposals.alert_id
              AND a.business_id = public.current_business_id()
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1
            FROM public.margin_alerts a
            WHERE a.id = action_proposals.alert_id
              AND a.business_id = public.current_business_id()
        )
    );

-- audit_logs: append-only (SELECT + INSERT only; UPDATE/DELETE blocked by trigger too)
CREATE POLICY audit_logs_select_own ON audit_logs
    FOR SELECT TO authenticated
    USING (business_id = public.current_business_id());

CREATE POLICY audit_logs_insert_own ON audit_logs
    FOR INSERT TO authenticated
    WITH CHECK (business_id = public.current_business_id());
