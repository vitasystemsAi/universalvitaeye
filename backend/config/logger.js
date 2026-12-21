const winston = require('winston');
const path = require('path');

const logDir = path.join(__dirname, '..', 'logs');

class AppLogTransport extends winston.Transport {
  log(info, callback) {
    setImmediate(() => this.emit('logged', info));
    try {
      if (process.env.NODE_ENV !== 'test' && !info.skipAppLog && (info.level === 'error' || info.level === 'warn')) {
        const { recordAppLog } = require('../services/appLogger');
        const msg = typeof info.message === 'string' ? info.message : JSON.stringify(info.message || 'Log event');
        // Skip Sequelize/DB recursion noise if message itself is about application_logs
        if (!/application_logs/i.test(msg)) {
          recordAppLog({
            level: info.level === 'warn' ? 'warn' : 'error',
            source: 'backend',
            method: info.method || 'SYSTEM',
            url: info.url || null,
            error_name: info.code || info.name || (info.level === 'warn' ? 'Warning' : 'ServerError'),
            message: msg,
            stack: info.stack || null,
            metadata: {
              service: info.service || 'vitastay-api',
              ...(info.responseCode ? { responseCode: info.responseCode } : {}),
            },
          });
        }
      }
    } catch {
      // Never throw from transport
    }
    callback();
  }
}

const logger = winston.createLogger({
  level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
  format: winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  defaultMeta: { service: 'vitastay-api' },
  transports: [
    new winston.transports.File({ filename: path.join(logDir, 'error.log'), level: 'error' }),
    new winston.transports.File({ filename: path.join(logDir, 'combined.log') }),
    new AppLogTransport({ level: 'warn' }),
  ],
});

if (process.env.NODE_ENV !== 'production') {
  logger.add(new winston.transports.Console({
    format: winston.format.combine(
      winston.format.colorize(),
      winston.format.simple()
    ),
  }));
}

module.exports = logger;
