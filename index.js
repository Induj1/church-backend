const express = require('express');
const multer = require('multer');
const dotenv = require('dotenv');
const cors = require('cors');
const { createClient } = require('@supabase/supabase-js');

dotenv.config();

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const STORAGE_BUCKET = process.env.STORAGE_BUCKET || 'public';

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in env');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const ADMIN_API_KEY = process.env.ADMIN_API_KEY || null;
if (!ADMIN_API_KEY) {
  console.warn('WARNING: ADMIN_API_KEY is not set. Upload endpoint will be public.');
}

// Middleware to protect admin endpoints when ADMIN_API_KEY is set.
function checkApiKey(req, res, next) {
  if (!ADMIN_API_KEY) return next();
  const headerKey = req.header('x-api-key');
  const auth = req.header('authorization');
  let token = headerKey;
  if (!token && auth && auth.toLowerCase().startsWith('bearer ')) {
    token = auth.slice(7).trim();
  }
  if (token && token === ADMIN_API_KEY) return next();
  return res.status(401).json({ error: 'unauthorized' });
}

const app = express();
app.use(cors());
app.use(express.json());

const upload = multer({ storage: multer.memoryStorage() });

// POST /upload - multipart/form-data with field 'file' and optional 'title', 'type', 'category', etc.
app.post('/upload', checkApiKey, upload.fields([
  { name: 'file', maxCount: 1 },
  { name: 'audioFile', maxCount: 1 }
]), async (req, res) => {
  try {
    const { title, type, category, language, description, event_date } = req.body;
    const files = req.files;
    
    if (!files || (!files.file && !files.audioFile)) {
      return res.status(400).json({ error: 'At least one file is required' });
    }

    let fileUrl = null;
    let audioUrl = null;
    let filePath = null;
    let audioPath = null;

    // Upload main file (image/PDF)
    if (files.file && files.file[0]) {
      const file = files.file[0];
      const timestamp = Date.now();
      filePath = `${type || 'media'}/${timestamp}-${file.originalname}`;

      const { data: uploadData, error: uploadError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(filePath, file.buffer, {
          contentType: file.mimetype,
          upsert: false,
        });

      if (uploadError) throw uploadError;

      const { data: publicData } = supabase.storage
        .from(STORAGE_BUCKET)
        .getPublicUrl(filePath);

      fileUrl = publicData.publicUrl;
    }

    // Upload audio file
    if (files.audioFile && files.audioFile[0]) {
      const audioFile = files.audioFile[0];
      const timestamp = Date.now();
      audioPath = `audio/${timestamp}-${audioFile.originalname}`;

      const { data: audioUploadData, error: audioUploadError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(audioPath, audioFile.buffer, {
          contentType: audioFile.mimetype,
          upsert: false,
        });

      if (audioUploadError) throw audioUploadError;

      const { data: audioPublicData } = supabase.storage
        .from(STORAGE_BUCKET)
        .getPublicUrl(audioPath);

      audioUrl = audioPublicData.publicUrl;
    }

    // insert metadata into 'contents' table
    const insertPayload = {
      title: title || 'Untitled',
      type: type || 'media',
      category: category || null,
      file_url: fileUrl,
      audio_url: audioUrl,
      storage_path: filePath,
      audio_storage_path: audioPath,
      language: language || null,
      description: description || null,
      event_date: event_date || null,
      created_at: new Date().toISOString(),
    };

    const { data: insertData, error: insertError } = await supabase
      .from('contents')
      .insert([insertPayload])
      .select();

    if (insertError) throw insertError;

    res.json({ success: true, fileUrl, audioUrl, record: insertData[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message || String(err) });
  }
});

app.get('/contents', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('contents')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    res.json({ data });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message || String(err) });
  }
});

// DELETE /contents/:id - removes DB record and deletes file from storage (if present)
app.delete('/contents/:id', checkApiKey, async (req, res) => {
  const id = req.params.id;
  try {
    // fetch record
    const { data: rows, error: selectError } = await supabase
      .from('contents')
      .select('storage_path, audio_storage_path')
      .eq('id', id)
      .limit(1)
      .single();

    if (selectError && selectError.code === 'PGRST116') {
      // not found
      return res.status(404).json({ error: 'not found' });
    }
    if (selectError) throw selectError;

    const storagePath = rows?.storage_path;
    const audioStoragePath = rows?.audio_storage_path;

    // Delete main file
    if (storagePath) {
      const { data: removeData, error: removeError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .remove([storagePath]);
      if (removeError) {
        console.error('Storage remove error', removeError);
      }
    }

    // Delete audio file
    if (audioStoragePath) {
      const { data: removeAudioData, error: removeAudioError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .remove([audioStoragePath]);
      if (removeAudioError) {
        console.error('Audio storage remove error', removeAudioError);
      }
    }

    const { data: delData, error: delError } = await supabase
      .from('contents')
      .delete()
      .eq('id', id);

    if (delError) throw delError;

    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message || String(err) });
  }
});

const port = process.env.PORT || 4000;
app.listen(port, () => console.log(`Server listening on ${port}`));
