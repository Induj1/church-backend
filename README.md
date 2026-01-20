Church Admin Server (Node + Supabase)
====================================

This small server accepts file uploads from an admin UI (or curl/Postman) and stores files in Supabase Storage and metadata in a Postgres table named `contents`.

Setup
--
1. Create a Supabase project at https://app.supabase.com.
2. Create a bucket (e.g., "public") under Storage and set public access if you want files to be publicly available.
3. Create a table `contents` with suggested SQL:

```sql
create table if not exists contents (
  id uuid default gen_random_uuid() primary key,
  title text,
  type text,
  category text,
  file_url text,
  storage_path text,
  created_at timestamp with time zone default now()
);
```

4. Copy `.env.example` to `.env` and fill in `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (service role key from Supabase > Settings > API).

Run
--
Install dependencies and start the server:

Windows PowerShell:

```powershell
cd server; npm install; npm run start
```

Endpoints
--
- POST /upload - multipart/form-data. Field name `file` required. Optional fields: `title`, `type`, `category`.
  - Returns the public URL and DB record.
- GET /contents - returns a list of content records ordered by created_at desc.

Protection / API key
--
The server supports an optional `ADMIN_API_KEY` to protect admin endpoints. If you set `ADMIN_API_KEY` in the `.env` file, the POST `/upload` endpoint will require either:

- Header `x-api-key: <ADMIN_API_KEY>`
- OR header `Authorization: Bearer <ADMIN_API_KEY>`

Example curl (with API key):

```bash
curl -X POST \
  -H "x-api-key: your_admin_api_key_here" \
  -F "file=@/path/to/file.jpg" \
  -F "title=Daily Devotion" \
  http://localhost:4000/upload
```

If `ADMIN_API_KEY` is not set the server will print a warning and the upload endpoint will be public (no auth).

Delete endpoint
--
Admins can remove content (DB row + stored file) using:

- DELETE /contents/:id (requires ADMIN_API_KEY if set)

Example curl to delete a record:

```bash
curl -X DELETE -H "x-api-key: your_admin_api_key_here" http://localhost:4000/contents/<id>
```

The endpoint will attempt to delete the storage file (if `storage_path` exists for the record) and then delete the DB row.

Security notes
--
- Keep the service role key secret. The server uses it to upload files and write to the DB. Do not ship it in client apps.
