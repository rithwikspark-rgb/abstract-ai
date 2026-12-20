-- Apply after 001 + 002. Keep the API usable on projects with default grants off.
ALTER TABLE public.user_profiles
  ADD COLUMN current_year text CHECK (length(current_year) <= 50),
  ADD COLUMN career_goal text CHECK (length(career_goal) <= 180),
  ADD COLUMN learning_mode text CHECK (length(learning_mode) <= 60),
  ADD COLUMN current_city text CHECK (length(current_city) <= 100),
  ADD CONSTRAINT interests_size CHECK (octet_length(interests::text) <= 4096),
  ADD CONSTRAINT locations_size CHECK (octet_length(preferred_locations::text) <= 4096);
ALTER TABLE public.chat_messages
  ADD COLUMN grounding_entry text CHECK (octet_length(grounding_entry) <= 48000),
  ADD COLUMN model text CHECK (length(model) <= 120),
  ADD CONSTRAINT bounded_followups CHECK (cardinality(followups) <= 3 AND octet_length(followups::text) <= 2048);
ALTER TABLE public.chat_sessions ADD CONSTRAINT session_owner_pair UNIQUE(id,user_id);
-- A user can never attach a memory to a session owned by someone else.
ALTER TABLE public.user_memories DROP CONSTRAINT user_memories_source_session_id_fkey,
  ADD FOREIGN KEY (source_session_id,user_id) REFERENCES public.chat_sessions(id,user_id)
    ON DELETE SET NULL (source_session_id);
CREATE INDEX memory_source_idx ON public.user_memories(source_session_id);
CREATE INDEX sessions_page_idx ON public.chat_sessions(user_id,created_at DESC,id DESC)
  WHERE deleted_at IS NULL AND NOT is_archived;
CREATE INDEX messages_page_idx ON public.chat_messages(session_id,created_at DESC,id DESC);
CREATE INDEX summaries_idx ON public.chat_sessions(user_id,updated_at DESC)
  WHERE rolling_summary IS NOT NULL AND deleted_at IS NULL AND NOT is_archived;
CREATE INDEX saved_page_idx ON public.saved_student_tools(user_id,created_at DESC,id DESC);

REVOKE ALL ON public.user_profiles,public.chat_sessions,public.chat_messages,public.user_memories,
  public.saved_student_tools FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA public TO authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON public.user_profiles TO authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.chat_sessions,public.user_memories,public.saved_student_tools TO authenticated;
-- Messages are immutable. Removing a session cascades to its messages.
GRANT SELECT,INSERT ON public.chat_messages TO authenticated;
GRANT ALL ON public.user_profiles,public.chat_sessions,public.chat_messages,public.user_memories,
 public.saved_student_tools TO service_role;

-- AFTER INSERT avoids counting rows skipped by ON CONFLICT. The single guarded
-- UPDATE both verifies ownership and serializes counters for each session.
DROP TRIGGER trg_sync_session_on_message_insert ON public.chat_messages;
CREATE OR REPLACE FUNCTION public.sync_session_on_message_insert() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.chat_sessions
  SET message_count = message_count+1, total_tokens_est = total_tokens_est + NEW.token_estimate
  WHERE id = NEW.session_id AND user_id = NEW.user_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invalid chat session' USING ERRCODE='42501'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_sync_session_on_message_insert AFTER INSERT ON public.chat_messages
 FOR EACH ROW EXECUTE FUNCTION public.sync_session_on_message_insert();
ALTER FUNCTION public.handle_new_auth_user() SET search_path = '';
ALTER FUNCTION public.set_updated_at() SET search_path = '';
REVOKE EXECUTE ON FUNCTION public.handle_new_auth_user(),public.set_updated_at(),
 public.sync_session_on_message_insert() FROM PUBLIC,anon,authenticated;
INSERT INTO public.user_profiles(user_id) SELECT id FROM auth.users ON CONFLICT DO NOTHING;

-- Authenticated caller, RLS enforced throughout. No service key for student data.
-- Each RPC runs only AFTER streaming. The insert writes both messages or neither.
CREATE FUNCTION public.save_chat_turn(
  p_session uuid, p_new boolean, p_expected integer, p_title text,
  p_personalized boolean, p_question jsonb, p_answer jsonb,
  p_version timestamptz, p_patch jsonb, p_facts jsonb, p_summary text
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  owner_id uuid := auth.uid();
  student public.user_profiles%ROWTYPE;
  before_count integer;
  changed boolean := false;
  can_learn boolean := false;
  n integer;
  stamp timestamptz;
  patch jsonb := jsonb_strip_nulls(coalesce(p_patch,'{}'::jsonb));
  normalized public.user_profiles%ROWTYPE;
BEGIN
  IF owner_id IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  IF p_personalized AND p_version IS NOT NULL THEN
    SELECT * INTO student FROM public.user_profiles WHERE user_id=owner_id FOR UPDATE;
    can_learn := student.auto_memory_enabled AND student.personalized_mode AND student.updated_at=p_version;
  END IF;
  IF p_new THEN
    INSERT INTO public.chat_sessions(id,user_id,title) VALUES(p_session,owner_id,left(p_title,200))
    ON CONFLICT(id) DO NOTHING;
  END IF;
  SELECT message_count INTO before_count FROM public.chat_sessions
    WHERE id=p_session AND user_id=owner_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Chat unavailable' USING ERRCODE='42501'; END IF;
  IF EXISTS(SELECT FROM public.chat_messages WHERE id=(p_question->>'id')::uuid AND session_id=p_session AND role='user')
     AND EXISTS(SELECT FROM public.chat_messages WHERE id=(p_answer->>'id')::uuid AND session_id=p_session AND role='assistant') THEN
    RETURN jsonb_build_object('duplicate',true,'updated',false);
  END IF;
  IF before_count IS DISTINCT FROM p_expected OR (p_new AND before_count<>0) THEN
    RAISE EXCEPTION 'Chat changed during generation' USING ERRCODE='PT409';
  END IF;
  stamp := clock_timestamp();
  INSERT INTO public.chat_messages
    (id,session_id,user_id,role,content,web_search_used,personalized_used,attachments_meta,sources,
     followups,widgets_payload,token_estimate,created_at,grounding_entry,model)
  VALUES
    ((p_question->>'id')::uuid,p_session,owner_id,'user',p_question->>'content',false,p_personalized,
      coalesce(p_question->'attachments_meta','[]'),'[]','{}','[]',(p_question->>'token_estimate')::int,stamp,NULL,NULL),
    ((p_answer->>'id')::uuid,p_session,owner_id,'assistant',p_answer->>'content',
      (p_answer->>'web_search_used')::boolean,p_personalized,'[]',coalesce(p_answer->'sources','[]'),
      ARRAY(SELECT jsonb_array_elements_text(p_answer->'followups')),coalesce(p_answer->'widgets_payload','[]'),
      (p_answer->>'token_estimate')::int,stamp+interval '1 microsecond',p_answer->>'grounding_entry',p_answer->>'model');

  IF can_learn THEN
    IF patch <> '{}'::jsonb THEN
      -- Populate only the allowed user-facing fields. Existing scores survive
      -- a partial update. The model cannot change consent or ownership.
      normalized := jsonb_populate_record(student,patch);
      IF patch ? 'exam_scores' THEN normalized.exam_scores := student.exam_scores || normalized.exam_scores; END IF;
      IF normalized IS DISTINCT FROM student THEN
        UPDATE public.user_profiles SET
          highest_education=normalized.highest_education, currently_studying=normalized.currently_studying,
          current_course=normalized.current_course, current_institution=normalized.current_institution,
          current_year=normalized.current_year, current_city=normalized.current_city, career_goal=normalized.career_goal,
          learning_mode=normalized.learning_mode, target_degree=normalized.target_degree,
          interests=normalized.interests, annual_budget_inr=normalized.annual_budget_inr,
          exam_scores=normalized.exam_scores, preferred_locations=normalized.preferred_locations
        WHERE user_id=owner_id;
        changed := true;
      END IF;
    END IF;
    INSERT INTO public.user_memories AS m(user_id,memory_key,category,fact_text,source_session_id)
    SELECT owner_id,f.memory_key,f.category,f.fact_text,p_session
    FROM jsonb_to_recordset(coalesce(p_facts,'[]')) AS f(memory_key text,category text,fact_text text)
    ON CONFLICT (user_id,memory_key) DO UPDATE SET
      fact_text=excluded.fact_text,category=excluded.category,source_session_id=excluded.source_session_id,is_active=true
    WHERE (m.fact_text,m.category,m.is_active) IS DISTINCT FROM (excluded.fact_text,excluded.category,true);
    GET DIAGNOSTICS n = ROW_COUNT;
    changed := changed OR n>0;
    IF nullif(trim(p_summary),'') IS NOT NULL AND (before_count=0 OR (before_count+2)%4=0) THEN
      UPDATE public.chat_sessions SET rolling_summary=left(p_summary,600) WHERE id=p_session AND user_id=owner_id;
    END IF;
  END IF;
  RETURN jsonb_build_object('duplicate',false,'updated',changed);
END;
$$;
REVOKE ALL ON FUNCTION public.save_chat_turn FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_chat_turn TO authenticated;

-- Editing or forgetting memories invalidates pending extractions and old
-- summaries. The user's questionnaire and visible chat transcripts stay intact.
CREATE FUNCTION public.manage_student_memory(p_action text,p_id uuid DEFAULT NULL,p_text text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE u uuid := auth.uid();
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  UPDATE public.user_profiles SET updated_at=clock_timestamp() WHERE user_id=u;
  IF p_action='edit' AND nullif(trim(p_text),'') IS NOT NULL THEN
    UPDATE public.user_memories SET fact_text=trim(p_text) WHERE user_id=u AND id=p_id;
  ELSIF p_action='delete' THEN
    DELETE FROM public.user_memories WHERE user_id=u AND id=p_id;
  ELSIF p_action='clear' THEN
    DELETE FROM public.user_memories WHERE user_id=u;
  ELSE RAISE EXCEPTION 'Invalid memory action'; END IF;
  IF NOT FOUND AND p_action <> 'clear' THEN RAISE EXCEPTION 'Memory not found' USING ERRCODE='PT404'; END IF;
  UPDATE public.chat_sessions SET rolling_summary=NULL WHERE user_id=u AND rolling_summary IS NOT NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.manage_student_memory FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.manage_student_memory TO authenticated;
NOTIFY pgrst, 'reload schema';
