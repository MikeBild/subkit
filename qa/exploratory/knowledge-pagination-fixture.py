import os
import subprocess
import sys

count=int(sys.argv[1])
assert count in (2000,2001)
sql=f"""
BEGIN;
DO $$ BEGIN
  IF (SELECT count(*) FROM tenants) <> 1 THEN
    RAISE EXCEPTION 'Expected one isolated tenant';
  END IF;
  IF EXISTS (SELECT 1 FROM knowledge_sources WHERE slug NOT LIKE 'boundary-source-%') THEN
    RAISE EXCEPTION 'Unexpected preexisting source';
  END IF;
END $$;
INSERT INTO knowledge_sources (tenant_id,name,slug,source_type,source_uri,version,created_at,updated_at)
SELECT tenants.id,'BoundarySource' || lpad(n::text,4,'0'),
       'boundary-source-' || lpad(n::text,4,'0'),'inline','inline:boundary-source-' || n,'v1',
       TIMESTAMPTZ '2026-11-23 00:00:00Z' - n * interval '1 second',
       TIMESTAMPTZ '2026-11-23 00:00:00Z' - n * interval '1 second'
FROM tenants CROSS JOIN generate_series(1,{count}) n
ON CONFLICT (tenant_id, slug) WHERE deleted_at IS NULL DO NOTHING;
COMMIT;
"""
subprocess.run(["docker","exec","-i",os.environ.get("QA_KNOWLEDGE_POSTGRES", "subkit-knowledge-boundary-2001-postgres-1"),"psql","-X","-q","-v","ON_ERROR_STOP=1","-U","subkit","-d","subkit"],input=sql,text=True,check=True)
