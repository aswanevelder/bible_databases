// How long browsers (max-age) and CloudFront (s-maxage) may keep a response, in seconds.
function policy(path) {
  if (path === '/health') return 'no-store';
  if (path === '/translations' || path.startsWith('/search')) return 'public, max-age=300, s-maxage=3600';
  return 'public, max-age=3600, s-maxage=86400'; // Bible text and cross-references rarely change
}

module.exports = function cacheHeaders(req, res, next) {
  const value = policy(req.path);
  const json = res.json.bind(res);
  res.json = (body) => {
    res.set('Cache-Control', res.statusCode < 400 ? value : 'no-store');
    return json(body);
  };
  next();
};
