-- 022_branding.sql — a workspace can carry its own name and colours
--
-- Agencies sell under their own name. The mark is a URL (not base64 in the
-- database) and the accent is a validated hex colour, applied as a CSS
-- variable by the shell.

alter table portfolio
  add column if not exists brand_logo_url text,
  add column if not exists brand_color text;
