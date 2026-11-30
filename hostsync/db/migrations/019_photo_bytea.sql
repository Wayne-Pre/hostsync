-- 019_photo_bytea.sql — proof photos stop living as base64 text
--
-- The phone already downsizes every photo before upload. Storing the decoded
-- bytes removes the 33% base64 tax and keeps backups small. Legacy rows are
-- decoded in place; data_url stays nullable only so old snapshots still read.

alter table task_photo add column if not exists data bytea;
alter table task_photo add column if not exists mime_type text;
alter table task_photo alter column data_url drop not null;

update task_photo
   set data = decode(substring(data_url from 'base64,(.*)$'), 'base64')
 where data is null
   and data_url like 'data:image/%';

update task_photo
   set mime_type = case
         when data_url like 'data:image/png;%' then 'image/png'
         when data_url like 'data:image/webp;%' then 'image/webp'
         when data_url like 'data:image/gif;%' then 'image/gif'
         else 'image/jpeg'
       end
 where mime_type is null;
