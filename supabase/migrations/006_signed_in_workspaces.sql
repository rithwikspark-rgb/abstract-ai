-- Workspace access requires a permanent Supabase account. Retain old guest
-- rows for people who link their existing browser identity through Google.
-- Restrictive policies compose with each table's original owner checks.
DO $$
DECLARE target text;
BEGIN
  FOREACH target IN ARRAY ARRAY['user_profiles','chat_sessions','chat_messages','saved_student_tools','user_memories']
  LOOP
    EXECUTE format(
      'CREATE POLICY require_student_account ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
       USING ((SELECT auth.jwt()->>''is_anonymous'') = ''false'')
       WITH CHECK ((SELECT auth.jwt()->>''is_anonymous'') = ''false'')',
      target
    );
  END LOOP;
END $$;
