-- Optional least-privilege DB roles for the anonymous feedback routing table.
-- Apply once per environment after the schema migration. Platform-managed
-- Postgres services may require these to be created through their admin UI.
--
-- The bot service is the only role allowed to read reply_routes.telegramId.
-- The API/read-only reporting role has no grant on that table at all.

-- DO NOT run inside a transaction together with app migrations.
-- CREATE ROLE verma_bot LOGIN PASSWORD '...';
-- CREATE ROLE verma_api LOGIN PASSWORD '...';

GRANT USAGE ON SCHEMA public TO verma_bot, verma_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO verma_bot;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL SEQUENCES IN SCHEMA public TO verma_bot;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO verma_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL SEQUENCES IN SCHEMA public TO verma_api;

-- Revoke the sealed routing table from the API/reporting role and from PUBLIC.
REVOKE ALL ON TABLE "reply_routes" FROM PUBLIC, verma_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "reply_routes" TO verma_bot;

-- Admin-facing reporting must never see sender Telegram IDs.
-- There is currently no API endpoint or export that reads reply_routes.
