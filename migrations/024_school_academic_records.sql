-- Emplois du temps, examens, notes et synthèse des bulletins.
CREATE TABLE IF NOT EXISTS school_timetable (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  class_id BIGINT NOT NULL,
  subject_id BIGINT NOT NULL,
  staff_id BIGINT,
  weekday SMALLINT NOT NULL CHECK (weekday BETWEEN 1 AND 6),
  starts_at TIME NOT NULL,
  ends_at TIME NOT NULL,
  room TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (ends_at > starts_at),
  FOREIGN KEY(class_id, company_id) REFERENCES school_classes(id, company_id) ON DELETE CASCADE,
  FOREIGN KEY(subject_id, company_id) REFERENCES school_subjects(id, company_id) ON DELETE CASCADE,
  FOREIGN KEY(staff_id, company_id) REFERENCES school_staff(id, company_id) ON DELETE SET NULL (staff_id)
);
CREATE INDEX IF NOT EXISTS school_timetable_company_class_day_idx
  ON school_timetable(company_id, class_id, weekday, starts_at);
CREATE TABLE IF NOT EXISTS school_exams (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  class_id BIGINT NOT NULL,
  subject_id BIGINT NOT NULL,
  title TEXT NOT NULL,
  exam_date DATE NOT NULL,
  max_score NUMERIC(8,2) NOT NULL DEFAULT 20 CHECK (max_score > 0),
  coefficient NUMERIC(6,2) NOT NULL DEFAULT 1 CHECK (coefficient > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(id, company_id),
  FOREIGN KEY(class_id, company_id) REFERENCES school_classes(id, company_id) ON DELETE CASCADE,
  FOREIGN KEY(subject_id, company_id) REFERENCES school_subjects(id, company_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS school_exams_company_class_date_idx
  ON school_exams(company_id, class_id, exam_date DESC);
CREATE TABLE IF NOT EXISTS school_grades (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  exam_id BIGINT NOT NULL,
  enrollment_id BIGINT NOT NULL,
  score NUMERIC(8,2) NOT NULL CHECK (score >= 0),
  comment TEXT,
  entered_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(exam_id, company_id) REFERENCES school_exams(id, company_id) ON DELETE CASCADE,
  FOREIGN KEY(enrollment_id, company_id) REFERENCES school_enrollments(id, company_id) ON DELETE CASCADE,
  FOREIGN KEY(entered_by, company_id) REFERENCES users(id, company_id) ON DELETE SET NULL (entered_by),
  UNIQUE(company_id, exam_id, enrollment_id)
);
CREATE INDEX IF NOT EXISTS school_grades_company_enrollment_idx
  ON school_grades(company_id, enrollment_id, exam_id);
