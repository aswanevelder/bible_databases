require('dotenv').config();

const express     = require('express');
const helmet      = require('helmet');
const cors        = require('cors');
const compression = require('compression');
const rateLimit   = require('express-rate-limit');
const routes      = require('./routes');
const { notFound, errorHandler } = require('./middleware/errorHandler');
const cacheHeaders = require('./middleware/cacheHeaders');

const app = express();

app.set('trust proxy', 1); // Required behind EB/nginx

// The public address is CloudFront, which adds this header. Refusing requests without it stops
// callers going round the firewall and cache by using the API Gateway address.
if (process.env.ORIGIN_SECRET) {
  app.use((req, res, next) => {
    if (req.get('x-origin-secret') === process.env.ORIGIN_SECRET) return next();
    res.status(403).json({ error: 'Use https://bibleapi.welove.church' });
  });
}

app.use(helmet());
app.use(cors());
app.use(compression());
app.use(express.json());

const limiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000', 10),
  max: parseInt(process.env.RATE_LIMIT_MAX || '300', 10),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later.' },
});
// On Lambda the in-memory limiter is per-container and useless; API Gateway throttling is used instead.
if (!process.env.AWS_LAMBDA_FUNCTION_NAME) app.use(limiter);

app.use('/api/v1', cacheHeaders, routes);

// Root redirect to health
app.get('/', (req, res) => res.redirect('/api/v1/health'));

app.use(notFound);
app.use(errorHandler);

module.exports = app;
