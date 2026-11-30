-- Chapter 4 (Database Design): worked example, a multi-tenant task-management app.
-- Load or reset (run from the postgreSQL/ folder, container from 00-README section 6):
--   docker exec -i pg-learn psql -U dev -d learn < sql/04-task-manager.sql
-- Then connect:  docker exec -it pg-learn psql -U dev -d task_manager
-- WARNING: drops and recreates the database task_manager.

DROP DATABASE IF EXISTS task_manager;
CREATE DATABASE task_manager;
\c task_manager

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------

-- Tenants: every customer company is an organization.
CREATE TABLE organizations (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name        text        NOT NULL,
    slug        text        NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- People. A user can belong to several organizations (see memberships).
CREATE TABLE users (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email       text        NOT NULL UNIQUE CHECK (email = lower(email)),
    full_name   text        NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- One-to-one: optional per-user settings, sharing the user's primary key.
CREATE TABLE user_settings (
    user_id              bigint  PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    timezone             text    NOT NULL DEFAULT 'UTC',
    theme                text    NOT NULL DEFAULT 'system' CHECK (theme IN ('light', 'dark', 'system')),
    email_notifications  boolean NOT NULL DEFAULT true
);

-- Many-to-many between organizations and users, with data about the relationship (role).
CREATE TABLE memberships (
    organization_id  bigint      NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id          bigint      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role             text        NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
    joined_at        timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (organization_id, user_id)
);

CREATE TABLE projects (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    organization_id  bigint      NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name             text        NOT NULL,
    archived_at      timestamptz,                         -- NULL = active
    created_at       timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, name)                         -- names unique per organization
);

CREATE TABLE tasks (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id      bigint      NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    parent_task_id  bigint      REFERENCES tasks(id) ON DELETE CASCADE,       -- subtasks (self-reference)
    title           text        NOT NULL CHECK (length(trim(title)) > 0),
    description     text,
    status          text        NOT NULL DEFAULT 'todo'
                                CHECK (status IN ('todo', 'in_progress', 'done')),
    priority        smallint    NOT NULL DEFAULT 3 CHECK (priority BETWEEN 1 AND 4),   -- 1 = urgent
    assignee_id     bigint      REFERENCES users(id) ON DELETE SET NULL,      -- optional
    created_by      bigint      NOT NULL REFERENCES users(id),
    due_on          date,
    completed_at    timestamptz,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT tasks_completed_iff_done CHECK ((status = 'done') = (completed_at IS NOT NULL)),
    CONSTRAINT tasks_not_own_parent     CHECK (parent_task_id <> id)
);

CREATE TABLE labels (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    organization_id  bigint NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name             text   NOT NULL,
    color            text   NOT NULL DEFAULT '#888888' CHECK (color ~ '^#[0-9a-f]{6}$'),
    UNIQUE (organization_id, name)
);

-- Many-to-many between tasks and labels (a pure join table).
CREATE TABLE task_labels (
    task_id   bigint NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    label_id  bigint NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
    PRIMARY KEY (task_id, label_id)
);

CREATE TABLE comments (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id     bigint      NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    author_id   bigint      REFERENCES users(id) ON DELETE SET NULL,          -- keep comment if user leaves
    body        text        NOT NULL CHECK (length(body) BETWEEN 1 AND 10000),
    created_at  timestamptz NOT NULL DEFAULT now(),
    edited_at   timestamptz
);

-- Append-only history ("activity feed" / audit trail).
CREATE TABLE task_events (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id     bigint      NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    actor_id    bigint      REFERENCES users(id) ON DELETE SET NULL,
    event_type  text        NOT NULL CHECK (event_type IN ('created', 'status_changed', 'assigned', 'commented')),
    from_value  text,
    to_value    text,
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- Indexes on foreign keys and common filters (chapter 8 explains each one).
CREATE INDEX projects_organization_id_idx ON projects (organization_id);
CREATE INDEX memberships_user_id_idx       ON memberships (user_id);
CREATE INDEX tasks_project_id_status_idx   ON tasks (project_id, status);
CREATE INDEX tasks_assignee_id_idx         ON tasks (assignee_id) WHERE status <> 'done';
CREATE INDEX tasks_parent_task_id_idx      ON tasks (parent_task_id);
CREATE INDEX task_labels_label_id_idx      ON task_labels (label_id);
CREATE INDEX comments_task_id_idx          ON comments (task_id, created_at);
CREATE INDEX task_events_task_id_idx       ON task_events (task_id, created_at);

-- ---------------------------------------------------------------------------
-- Sample data
-- ---------------------------------------------------------------------------

INSERT INTO organizations (name, slug, created_at) VALUES
    ('Acme Corp',   'acme',   '2026-01-10 09:00+00'),
    ('Globex Inc',  'globex', '2026-03-05 09:00+00');

INSERT INTO users (email, full_name, created_at) VALUES
    ('asha@example.com', 'Asha Rao',   '2026-01-10 09:00+00'),
    ('ben@example.com',  'Ben Carter', '2026-01-12 10:00+00'),
    ('chen@example.com', 'Chen Li',    '2026-02-01 08:30+00'),
    ('dina@example.com', 'Dina Shah',  '2026-03-05 09:05+00');

INSERT INTO user_settings (user_id, timezone, theme) VALUES
    (1, 'Asia/Kolkata', 'dark'),
    (2, 'America/Chicago', 'light');

INSERT INTO memberships (organization_id, user_id, role, joined_at) VALUES
    (1, 1, 'owner',  '2026-01-10 09:00+00'),
    (1, 2, 'admin',  '2026-01-12 10:00+00'),
    (1, 3, 'member', '2026-02-01 08:30+00'),
    (2, 4, 'owner',  '2026-03-05 09:05+00'),
    (2, 1, 'member', '2026-04-01 12:00+00');     -- Asha belongs to two organizations

INSERT INTO projects (organization_id, name, archived_at, created_at) VALUES
    (1, 'Website Redesign', NULL,                  '2026-09-01 09:00+00'),
    (1, 'Mobile App',       NULL,                  '2026-10-01 09:00+00'),
    (1, 'Old Intranet',     '2026-06-30 17:00+00', '2026-01-15 09:00+00'),
    (2, 'Customer Onboarding', NULL,               '2026-04-02 09:00+00');

INSERT INTO tasks (project_id, parent_task_id, title, status, priority, assignee_id, created_by, due_on, completed_at, created_at) VALUES
    (1, NULL, 'Design new homepage',        'in_progress', 2, 3,    1, '2026-12-05', NULL,                  '2026-11-01 10:00+00'),  -- 1
    (1, 1,    'Hero section mockup',        'done',        2, 3,    1, '2026-11-20', '2026-11-19 16:00+00', '2026-11-01 10:05+00'),  -- 2
    (1, 1,    'Pricing table mockup',       'todo',        3, 3,    1, '2026-11-27', NULL,                  '2026-11-01 10:06+00'),  -- 3
    (1, NULL, 'Fix broken signup link',     'todo',        1, 2,    3, '2026-11-25', NULL,                  '2026-11-20 08:00+00'),  -- 4
    (1, NULL, 'Write SEO meta descriptions','todo',        4, NULL, 1, NULL,         NULL,                  '2026-11-21 11:00+00'),  -- 5
    (2, NULL, 'Set up push notifications',  'in_progress', 2, 2,    2, '2026-12-15', NULL,                  '2026-10-05 09:00+00'),  -- 6
    (2, NULL, 'App store screenshots',      'done',        3, 3,    2, '2026-11-10', '2026-11-09 12:00+00', '2026-10-06 09:00+00'),  -- 7
    (4, NULL, 'Welcome email sequence',     'todo',        2, 1,    4, '2026-12-01', NULL,                  '2026-11-15 09:00+00');  -- 8

INSERT INTO labels (organization_id, name, color) VALUES
    (1, 'bug',      '#d73a4a'),
    (1, 'frontend', '#0e8a16'),
    (1, 'design',   '#5319e7'),
    (2, 'email',    '#1d76db');

INSERT INTO task_labels (task_id, label_id) VALUES
    (1, 2), (1, 3), (2, 3), (3, 3), (4, 1), (4, 2), (6, 2), (8, 4);

INSERT INTO comments (task_id, author_id, body, created_at) VALUES
    (1, 1, 'Please follow the new brand colours.',     '2026-11-02 09:00+00'),
    (1, 3, 'Draft is in Figma, feedback welcome.',     '2026-11-18 14:30+00'),
    (4, 2, 'Reproduced on Safari only.',               '2026-11-21 10:15+00');

INSERT INTO task_events (task_id, actor_id, event_type, from_value, to_value, created_at) VALUES
    (1, 1, 'created',        NULL,          NULL,          '2026-11-01 10:00+00'),
    (1, 1, 'assigned',       NULL,          'Chen Li',     '2026-11-01 10:01+00'),
    (1, 3, 'status_changed', 'todo',        'in_progress', '2026-11-03 09:30+00'),
    (1, 1, 'commented',      NULL,          NULL,          '2026-11-02 09:00+00'),
    (1, 3, 'commented',      NULL,          NULL,          '2026-11-18 14:30+00');
