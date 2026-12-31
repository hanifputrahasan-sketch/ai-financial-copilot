-- Helper untuk mengambil business_id dari user yang sedang terautentikasi
CREATE OR REPLACE FUNCTION public.current_user_business_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
    SELECT business_id FROM public.user_profiles WHERE id = auth.uid() LIMIT 1;
$$;

-- Aktifkan RLS pada seluruh 12 tabel
ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE copilot_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE recipe_ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE raw_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE staging_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE margin_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE action_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Policy untuk businesses & user_profiles
CREATE POLICY "Users can view own business" ON businesses
    FOR ALL USING (id = public.current_user_business_id());

CREATE POLICY "Users can manage own profile" ON user_profiles
    FOR ALL USING (id = auth.uid());

-- Policy standar isolasi business_id untuk tabel tenant lainnya
CREATE POLICY "Tenant isolation on copilot_messages" ON copilot_messages
    FOR ALL USING (business_id = public.current_user_business_id());

CREATE POLICY "Tenant isolation on ingredients" ON ingredients
    FOR ALL USING (business_id = public.current_user_business_id());

CREATE POLICY "Tenant isolation on menu_items" ON menu_items
    FOR ALL USING (business_id = public.current_user_business_id());

CREATE POLICY "Tenant isolation on recipe_ingredients" ON recipe_ingredients
    FOR ALL USING (
        menu_item_id IN (
            SELECT id FROM menu_items WHERE business_id = public.current_user_business_id()
        )
    );

CREATE POLICY "Tenant isolation on raw_documents" ON raw_documents
    FOR ALL USING (business_id = public.current_user_business_id());

CREATE POLICY "Tenant isolation on staging_transactions" ON staging_transactions
    FOR ALL USING (business_id = public.current_user_business_id());

CREATE POLICY "Tenant isolation on ledger_entries" ON ledger_entries
    FOR ALL USING (business_id = public.current_user_business_id());

CREATE POLICY "Tenant isolation on margin_alerts" ON margin_alerts
    FOR ALL USING (business_id = public.current_user_business_id());

CREATE POLICY "Tenant isolation on action_proposals" ON action_proposals
    FOR ALL USING (business_id = public.current_user_business_id());

-- audit_logs: pengguna hanya boleh membaca & menambah, tidak ada policy UPDATE/DELETE
CREATE POLICY "Tenant read on audit_logs" ON audit_logs
    FOR SELECT USING (business_id = public.current_user_business_id());

CREATE POLICY "Tenant insert on audit_logs" ON audit_logs
    FOR INSERT WITH CHECK (business_id = public.current_user_business_id());