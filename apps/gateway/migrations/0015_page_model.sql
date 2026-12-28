-- Who makes a project's pages (plans/local-coding.md section 2, step 3). NULL:
-- the studio's PAGE_MODEL. Otherwise one of POOL_PAGE_MODELS in
-- apps/studio/src/agent.js, served by a computer in the pool; the owner picks it.
ALTER TABLE projects ADD COLUMN page_model TEXT;
