-- ============================================================================
-- ABSTRACT AI - HIGH-CONCURRENCY SUPABASE POSTGRESQL SCHEMA
-- Engineered for 500+ concurrent users with InitPlan-optimized RLS & Indexing
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. USER PROFILES (Student Academic Profile & Personalisation Preferences)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_profiles (
    user_id             UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    display_name        TEXT CHECK (char_length(display_name) <= 100),
    highest_education   TEXT CHECK (char_length(highest_education) <= 120),
    currently_studying  BOOLEAN NOT NULL DEFAULT FALSE,
    current_course      TEXT CHECK (char_length(current_course) <= 150),
    current_institution TEXT CHECK (char_length(current_institution) <= 180),
    target_degree       TEXT CHECK (char_length(target_degree) <= 150),
    interests           TEXT[] NOT NULL DEFAULT '{}',
    preferred_locations TEXT[] NOT NULL DEFAULT '{}',
    annual_budget_inr   INTEGER CHECK (annual_budget_inr IS NULL OR (annual_budget_inr >= 0 AND annual_budget_inr <= 50000000)),
    exam_scores         JSONB NOT NULL DEFAULT '{}'::jsonb,
    personalized_mode   BOOLEAN NOT NULL DEFAULT TRUE,
    onboarding_complete BOOLEAN NOT NULL DEFAULT FALSE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT exam_scores_size_limit CHECK (octet_length(exam_scores::text) <= 4096)
);

-- ----------------------------------------------------------------------------
-- 2. CHAT SESSIONS (Persistent History Only - Temporary Chats Never Stored)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.chat_sessions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    title               TEXT NOT NULL DEFAULT 'New Conversation' CHECK (char_length(title) <= 200),
    message_count       INTEGER NOT NULL DEFAULT 0 CHECK (message_count >= 0),
    is_archived         BOOLEAN NOT NULL DEFAULT FALSE,
    deleted_at          TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Partial composite index for ultra-fast left-sidebar history loads
CREATE INDEX IF NOT EXISTS idx_chat_sessions_user_active_updated
    ON public.chat_sessions (user_id, updated_at DESC)
    WHERE deleted_at IS NULL AND is_archived = FALSE;

-- ----------------------------------------------------------------------------
-- 3. CHAT MESSAGES (Stores Grounded Sources, Follow-Ups & Interactive Widgets)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.chat_messages (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id          UUID NOT NULL REFERENCES public.chat_sessions(id) ON DELETE CASCADE,
    user_id             UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    role                TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content             TEXT NOT NULL CHECK (char_length(content) <= 30000),
    web_search_used     BOOLEAN NOT NULL DEFAULT FALSE,
    personalized_used   BOOLEAN NOT NULL DEFAULT TRUE,
    attachments_meta    JSONB NOT NULL DEFAULT '[]'::jsonb,
    sources             JSONB NOT NULL DEFAULT '[]'::jsonb,
    followups           TEXT[] NOT NULL DEFAULT '{}',
    widgets_payload     JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT attachments_size_limit CHECK (octet_length(attachments_meta::text) <= 8192),
    CONSTRAINT sources_size_limit     CHECK (octet_length(sources::text) <= 16384),
    CONSTRAINT widgets_size_limit     CHECK (octet_length(widgets_payload::text) <= 32768)
);

-- Hot-path index for cursor/paginated message loading per conversation
CREATE INDEX IF NOT EXISTS idx_chat_messages_session_created
    ON public.chat_messages (session_id, created_at ASC);

-- Direct user_id index to keep RLS scans index-only
CREATE INDEX IF NOT EXISTS idx_chat_messages_user_id
    ON public.chat_messages (user_id);

-- ----------------------------------------------------------------------------
-- 4. SAVED WIDGET SNAPSHOTS (Optional Saved Comparisons & Fee Estimates)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.saved_student_tools (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    tool_type           TEXT NOT NULL CHECK (tool_type IN ('college_comparison', 'fee_calculator')),
    label               TEXT NOT NULL CHECK (char_length(label) <= 180),
    payload             JSONB NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT tool_payload_size_limit CHECK (octet_length(payload::text) <= 32768)
);

CREATE INDEX IF NOT EXISTS idx_saved_student_tools_user_type
    ON public.saved_student_tools (user_id, tool_type, updated_at DESC);

-- ----------------------------------------------------------------------------
-- 5. ATOMIC TRIGGERS (Auto-Timestamps, Ownership Integrity & Session Counters)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_user_profiles_updated_at ON public.user_profiles;
CREATE TRIGGER trg_user_profiles_updated_at
    BEFORE UPDATE ON public.user_profiles
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_chat_sessions_updated_at ON public.chat_sessions;
CREATE TRIGGER trg_chat_sessions_updated_at
    BEFORE UPDATE ON public.chat_sessions
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_saved_student_tools_updated_at ON public.saved_student_tools;
CREATE TRIGGER trg_saved_student_tools_updated_at
    BEFORE UPDATE ON public.saved_student_tools
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Prevent inserting a message into another user's session + update session stats atomically
CREATE OR REPLACE FUNCTION public.sync_session_on_message_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    session_owner UUID;
BEGIN
    SELECT user_id INTO session_owner
    FROM public.chat_sessions
    WHERE id = NEW.session_id AND deleted_at IS NULL;

    IF session_owner IS NULL OR session_owner <> NEW.user_id THEN
        RAISE EXCEPTION 'Unauthorized or invalid chat session reference';
    END IF;

    UPDATE public.chat_sessions
    SET message_count = message_count + 1,
        updated_at    = NOW()
    WHERE id = NEW.session_id;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_session_on_message_insert ON public.chat_messages;
CREATE TRIGGER trg_sync_session_on_message_insert
    BEFORE INSERT ON public.chat_messages
    FOR EACH ROW EXECUTE FUNCTION public.sync_session_on_message_insert();

-- Auto-create empty profile row whenever a new auth user (anonymous or email) is created
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.user_profiles (user_id)
    VALUES (NEW.id)
    ON CONFLICT (user_id) DO NOTHING;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- ----------------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY (RLS) - INITPLAN-OPTIMIZED FOR HIGH CONCURRENCY
-- ----------------------------------------------------------------------------
ALTER TABLE public.user_profiles       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_sessions       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_student_tools ENABLE ROW LEVEL SECURITY;

-- Restrict roles strictly to authenticated (includes Supabase Anonymous Auth users)
-- user_profiles policies
CREATE POLICY "profiles_select_own" ON public.user_profiles
    FOR SELECT TO authenticated
    USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "profiles_insert_own" ON public.user_profiles
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "profiles_update_own" ON public.user_profiles
    FOR UPDATE TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

-- chat_sessions policies
CREATE POLICY "sessions_select_own" ON public.chat_sessions
    FOR SELECT TO authenticated
    USING ((SELECT auth.uid()) = user_id AND deleted_at IS NULL);

CREATE POLICY "sessions_insert_own" ON public.chat_sessions
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "sessions_update_own" ON public.chat_sessions
    FOR UPDATE TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "sessions_delete_own" ON public.chat_sessions
    FOR DELETE TO authenticated
    USING ((SELECT auth.uid()) = user_id);

-- chat_messages policies (Zero-JOIN direct user_id check)
CREATE POLICY "messages_select_own" ON public.chat_messages
    FOR SELECT TO authenticated
    USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "messages_insert_own" ON public.chat_messages
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "messages_delete_own" ON public.chat_messages
    FOR DELETE TO authenticated
    USING ((SELECT auth.uid()) = user_id);

-- saved_student_tools policies
CREATE POLICY "tools_select_own" ON public.saved_student_tools
    FOR SELECT TO authenticated
    USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "tools_insert_own" ON public.saved_student_tools
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "tools_update_own" ON public.saved_student_tools
    FOR UPDATE TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "tools_delete_own" ON public.saved_student_tools
    FOR DELETE TO authenticated
    USING ((SELECT auth.uid()) = user_id);
