CREATE TABLE IF NOT EXISTS user_appearance_preferences (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  preferences JSONB NOT NULL DEFAULT '{"theme":"light","fontScale":"1","accent":"blue","fontFamily":"system","density":"comfortable","sidebar":"normal"}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
