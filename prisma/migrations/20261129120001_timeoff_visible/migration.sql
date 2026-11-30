-- Time Off is part of the default workspace. Existing databases seeded by
-- 20261129120000_app_visibility still carry the old hidden value, so make the
-- registry default explicit without changing any other app visibility setting.
UPDATE "app_visibility"
SET "isHidden" = false, "updatedAt" = NOW()
WHERE "appId" = 'timeoff';
