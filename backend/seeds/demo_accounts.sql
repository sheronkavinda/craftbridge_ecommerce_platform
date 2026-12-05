-- CraftBridge local demo accounts only. Never run on shared, staging or production databases.
-- Run after identity migrations, on your own disposable local test database.
-- Resets passwords and reactivates ONLY the four reserved .test demo accounts.
-- Adds listed roles; leaves any existing roles unchanged. No orders or shops are modified.
BEGIN;
DO $$
BEGIN
    IF current_database() !~* '(^|[_-])(test|dev|demo|local)([_-]|$)' THEN
        RAISE EXCEPTION 'Use a separate local test/dev/demo database, not a shared database.';
    END IF;
    IF (SELECT COUNT(*) FROM roles WHERE name IN ('buyer','seller','admin')) <> 3 THEN
        RAISE EXCEPTION 'Required roles are missing. Run identity migrations first.';
    END IF;
END $$;

LOCK TABLE users, user_roles IN SHARE ROW EXCLUSIVE MODE;
DO $seq$
DECLARE seq_name regclass := pg_get_serial_sequence('public.users', 'id')::regclass;
    max_id bigint; last_id bigint; called boolean;
BEGIN
    SELECT max(id) INTO max_id FROM public.users;
    EXECUTE format('SELECT last_value, is_called FROM %s', seq_name) INTO last_id, called;
    IF max_id IS NOT NULL AND (max_id > last_id OR (max_id = last_id AND NOT called)) THEN
        PERFORM setval(seq_name, max_id, true);
    END IF;
END $seq$;

INSERT INTO users (email, name, password_hash, status)
VALUES
    ('seller-demo@example.test', 'Demo Seller', '$2a$10$mavdh1wct344LwRKgpUwVOr0MIFpTRhDfnt4i9ZOLZ2V/XJFBHoLq', 'active'),
    ('kanishka.buyer01@example.test', 'Demo Buyer', '$2a$10$RF2LkD4Q32JGjjVdifDCsuxTF7BnpuSF6jzbKwFKO2ePImrWKGzIm', 'active'),
    ('kanishka.admin01@example.test', 'Demo Admin', '$2a$10$LcKPrHfiZN2103ry3L8IduuAU3CVjJQ9gMrAIItZwxi57FlzshSuS', 'active'),
    ('kanishka.sellercheck02@example.test', 'Demo Buyer and Seller', '$2a$10$KzTo45Taypovt716MFDjPOKkGHkA5FQ03oIF1VvRnsw5hnKX3kJh.', 'active')
ON CONFLICT (email) DO UPDATE SET
    password_hash = EXCLUDED.password_hash,
    status = 'active',
    name = COALESCE(users.name, EXCLUDED.name),
    updated_at = NOW();

INSERT INTO user_roles (user_id, role_id)
SELECT u.id, r.id
FROM (VALUES
    ('seller-demo@example.test', 'seller'),
    ('kanishka.buyer01@example.test', 'buyer'),
    ('kanishka.admin01@example.test', 'admin'),
    ('kanishka.sellercheck02@example.test', 'buyer'),
    ('kanishka.sellercheck02@example.test', 'seller')
) AS demo(email, role_name)
JOIN users u ON u.email = demo.email
JOIN roles r ON r.name = demo.role_name
ON CONFLICT (user_id, role_id) DO NOTHING;

COMMIT;

SELECT u.email, u.status, STRING_AGG(r.name, ', ' ORDER BY r.name) AS roles
FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
WHERE u.email IN ('seller-demo@example.test','kanishka.buyer01@example.test',
                  'kanishka.admin01@example.test','kanishka.sellercheck02@example.test')
GROUP BY u.email, u.status ORDER BY u.email;
