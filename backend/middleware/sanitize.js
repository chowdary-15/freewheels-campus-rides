// Strips MongoDB operator injection ({"$ne": ""}, {"a.b": 1}) from body, params and query.
// Mutates in place because Express 5 makes req.query read-only to reassign.
function clean(obj) {
  if (!obj || typeof obj !== 'object') return;
  for (const key of Object.keys(obj)) {
    if (key.startsWith('$') || key.includes('.')) {
      delete obj[key];
      continue;
    }
    clean(obj[key]);
  }
}
module.exports = (req, res, next) => {
  // Requests with no/other content type leave req.body undefined; controllers destructure it, so always give them an object.
  if (req.body === undefined || req.body === null || typeof req.body !== 'object') req.body = {};
  clean(req.body);
  clean(req.params);
  clean(req.query);
  next();
};
