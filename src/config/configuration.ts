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
    secret: process.env.JWT_SECRET ?? 'wms-secret-key-change-in-production',
    expiresIn: process.env.JWT_EXPIRES_IN ?? '24h',
  },

  credentialEncryptionKey:
    process.env.CREDENTIAL_ENCRYPTION_KEY ??
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',

  ycwus: {
    baseUrl: process.env.YCWUS_BASE_URL ?? 'http://127.0.0.1:3838',
    serviceToken: process.env.YCWUS_SERVICE_TOKEN ?? '',
  },

  carriers: {
    easypost: {
      apiKey: process.env.EASYPOST_API_KEY ?? '',
      mode: process.env.EASYPOST_MODE ?? 'test',
    },
    fedex: {
      accountNumber: process.env.FEDEX_ACCOUNT_NUMBER ?? '',
      apiKey: process.env.FEDEX_API_KEY ?? '',
      secretKey: process.env.FEDEX_SECRET_KEY ?? '',
      mode: process.env.FEDEX_MODE ?? 'sandbox',
    },
    ups: {
      clientId: process.env.UPS_CLIENT_ID ?? '',
      clientSecret: process.env.UPS_CLIENT_SECRET ?? '',
      accountNumber: process.env.UPS_ACCOUNT_NUMBER ?? '',
      mode: process.env.UPS_MODE ?? 'sandbox',
    },
    usps: {
      userId: process.env.USPS_USER_ID ?? '',
      mode: process.env.USPS_MODE ?? 'sandbox',
    },
  },
});
