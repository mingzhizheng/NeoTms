export default () => ({
  port: parseInt(process.env.PORT ?? '3939', 10),
  nodeEnv: process.env.NODE_ENV ?? 'development',

  database: {
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: parseInt(process.env.DB_PORT ?? '5432', 10),
    username: process.env.DB_USERNAME ?? 'neotms',
    password: process.env.DB_PASSWORD ?? 'neotms_dev',
    database: process.env.DB_DATABASE ?? 'neotms_db',
    synchronize: process.env.DB_SYNCHRONIZE === 'true',
    logging: process.env.DB_LOGGING === 'true',
  },

  jwt: {
    secret: process.env.JWT_SECRET ?? 'change-me-in-production',
    expiresIn: process.env.JWT_EXPIRES_IN ?? '24h',
  },

  credentialEncryptionKey:
    process.env.CREDENTIAL_ENCRYPTION_KEY ??
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',

  webhooks: {
    timeoutMs: parseInt(process.env.WEBHOOK_TIMEOUT_MS ?? '5000', 10),
  },

  carriers: {
    easypost: {
      apiKey: process.env.EASYPOST_API_KEY ?? '',
      mode: process.env.EASYPOST_MODE ?? 'test',
    },
    http: {
      timeoutMs: parseInt(process.env.CARRIER_HTTP_TIMEOUT_MS ?? '8000', 10),
    },
    fedex: {
      apiBase: process.env.FEDEX_API_BASE ?? 'https://apis-sandbox.fedex.com',
    },
    ups: {
      apiBase: process.env.UPS_API_BASE ?? 'https://wwwcie.ups.com',
    },
    usps: {
      apiBase: process.env.USPS_API_BASE ?? 'https://apis-tem.usps.com',
      mode: process.env.USPS_MODE ?? 'sandbox',
    },
  },
});
