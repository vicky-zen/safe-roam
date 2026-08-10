// Set mock environment variables for testing context before configuration validation runs
process.env['DB_HOST'] = 'localhost';
process.env['DB_NAME'] = 'saferoam';
process.env['DB_USER'] = 'saferoam';
process.env['DB_PASS'] = 'saferoam';
process.env['JWT_PRIVATE_KEY_BASE64'] = 'YmVnaW4gcHJpdmF0ZSBrZXk='; // mock base64
process.env['JWT_PUBLIC_KEY_BASE64'] = 'YmVnaW4gcHVibGljIGtleQ=='; // mock base64
