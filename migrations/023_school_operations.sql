-- Personnel, matières et suivi des présences scolaires.
CREATE TABLE IF NOT EXISTS school_staff (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  staff_number TEXT NOT NULL,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  staff_role TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(id, company_id),
  UNIQUE(company_id, staff_number)
);
CREATE TABLE IF NOT EXISTS school_subjects (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(id, company_id),
  UNIQUE(company_id, name),
  UNIQUE(company_id, code)
);
CREATE TABLE IF NOT EXISTS school_attendance (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  enrollment_id BIGINT NOT NULL,
  attendance_date DATE NOT NULL DEFAULT CURRENT_DATE,
  status TEXT NOT NULL CHECK (status IN ('present','absent','late','excused')),
  note TEXT,
  recorded_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(enrollment_id, company_id)
    REFERENCES school_enrollments(id, company_id) ON DELETE CASCADE,
  FOREIGN KEY(recorded_by, company_id)
    REFERENCES users(id, company_id) ON DELETE SET NULL (recorded_by),
  UNIQUE(company_id, enrollment_id, attendance_date)
);
CREATE INDEX IF NOT EXISTS school_staff_company_name_idx
  ON school_staff(company_id, last_name, first_name);
CREATE INDEX IF NOT EXISTS school_subjects_company_active_idx
  ON school_subjects(company_id, active, name);
CREATE INDEX IF NOT EXISTS school_attendance_company_date_idx
  ON school_attendance(company_id, attendance_date DESC, status);
