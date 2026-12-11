const serverless = require('serverless-http');
const app = require('./app');

// API Gateway HTTP API (payload v2) -> Express
module.exports.handler = serverless(app);
