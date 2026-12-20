-- Abstract AI • active context accounting and durable student memory
ALTER TABLE public.user_profiles
    ADD COLUMN IF NOT EXISTS auto_memory_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.chat_sessions
    ADD COLUMN IF NOT EXISTS rolling_summary TEXT CHECK (char_length(rolling_summary) <= 800),
    ADD COLUMN IF NOT EXISTS total_tokens_est INTEGER NOT NULL DEFAULT 0 CHECK (total_tokens_est >= 0);
ALTER TABLE public.chat_messages
    ADD COLUMN IF NOT EXISTS token_estimate INTEGER NOT NULL DEFAULT 0 CHECK (token_estimate >= 0);

CREATE TABLE IF NOT EXISTS public.user_memories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    memory_key TEXT NOT NULL CHECK (char_length(memory_key) <= 80),
    category TEXT NOT NULL CHECK (category IN (
        'academics','exam_scores','target_colleges','career_goal',
        'budget','location','preference','other'
    )),
    fact_text TEXT NOT NULL CHECK (char_length(fact_text) <= 300),
    source_session_id UUID REFERENCES public.chat_sessions(id) ON DELETE SET NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_user_memories_user_key UNIQUE (user_id, memory_key)
);
CREATE INDEX IF NOT EXISTS idx_user_memories_active
    ON public.user_memories (user_id, updated_at DESC) WHERE is_active = TRUE;
DROP TRIGGER IF EXISTS trg_user_memories_updated_at ON public.user_memories;
CREATE TRIGGER trg_user_memories_updated_at BEFORE UPDATE ON public.user_memories
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.sync_session_on_message_insert()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE session_owner UUID;
BEGIN
    SELECT user_id INTO session_owner FROM public.chat_sessions
        WHERE id = NEW.session_id AND deleted_at IS NULL;
    IF session_owner IS NULL OR session_owner <> NEW.user_id THEN
       RAISE EXCEPTION 'Unauthorized or invalid chat session reference';
    END IF;
    UPDATE public.chat_sessions SET message_count = message_count + 1,
        total_tokens_est = total_tokens_est + COALESCE(NEW.token_estimate,0),
        updated_at = NOW() WHERE id = NEW.session_id;
    RETURN NEW;
END;
$$;
ALTER TABLE public.user_memories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "memories_select_own" ON public.user_memories FOR SELECT TO authenticated
    USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "memories_insert_own" ON public.user_memories FOR INSERT TO authenticated
    WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "memories_update_own" ON public.user_memories FOR UPDATE TO authenticated
    USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "memories_delete_own" ON public.user_memories FOR DELETE TO authenticated
    USING ((SELECT auth.uid()) = user_id);
