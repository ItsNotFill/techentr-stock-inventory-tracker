-- Private Storage bucket for photos (stage 9: end-of-day report photos; later
-- invoices). Nothing reaches it from the browser: the server checks the role
-- and uploads with the secret key, under "<location_id>/...". No policies on
-- storage.objects are added, so signed-in users cannot read or write it
-- directly (Storage RLS denies by default). DECISIONS.md 110.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('photos', 'photos', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE
  SET public = false,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;
