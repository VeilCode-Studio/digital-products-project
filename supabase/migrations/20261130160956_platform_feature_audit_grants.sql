-- Supabase default privileges may grant service_role ALL on new tables.
-- Reset those defaults on these tables before granting the intended permissions.
begin;
revoke all on public.platform_feature_audit,public.platform_features from service_role;
grant select,insert on public.platform_feature_audit to service_role;
grant select,update on public.platform_features to service_role;
commit;
