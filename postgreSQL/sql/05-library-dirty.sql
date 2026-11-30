-- Chapter 5 exercise: a library database WITHOUT constraints, containing dirty data.
-- Load or reset (run from the postgreSQL/ folder, container from 00-README section 6):
--   docker exec -i pg-learn psql -U dev -d learn < sql/05-library-dirty.sql
-- Then connect:  docker exec -it pg-learn psql -U dev -d library
-- WARNING: drops and recreates the database library.

DROP DATABASE IF EXISTS library;
CREATE DATABASE library;
\c library
CREATE TABLE members (id integer PRIMARY KEY, email text, full_name text, status text);
CREATE TABLE books (id integer PRIMARY KEY, isbn text, title text, copies integer);
CREATE TABLE loans (id integer PRIMARY KEY, member_id integer, book_id integer, loaned_at timestamptz, due_at timestamptz, returned_at timestamptz);
INSERT INTO members VALUES
    (1, 'asha@example.com', 'Asha Rao',   'active'),
    (2, 'ASHA@example.com', 'Asha R.',    'active'),
    (3, NULL,               'Ben Carter', 'active'),
    (4, 'chen@example.com', 'Chen Li',    'actve'),
    (5, 'dina@example.com', 'Dina Shah',  'suspended');
INSERT INTO books VALUES
    (1, '978-0134757599', 'Refactoring',              3),
    (2, '978-1449373320', 'Designing Data-Intensive Applications', 2),
    (3, '978-1449373320', 'DDIA (duplicate entry)',   1),
    (4, '978-0596007126', 'Head First Design Patterns', -1);
INSERT INTO loans VALUES
    (1, 1, 1, '2026-11-01 10:00+00', '2026-11-15 10:00+00', '2026-11-10 09:00+00'),
    (2, 1, 2, '2026-11-20 10:00+00', '2026-12-04 10:00+00', NULL),
    (3, 99, 1, '2026-11-05 10:00+00', '2026-11-19 10:00+00', NULL),
    (4, 4, 2, '2026-11-10 10:00+00', '2026-11-01 10:00+00', NULL),
    (5, 5, 1, '2026-11-12 10:00+00', '2026-11-26 10:00+00', '2026-11-11 10:00+00'),
    (6, 1, 2, '2026-11-21 10:00+00', '2026-12-05 10:00+00', NULL);
