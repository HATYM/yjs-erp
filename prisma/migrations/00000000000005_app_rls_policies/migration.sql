-- Supabase 는 새 테이블에 행 수준 보안(RLS)을 자동으로 켤 수 있다. 정책이 없으면 앱 계정은
-- 행을 읽지도 쓰지도 못한다(읽기는 오류 없이 0건). RLS 는 켜 둔 채 앱 계정에만 전체 허용 정책을 준다.
-- 외부 API 역할(anon 등)에는 정책이 없으므로 계속 막힌다.
-- 앞으로 테이블을 추가하는 마이그레이션은 끝에서 SELECT yjs_app_policies(); 를 호출한다.
CREATE OR REPLACE FUNCTION yjs_app_policies() RETURNS void LANGUAGE plpgsql AS $$
DECLARE t record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'yjs_app') THEN RETURN; END IF;
  FOR t IN
    SELECT c.relname FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND c.relrowsecurity
      AND NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname AND p.policyname = 'yjs_app_all')
  LOOP
    EXECUTE format('CREATE POLICY yjs_app_all ON public.%I FOR ALL TO yjs_app USING (true) WITH CHECK (true)', t.relname);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION yjs_app_policies() FROM PUBLIC;

SELECT yjs_app_policies();
