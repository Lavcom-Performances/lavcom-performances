-- Server-only tables: service_role bypasses RLS, so these open INSERT policies only served anon/authenticated callers.
DROP POLICY IF EXISTS "Service role can insert login history" ON public.admin_login_history;
DROP POLICY IF EXISTS "Service role can insert alert history" ON public.alert_history;
DROP POLICY IF EXISTS "Service role can insert audit log archives" ON public.audit_log_archives;
DROP POLICY IF EXISTS "Service role can insert audit logs" ON public.audit_logs;
DROP POLICY IF EXISTS "Anon can insert leads" ON public.simulator_leads;

-- admin_audit_logs: written from the platform admin pages
DROP POLICY IF EXISTS "Service can insert audit logs" ON public.admin_audit_logs;
CREATE POLICY "Admins can insert their own audit logs"
ON public.admin_audit_logs FOR INSERT TO authenticated
WITH CHECK (
  admin_user_id = (select auth.uid())
  AND (
    (select public.is_admin())
    OR (select public.is_platform_admin((select auth.uid())))
    OR (select public.is_platform_super_admin((select auth.uid())))
  )
);

-- admin_blocked_users: manual block from the suspicious logins dashboard
DROP POLICY IF EXISTS "Service role can insert blocked users" ON public.admin_blocked_users;
CREATE POLICY "Platform admins can insert blocked users"
ON public.admin_blocked_users FOR INSERT TO authenticated
WITH CHECK (
  (select public.is_platform_admin((select auth.uid())))
  OR (select public.is_platform_super_admin((select auth.uid())))
);

-- permission_audit_logs: written by organization admins from the roles pages
DROP POLICY IF EXISTS "Service role can insert audit logs" ON public.permission_audit_logs;
CREATE POLICY "Org admins can insert their own permission audit logs"
ON public.permission_audit_logs FOR INSERT TO authenticated
WITH CHECK (
  performed_by = (select auth.uid())
  AND (
    public.is_company_admin(organization_id, (select auth.uid()))
    OR public.is_org_admin((select auth.uid()), organization_id)
  )
);

-- kb_knowledge_versions: platform admins keep access through their existing policy
DROP POLICY IF EXISTS "Authenticated users can read kb_knowledge_versions" ON public.kb_knowledge_versions;

-- compliance-reports bucket: only server functions (service_role) write or delete
DROP POLICY IF EXISTS "Service role can insert compliance reports" ON storage.objects;
DROP POLICY IF EXISTS "Service role can delete compliance reports" ON storage.objects;