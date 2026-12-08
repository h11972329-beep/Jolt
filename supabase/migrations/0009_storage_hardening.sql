-- 0009 storage hardening (final review of phase 2):
-- * Public buckets serve files by URL without any SELECT policy; a SELECT policy only enables listing,
--   which would let anyone enumerate every property (drafts included) in property-images.
-- * Buckets accept only raster images up to 5 MB.
-- * Inquiry contact fields are bounded even for direct API inserts.

alter table public.inquiries
  add constraint inquiries_phone_len check (phone is null or length(phone) <= 20),
  add constraint inquiries_email_len check (email is null or length(email) <= 254);

do $$
begin
  if to_regclass('storage.objects') is null then
    return;
  end if;

  update storage.buckets
     set file_size_limit = 5 * 1024 * 1024,
         allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png', 'image/avif']
   where id in ('site-media', 'property-images');

  drop policy if exists jolt_media_public_read on storage.objects;

  -- Listing/reading object rows (needed for upsert and the admin/owner UIs), never for anon.
  create policy jolt_site_media_admin_select on storage.objects for select to authenticated
    using (bucket_id = 'site-media' and public.is_admin());
  create policy jolt_property_images_select on storage.objects for select to authenticated
    using (bucket_id = 'property-images' and public.can_write_property_object(name));
end $$;
