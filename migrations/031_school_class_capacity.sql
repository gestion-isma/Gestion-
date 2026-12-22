-- Garantit l'unicité des classes même lorsque la section est vide.
CREATE UNIQUE INDEX IF NOT EXISTS school_classes_company_name_year_section_uidx
  ON school_classes(company_id,name,school_year,COALESCE(section,''));
