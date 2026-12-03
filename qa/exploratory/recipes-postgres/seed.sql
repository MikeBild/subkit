CREATE ROLE qa_writer LOGIN;
CREATE ROLE qa_reader LOGIN;
CREATE TABLE accounts (physical_id integer PRIMARY KEY, id integer NOT NULL, status text NOT NULL, balance_cents integer NOT NULL);
INSERT INTO accounts VALUES
  (1,1,'pending',1200),(2,2,'pending',400),(3,3,'control',770),
  (4,4,'pending',100),(5,4,'pending',200);
CREATE INDEX account_business_id ON accounts (id);
CREATE TABLE events (id integer PRIMARY KEY, created_at timestamp NOT NULL UNIQUE, amount_cents integer NOT NULL);
INSERT INTO events
SELECT i, timestamp '2026-01-01' + i * interval '1 second', (i * 13) % 2000
FROM generate_series(1, 2250) i;
ANALYZE;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT SELECT ON accounts, events TO qa_reader, qa_writer;
GRANT UPDATE (status, balance_cents) ON accounts TO qa_writer;
CREATE TABLE empty_events (LIKE events INCLUDING ALL);
GRANT SELECT ON empty_events TO qa_reader, qa_writer;
