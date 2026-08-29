// Set mock environment variables for testing context before configuration validation runs
process.env['DB_HOST'] = 'localhost';
process.env['DB_NAME'] = 'saferoam';
process.env['DB_USER'] = 'saferoam';
process.env['DB_PASS'] = 'saferoam';
process.env['JWT_PRIVATE_KEY_BASE64'] = 'YmVnaW4gcHJpdmF0ZSBrZXk='; // mock base64
process.env['JWT_PUBLIC_KEY_BASE64'] = 'YmVnaW4gcHVibGljIGtleQ=='; // mock base64
process.env['DATA_ENCRYPTION_KEY_BASE64'] = Buffer.alloc(32, 7).toString('base64');
process.env['DATA_ENCRYPTION_KEY_ID'] = 'test-v1';
process.env['INTERNAL_HMAC_SECRET'] = 'test-hmac-secret-that-is-at-least-32-bytes';
