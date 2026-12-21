-- Périodes scolaires et appréciations des bulletins.
ALTER TABLE school_exams ADD COLUMN IF NOT EXISTS term TEXT NOT NULL DEFAULT 'Trimestre 1';
CREATE INDEX IF NOT EXISTS school_exams_company_term_idx
  ON school_exams(company_id,term,class_id,exam_date);
CREATE TABLE IF NOT EXISTS school_report_card_notes (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  enrollment_id BIGINT NOT NULL,
  term TEXT NOT NULL,
  teacher_appreciation TEXT,
  conduct TEXT,
  council_decision TEXT,
  updated_by INTEGER,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(company_id,enrollment_id,term),
  FOREIGN KEY(enrollment_id,company_id) REFERENCES school_enrollments(id,company_id) ON DELETE CASCADE,
  FOREIGN KEY(updated_by,company_id) REFERENCES users(id,company_id) ON DELETE SET NULL (updated_by)
);
