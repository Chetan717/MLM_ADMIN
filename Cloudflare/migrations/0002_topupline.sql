ALTER TABLE attachments ADD COLUMN entry_id TEXT;
CREATE INDEX IF NOT EXISTS attachment_entry ON attachments(task,entry_id);
