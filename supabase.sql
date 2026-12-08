CREATE TABLE IF NOT EXISTS public.clinic_app_state (
  singleton_id smallint PRIMARY KEY CHECK (singleton_id = 1),
  payload jsonb NOT NULL,
  revision bigint NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'clinic-media',
  'clinic-media',
  false,
  3145728,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET name = EXCLUDED.name,
    public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

ALTER TABLE public.clinic_app_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.clinic_app_state FROM anon, authenticated;
GRANT ALL ON public.clinic_app_state TO service_role;

CREATE OR REPLACE FUNCTION public.mune_save_state(p_payload jsonb, p_expected_revision bigint)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  current_revision bigint;
BEGIN
  SELECT revision INTO current_revision
  FROM public.clinic_app_state
  WHERE singleton_id = 1
  FOR UPDATE;

  IF current_revision IS NULL OR current_revision <> p_expected_revision THEN
    RAISE EXCEPTION 'Clinic data changed in another session.'
      USING ERRCODE = '40001';
  END IF;

  UPDATE public.clinic_app_state
  SET payload = p_payload, revision = current_revision + 1, updated_at = now()
  WHERE singleton_id = 1;

  RETURN current_revision + 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.mune_register_user(
  p_user jsonb,
  p_initial_payload jsonb DEFAULT NULL,
  p_initial_admin_email text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  current_payload jsonb;
  current_revision bigint;
  current_users jsonb;
  new_role text;
  new_payload jsonb;
BEGIN
  SELECT payload, revision INTO current_payload, current_revision
  FROM public.clinic_app_state
  WHERE singleton_id = 1
  FOR UPDATE;

  IF current_payload IS NULL THEN
    IF p_initial_payload IS NULL THEN
      RAISE EXCEPTION 'Clinic data is not initialized.';
    END IF;
    current_payload := p_initial_payload;
    current_revision := 0;
  END IF;

  current_users := COALESCE(current_payload->'users', '[]'::jsonb);
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(current_users) AS existing_user
    WHERE lower(existing_user->>'email') = lower(p_user->>'email')
  ) THEN
    RAISE EXCEPTION 'An account with that email already exists.'
      USING ERRCODE = '23505';
  END IF;

  IF jsonb_array_length(current_users) = 0 THEN
    IF p_initial_admin_email IS NULL
      OR lower(p_user->>'email') <> lower(p_initial_admin_email) THEN
      RAISE EXCEPTION 'The first administrator email does not match the configured setup email.'
        USING ERRCODE = '42501';
    END IF;
    new_role := 'admin';
  ELSE
    new_role := COALESCE(p_user->>'role', 'patient');
    IF new_role <> 'patient' THEN
      RAISE EXCEPTION 'Public registration can only create patient accounts.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  new_payload := jsonb_set(
    current_payload,
    '{users}',
    current_users || jsonb_set(p_user, '{role}', to_jsonb(new_role), true),
    true
  );

  IF current_revision = 0 THEN
    INSERT INTO public.clinic_app_state (singleton_id, payload, revision)
    VALUES (1, new_payload, 1);
    current_revision := 1;
  ELSE
    UPDATE public.clinic_app_state
    SET payload = new_payload, revision = current_revision + 1, updated_at = now()
    WHERE singleton_id = 1;
    current_revision := current_revision + 1;
  END IF;

  RETURN jsonb_build_object('payload', new_payload, 'revision', current_revision, 'role', new_role);
END;
$$;

REVOKE ALL ON FUNCTION public.mune_save_state(jsonb, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mune_register_user(jsonb, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mune_save_state(jsonb, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.mune_register_user(jsonb, jsonb, text) TO service_role;
