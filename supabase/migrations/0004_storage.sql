INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'transaction-documents',
    'transaction-documents',
    false,
    5242880, -- 5 MB
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'text/csv']
)
ON CONFLICT (id) DO NOTHING;

-- Policy akses folder berdasarkan business_id (format path: {business_id}/{nama_file})
CREATE POLICY "Tenant read own documents" ON storage.objects
    FOR SELECT USING (
        bucket_id = 'transaction-documents'
        AND (storage.foldername(name))[1] = public.current_user_business_id()::text
    );

CREATE POLICY "Tenant upload own documents" ON storage.objects
    FOR INSERT WITH CHECK (
        bucket_id = 'transaction-documents'
        AND (storage.foldername(name))[1] = public.current_user_business_id()::text
    );